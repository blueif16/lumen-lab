// The answer to one question: a stream of steps beside the slide's own lesson. Its sentences are also written down as an
// `answers` row, the transcript that the chat, the markers, "Make this a slide" and the session path live on.
//
// The first step goes out the moment it's written. The ones after it are compared with the course first (./answer-check.ts),
// while the student reads what came before them, so what is wrong there never reaches anyone. What was wrong in the first
// step he puts right in the next one, and so does a comparison that came too late for its steps. When he says that he's
// looking something up, that is what happens (./look-up.ts), and the answer goes on with what was found.
import { eq, inArray } from "drizzle-orm";
import { answers, db, nodes, type Tx } from "../db";
import { newId } from "../ids";
import { getPrefs } from "../prefs";
import { foundList, lookedUpUser } from "../prompts/answer";
import { wishesNote } from "../prompts/build";
import { affinityKey, getNode, getSession, systemFor, toAnswer, whileAsked } from "../sessions";
import type { AskEvent, AskStreamEvent, Lesson, LessonStep, Target } from "../types";
import { playable } from "./acts";
import { asOffer, compareSteps, doesInWords, whatIsSo, type Compared } from "./answer-check";
import { noCost, questionGuard, questionOf } from "./check";
import { saveCheck } from "./checks-store";
import { inOrder, type AgentContext } from "./context";
import { writeSteps, type NewStep } from "./lesson";
import { saveLesson, stepIds } from "./lesson-store";
import { lookUp, sourced, unnumbered, type Found } from "./look-up";

type Written = Omit<LessonStep, "id" | "detour">;
type Alongside = (tx: Tx) => Promise<void>;

export interface Aside {
  /** What the student has been given so far. */
  steps: LessonStep[];
  /**
   * Takes the next step. Give them one at a time, in order (lib/agents/context.ts, inOrder). The first one is saved and sent
   * when this resolves; the others may still be compared with the course then, and `end` waits for them. `alongside` is saved
   * with the step, in the same transaction.
   */
  add(step: Written, alongside?: Alongside): Promise<void>;
  /** Nothing more is coming. Returns the transcript, or null when there is nothing in it. */
  end(complete: boolean): Promise<string | null>;
  /**
   * For a slide that a step of this answer makes: resolves when the answer has been compared with the course as far as that
   * step. null: nothing was wrong. Otherwise what is so, for whoever builds the slide.
   */
  sure(nodeId: string): Promise<string | null>;
  /** The question was taken back while this was saving (on this server or another): nothing more of it is saved. */
  readonly gone: boolean;
}

/** What the comparison and the second half after a look-up need. */
interface Checking {
  call: AgentContext["call"];
  /** The slide's label. */
  label: string;
  /** How they want it told. */
  wishes: string;
}

/** So many steps are compared in one call. The first one has a call of its own, because it's out already. */
const TOGETHER = 3;
/** A step doesn't wait longer than this for its comparison. The one before it takes about 7 s to read. */
const HOLD_MS = 3500;
/** What a comparison finds after that is put right once everything is out. This is all the time its call has ("router", lib/fireworks.ts). */
const CHECK_MS = 8000;
/** questionGuard settles by itself within 6 s, and leaves out a question it has found wrong. This is for when it doesn't. */
const QUESTION_MS = 7000;
/** What was looked up is told in this many steps at most. */
const FOUND_STEPS = 3;
// COPY: he said he'd look something up, and then neither the search nor he himself came through.
const NOT_NOW = "I couldn't look it up just now. Ask me again in a little while and I'll try once more.";

const inTime = <T>(work: Promise<T>, ms: number): Promise<T | null> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<null>((done) => { timer = setTimeout(done, ms, null); })]).finally(() => clearTimeout(timer));
};

/** What the student said or did, for whoever reads the answer without having seen it. */
const askedIn = ({ question, preset, format, selection, source }: AskEvent): string => {
  const about = selection.text.trim() && ` about "${selection.text.trim().replace(/\s+/g, " ").slice(0, 300)}"`;
  if (question) return `The student asked${about}: "${question.replace(/\s+/g, " ").slice(0, 600)}"`;
  return source === "drop" ? `The student put the companion on something without a word${about && `: ${about.slice(7)}`}.` : `The student pressed the button "${preset ?? format}"${about}.`;
};

/** The same system message as the answer's own call, so it comes out of the cache. */
async function checkingFor(sessionId: string, eventId: string, nodeId: string, document: AgentContext["call"]["document"]): Promise<Checking> {
  const session = await getSession(sessionId);
  const [system, { label }, { wishes }] = await Promise.all([systemFor(session), getNode(nodeId), getPrefs(session.ownerId)]);
  return { call: { system, affinityKey: affinityKey(session), packVersion: session.packVersion, eventId, document }, label, wishes: wishesNote(wishes ?? null) };
}

/**
 * It begins with its first step. Until then there is nothing to show and nothing to save. Everything is saved only while the
 * question is still asked (whileAsked). `targets`: everything on the slide that can be pointed at. Without it, a question that
 * is answered with a tap isn't solved blind (./check.ts). `document`: the places in the student's own document that the
 * answer is written with.
 */
export async function openAside(
  sessionId: string, eventId: string, ask: AskEvent, after: string | null, emit: (e: AskStreamEvent) => void, targets: Target[] = [],
  document: AgentContext["call"]["document"] = null,
): Promise<Aside> {
  // Begun before the first step is there, so that nothing waits for it later.
  const checking = checkingFor(sessionId, eventId, ask.nodeId, document).catch((e) => { console.error("an answer goes out without its check:", e); return null; });
  const start: Lesson = { id: newId("l"), nodeId: ask.nodeId, aside: { eventId, after }, version: 1, status: "writing", steps: [] };
  const nextId = await stepIds(start.id, true);
  const answerId = newId("a");
  let lesson = start;
  /** The transcript, step by step. What he took back isn't in it: slides and later answers are written from it. */
  let said: string[] = [];
  const text = () => said.join("\n\n");
  let gone = false;
  const saved = async <T>(save: (tx: Tx) => Promise<T>): Promise<T | undefined> => {
    if (gone) return undefined;
    const out = await whileAsked(eventId, async (tx) => ({ value: await save(tx) }));
    if (!out) gone = true;
    return out?.value;
  };

  /** Saves a step and tells the page. */
  async function put(written: Written, alongside?: Alongside) {
    const step: LessonStep = { id: nextId(), detour: false, ...written };
    const isFirst = !lesson.steps.length;
    const next: Lesson = { ...lesson, steps: [...lesson.steps, step] };
    const started = await saved(async (tx) => {
      await alongside?.(tx);
      await saveLesson(sessionId, next, eventId, tx);
      const [row] = isFirst
        ? await tx.insert(answers).values({
          id: answerId, sessionId, nodeId: ask.nodeId, eventId, source: ask.source, question: ask.question, preset: ask.preset,
          selection: ask.selection, status: "streaming", createdAt: Date.now(),
        }).returning()
        : [];
      await tx.update(answers).set({ text: [...said, step.say].join("\n\n") }).where(eq(answers.id, answerId));
      return { row: row as typeof row | undefined };
    });
    if (!started) return;
    lesson = next;
    if (isFirst) emit({ type: "lesson.started", lesson: start });
    emit({ type: "lesson.step", lessonId: lesson.id, step });
    if (started.row) emit({ type: "answer.started", answer: toAnswer(started.row) });
    said.push(step.say);
    emit({ type: "answer.delta", answerId, text: `${isFirst ? "" : "\n\n"}${step.say}` });
  }

  /* ---------- compared with the course ---------- */

  /** Every step as he wrote it, in order: the comparison reads the whole answer so far. */
  const wrote: Written[] = [];
  interface Waiting {
    n: number; step: Written; alongside?: Alongside;
    /** The question as it holds, or null when it doesn't. Missing: the step asks nothing that has a right answer. */
    question?: Promise<NewStep | null>;
    /** Its mark names the page it's from, and a check that finds nothing wrong leaves it as it is. */
    source?: string | null;
  }
  let waiting: Waiting[] = [];
  /** Steps leave in the order they were written, each when what is before it has left. */
  let leaving: Promise<void> = Promise.resolve();
  const wrong: Compared[] = [];
  /** Numbers of the steps they have been given. */
  const out = new Set<number>();
  /** Comparisons that took longer than their steps could wait. */
  const late: { those: Pick<Waiting, "n" | "step">[]; found: Promise<Compared[]>; till: number }[] = [];
  const slides = new Map<string, PromiseWithResolvers<string | null>>();
  let over = false;
  const slide = (nodeId: string) => {
    const known = slides.get(nodeId) ?? slides.set(nodeId, Promise.withResolvers()).get(nodeId)!;
    if (over) known.resolve(null);
    return known;
  };
  const settle = (step: Written) => { if (step.act?.type === "make") slide(step.act.nodeId).resolve(whatIsSo(wrong)); };
  let guard: ReturnType<typeof questionGuard> | undefined;
  /** What he said he's looking up. Once for each answer. */
  let looking: { query: string; found: Promise<Found[]> } | null = null;
  let list: string | null = null;

  async function compare(by: Checking, which: number[]): Promise<Compared[]> {
    const steps = [...wrote];
    const made = steps.flatMap((s) => (s.act?.type === "make" ? [s.act.nodeId] : []));
    const briefs = made.length ? await db.select({ id: nodes.id, title: nodes.title, brief: nodes.brief }).from(nodes).where(inArray(nodes.id, made)).catch(() => []) : [];
    const cost = noCost();
    const { steps: verdicts, look } = await compareSteps(by.call, {
      where: `Slide ${by.label}`, asked: askedIn(ask), which, found: list,
      steps: steps.map((s, i) => {
        const { act } = s;
        return { say: s.say, added: s.added, said: out.has(i + 1), does: doesInWords(s, act?.type === "make" ? briefs.find((b) => b.id === act.nodeId) : null) };
      }),
    }, cost);
    // Nobody waits for the record. It says how often he's wrong, and what was put right (lib/agents/checks-store.ts).
    const no = verdicts.flatMap((v, i) => (v.verdict === "wrong" ? [{ ...v, said: steps[which[i] - 1].say }] : []));
    if (!gone) {
      void saveCheck({
        kind: "answer", courseId: by.call.affinityKey.split(":")[0], sessionId, nodeId: ask.nodeId, about: `Slide ${by.label}, ${which.length > 1 ? `steps ${which[0]} to ${which.at(-1)}` : `step ${which[0]}`} of ${eventId}`,
        verdict: no.length ? "wrong" : verdicts.some((v) => v.verdict === "unchecked") ? "unchecked" : "holds", outcome: no.length ? "fixed" : "kept",
        found: no.map((v) => `${v.record ? `${v.record} ` : ""}→ ${v.fix}`).join("\n"), before: no.map((v) => v.said).join("\n") || null,
      }, cost);
    }
    // The search runs while they read what he has said so far.
    if (look) looking ??= { query: look, found: lookUp(look) };
    return verdicts;
  }

  /** He puts right what he got wrong in a step they have, at the same spot. */
  async function takeBack(step: Written, c: Compared) {
    wrong.push(c);
    said = said.filter((x) => x !== step.say);
    const at = step.anchors.find((a) => a.n === step.at);
    await put({ say: c.fix!, move: at ? "point" : "none", at: at?.n ?? null, to: null, face: "attentive", pace: "press", check: null, anchors: at ? [at] : [] });
  }

  /** The first step is out, and its words stay. Its mark is the check's from here on, and a question about what they meant marks nothing. */
  async function besideFirst(c: Compared) {
    if (c.verdict === "unchecked") return;
    const [{ added: was, act: does, ...own }, ...rest] = lesson.steps;
    const act = c.open && does?.type === "choose" ? asOffer(does) : does;
    if ((was ?? null) === c.beyond && act === does) return;
    lesson = { ...lesson, steps: [{ ...own, ...(c.beyond && { added: c.beyond }), ...(act && { act }) }, ...rest] };
    // Saved at once: what they pick is looked up there (lib/recall/trail.ts). The page has it with "lesson.ready".
    await saved((tx) => saveLesson(sessionId, lesson, eventId, tx));
  }
  const firstIs = (step: Written, c: Compared) => (c.verdict === "wrong" ? takeBack(step, c) : besideFirst(c));

  async function afterFirst(step: Written, found: Promise<Compared[]>) {
    const till = performance.now() + CHECK_MS;
    const [c] = (await inTime(found, HOLD_MS)) ?? [];
    if (!c) return void late.push({ those: [{ n: 1, step }], found, till });
    await firstIs(step, c);
    settle(step);
  }

  /** The steps that waited, as they may go out. */
  async function afterwards(those: Waiting[], found: Promise<Compared[]>, till: number) {
    const all = await inTime(found, HOLD_MS);
    if (!all) late.push({ those, found, till });
    for (const [i, { n, step, alongside, question, source }] of those.entries()) {
      const c = all?.[i];
      const { added: marked, ...plain } = step;
      const mark = source ?? (!c || c.verdict === "unchecked" ? marked : c.beyond);
      let now: Written | null = { ...plain, ...(mark && { added: mark }) };
      if (c?.verdict === "wrong") wrong.push(c);
      if (question && c?.open && step.act?.type === "choose") now = { ...now, act: asOffer(step.act) };
      else if (question) {
        // Its own check may still be writing it again, and then this one is known to be wrong. So it's waited for to its end.
        const held = await inTime(question.then((q) => ({ q })), QUESTION_MS);
        // Written again, it was answered blind once more. Otherwise a wrong premise takes the question with it.
        if (held && !held.q) now = null;
        else if (held?.q && held.q !== step) now = await playable(held.q, { isOn: () => true });
        else if (c?.verdict === "wrong") now = null;
      } else if (c?.verdict === "wrong") now = step.check ? null : { ...plain, say: c.fix! }; // a tap would still be judged by the old key
      if (now) {
        await put(now, alongside);
        wrote[n - 1] = now;
        out.add(n);
      }
      if (all) settle(step);
    }
  }

  /** What a comparison found when its steps were out already. */
  async function putRightLate(by: Checking) {
    for (const { those, found, till } of late.splice(0)) {
      const all = await inTime(found, Math.max(0, till - performance.now()));
      for (const [i, { n, step }] of those.entries()) {
        const c = all?.[i];
        if (c && n === 1) await firstIs(step, c);
        // It was put into words for a step they didn't have yet. Now he has to say that he got it wrong. Something else may have gone out in its place.
        else if (c?.verdict === "wrong" && out.has(n) && wrote[n - 1].say === step.say) {
          const [again] = (await inTime(compare(by, [n]), HOLD_MS)) ?? [];
          if (again?.verdict === "wrong") await takeBack(step, again);
        }
        settle(step);
      }
    }
  }

  const then = (work: () => Promise<void>) => {
    leaving = leaving.then(work);
    leaving.catch(() => {}); // `end` reports it
  };
  function letGo(by: Checking) {
    const those = waiting;
    waiting = [];
    if (!those.length) return;
    const found = compare(by, those.map((w) => w.n)), till = performance.now() + CHECK_MS;
    then(() => afterwards(those, found, till));
  }

  /** Takes a step that has to be compared before it goes out. */
  function hold(by: Checking, step: Written, alongside?: Alongside, source?: string | null) {
    const n = wrote.push(step);
    guard ??= questionGuard(by.call, { label: by.label, targets, playing: false });
    const asking = step as NewStep;
    const held = guard(asking);
    waiting.push({ n, step, alongside, source, ...(questionOf(asking, targets) && { question: held }) });
    if (waiting.length === TOGETHER) letGo(by);
  }

  /** The second half: what the look-up brought, in steps that are compared like the others. */
  async function tellFound(by: Checking, { query, found }: NonNullable<typeof looking>) {
    const pages = await found;
    list = pages.length ? foundList(pages) : null;
    if (!(await saved(async () => true))) return; // they've asked something else since
    const before = lesson.steps.length;
    const steps = inOrder();
    let isNext = false;
    await writeSteps(by.call, {
      role: "live", label: by.label, max: FOUND_STEPS, rules: { targets: [], playing: false },
      user: lookedUpUser({ where: `Slide ${by.label}`, asked: askedIn(ask), query, said, list, wishes: by.wishes }),
    }, (step) => steps.add(async () => {
      const source = sourced(step.added, pages), added = source ?? unnumbered(step.added);
      hold(by, await playable({ ...step, added: added ?? undefined }, { isOn: () => true }), undefined, source);
      if (!isNext) letGo(by); // they've nothing left to read, so the first one doesn't wait for the others
      isNext = true;
    }));
    await steps.done();
    letGo(by);
    await leaving;
    await putRightLate(by);
    if (lesson.steps.length === before) await put({ say: NOT_NOW, move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, anchors: [] });
  }

  return {
    get steps() { return lesson.steps; },
    get gone() { return gone; },
    async add(step, alongside) {
      const isFirst = !wrote.length;
      if (isFirst) await put(step, alongside);
      const by = await checking;
      // A slide that a button starts is announced in our own words (lib/buttons.ts).
      if (!by || (isFirst && step.act?.type === "make" && !ask.question)) {
        out.add(wrote.push(step));
        if (!isFirst) await put(step, alongside);
        return settle(step);
      }
      if (!isFirst) return hold(by, step, alongside);
      out.add(wrote.push(step));
      guard = questionGuard(by.call, { label: by.label, targets, playing: false });
      // It hears what was said before a question. A question in the first step is out already, so the comparison looks at it.
      if (!questionOf(step as NewStep, targets)) void guard(step as NewStep);
      const found = compare(by, [1]);
      then(() => afterFirst(step, found));
    },
    sure: (nodeId) => slide(nodeId).promise,
    async end(complete) {
      try {
        const by = wrote.length ? await checking : null;
        if (by) letGo(by);
        await leaving;
        if (by) await putRightLate(by);
        // He has said that he's looking it up, so they hear what came of it, also when the reply broke off after that.
        if (by && looking) await tellFound(by, looking);
      } finally {
        over = true;
        for (const s of slides.values()) s.resolve(null); // one that never got its step waits for nothing
      }
      if (!lesson.steps.length) return null;
      // What came of a call that broke off can still be read.
      const status = complete ? "ready" as const : "failed" as const;
      const done = await saved(async (tx) => {
        await saveLesson(sessionId, { ...lesson, status }, eventId, tx);
        return (await tx.update(answers).set({ status }).where(eq(answers.id, answerId)).returning())[0];
      });
      if (!done) return text();
      lesson = { ...lesson, status };
      emit(complete ? { type: "lesson.ready", lesson } : { type: "lesson.failed", nodeId: lesson.nodeId, lessonId: lesson.id });
      emit({ type: "answer.done", answer: toAnswer(done) });
      return text();
    },
  };
}
