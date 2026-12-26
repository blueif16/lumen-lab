// Lessons: who writes them, when, and how they change. Code keeps the order of things here, and the model only writes steps.
import { and, eq } from "drizzle-orm";
import { db, events, first, nodes } from "../db";
import { isLeased, sleep, withLease } from "../db/shared";
import { isGame } from "../formats";
import { newId } from "../ids";
import { fromDocument, putIn } from "../passages/part";
import { getPrefs, hasOwnWay, ownerOfSession } from "../prefs";
import { lessonUser, reviewUser, type LessonSlide } from "../prompts/build";
import { affinityKey, getSession, readyNode, systemFor, type NodeRow, type SessionRow } from "../sessions";
import { brokeOffStep, slideLang } from "../teaching/broke-off";
import { introStep } from "../teaching/intro";
import { withNotes } from "../teaching/notes";
import { forAnyone, goesOnWith, isNoted, keepHeard, onSlide, prepare, teachingOf, type Teaching } from "../teaching/prepared";
import type { Lesson, LessonRequest, LessonStep, LessonStreamEvent, Target } from "../types";
import { playable, type Doing } from "./acts";
import { questionGuard } from "./check";
import { inOrder, type AgentContext } from "./context";
import { writeSteps, type Ahead, type LessonCall, type NewStep } from "./lesson";
import { changedBy, currentLesson, lastRound, saveLesson, seenSteps, stepIds, type SoFar } from "./lesson-store";

const MAX_STEPS = 8;
/** On a quiz or game: what it's about and what to do. */
const MAX_GAME_STEPS = 2;
/** What is said about a game that was played. */
const MAX_ADDED = 4;
/**
 * A lesson that is written while they wait has this long for its first step, and then what there is for the slide is played. It
 * comes after about three seconds (Dec 25, on Claude); the page stops waiting after 6 (LATE_MS in lib/lesson/loop.ts).
 */
const SLOW_MS = 5000;

type Tell = (e: LessonStreamEvent) => void;
interface Writer {
  /** The slide as it is being explained. It may be corrected meanwhile (./second-look.ts). */
  html: string;
  /** null until there is something to show. */
  lesson: Lesson | null;
  listeners: Set<Tell>;
  /** Never rejects. */
  done: Promise<void>;
}
// One writer for each slide, across route bundles and hot reloads. Across servers, a writer holds a lease on the slide's
// lesson (lib/db/shared.ts): a request on another server waits for it to be let go and gets the lesson as it was left.
const writers = ((globalThis as unknown as { __learneaseWriters?: Map<string, Writer> }).__learneaseWriters ??= new Map());

export interface LessonRun {
  /** Settles when the lesson is finished and saved, with whether the model wrote anything for this request: a lesson that was there costs nothing. Never rejects. */
  finished: Promise<boolean>;
}

const quietly = (tell: Tell): Tell => (e) => {
  try { tell(e); } catch { /* the client is gone; the work goes on */ }
};

/**
 * Throws an HttpError before anything starts. `mayCall`: false when no more may be spent on whoever asks (lib/budget.ts). Then
 * they get what `isThere` speaks of, and the model isn't asked for anything.
 */
export async function teach(sessionId: string, request: LessonRequest, emit: Tell, { mayCall = true } = {}): Promise<LessonRun> {
  const session = await getSession(sessionId);
  const node = await readyNode(sessionId, request.nodeId);
  const tell = quietly(emit);
  return { finished: request.reason === "played" ? afterPlay(session, node, request.targets, tell) : open(session, node, request.targets, tell, mayCall) };
}

/** Whether they can have this lesson without a call to the model: it's written, or being written, or one is kept for the slide. */
export async function isThere(sessionId: string, { nodeId, targets, reason }: LessonRequest): Promise<boolean> {
  const node = await readyNode(sessionId, nodeId);
  const have = await currentLesson(node.id);
  if (reason === "played") {
    const round = await lastRound(sessionId, node.id);
    return have?.status === "ready" && !!round && await changedBy(have.id, `played:${round.id}`);
  }
  if (writers.has(node.id) || have?.status === "ready") return true;
  const prepared = (await teachingOf(node.slideId))?.prepared;
  return !!prepared && onSlide(prepared, targets).length > 0;
}

function join(writer: Writer, tell: Tell): Promise<boolean> {
  if (writer.lesson) tell({ type: "lesson.started", lesson: writer.lesson });
  writer.listeners.add(tell);
  return writer.done.then(() => false); // whoever asked first is counted
}

async function open(session: SessionRow, node: NodeRow, targets: Target[], tell: Tell, mayCall: boolean): Promise<boolean> {
  const running = writers.get(node.id);
  if (running?.html === node.html) return join(running, tell);
  // What is being written is about a slide that was false.
  await running?.done;
  const have = await currentLesson(node.id);
  if (have?.status === "ready") {
    tell({ type: "lesson.ready", lesson: have });
    return false;
  }
  const playing = isGame(node.template);
  const [teaching, theirWay, intro] = await Promise.all([teachingOf(node.slideId), getPrefs(session.ownerId).then(hasOwnWay), introStep(session, node)]);
  const before = intro ? [intro] : [];
  // A teacher's slide has one lesson, the same for everyone. Only somebody who asked for another way gets one written for them.
  const same = !!teaching && !playing && !theirWay, there = same && teaching.own ? onSlide(teaching.own, targets) : [];
  if (there.length) return play(session, node, before, there, tell, teaching!, targets).then(() => false);
  const [about, own, anyones] = await Promise.all([aboutSlide(node), fromDocument(session.courseId, { slide: node }), same ? forAnyone(teaching.slideId, targets) : null]);
  // Another request may have started writing it while this one read: then it is that one's.
  if (writers.has(node.id)) return open(session, node, targets, tell, mayCall);
  // Who he is stands there at once, so he's already talking while the lesson after it is written.
  const start: Lesson = { id: newId("l"), nodeId: node.id, version: 1, status: "writing", steps: before };
  const isWritten = async () => (await currentLesson(node.id))?.status === "ready";
  if (anyones) return write(session, node, tell, {
    role: "lesson", user: anyones.user, rules: anyones.rules, max: MAX_STEPS, document: anyones.call.document, mayCall, call: anyones.call,
  }, start, null, isWritten, teaching, async (heard) => {
    // They're the first here, so this is the slide's lesson from now on. When it can't be, one is written for the next student.
    await prepare({ ...teaching!, isPrepared: !!heard && await keepHeard(teaching!, anyones, heard) }, targets);
  });
  return write(session, node, tell, {
    role: "lesson", user: putIn(withNotes(lessonUser({ ...about, targets, playing }), teaching?.notes ?? null), own), rules: { targets, playing }, max: playing ? MAX_GAME_STEPS : MAX_STEPS,
    document: own.places, mayCall,
  }, start, null, isWritten, teaching, async () => {
    // The model is there: whatever this slide or its course still lacks is written beside the lessons, for the next ones.
    if (teaching) await prepare(teaching, targets);
  });
}

/** The slide's own lesson becomes this session's: all of it at once, and nothing is written for it. `before`: what he says ahead of it. */
async function play(session: SessionRow, node: NodeRow, before: LessonStep[], own: NewStep[], tell: Tell, teaching: Teaching, targets: Target[]): Promise<void> {
  await withLease(`lesson:${node.id}`, async () => {
    if ((await currentLesson(node.id))?.status === "ready") return; // a second request got here first
    const { off } = await getPrefs(session.ownerId);
    const steps = [...before];
    for (const [i, step] of own.entries()) steps.push({ id: `s${i + 1}`, detour: false, ...(await playable(step, { isOn: (f) => !off.includes(f) })) });
    await saveLesson(session.id, { id: newId("l"), nodeId: node.id, version: 1, status: "ready", steps });
  });
  // Whoever held it may still be at it.
  while (await isLeased(`lesson:${node.id}`)) await sleep(100);
  const lesson = await currentLesson(node.id);
  tell(lesson?.status === "ready" ? { type: "lesson.ready", lesson } : { type: "lesson.failed", nodeId: node.id });
  // Written the way lessons were written before: a new one is made for the next student.
  if (!teaching.isPrepared) await prepare(teaching, targets);
}

/** Goes through what went wrong. Asking twice about the same round gives the same lesson back. */
async function afterPlay(session: SessionRow, node: NodeRow, targets: Target[], tell: Tell): Promise<boolean> {
  for (let running; (running = writers.get(node.id)); ) {
    if (running.lesson?.version !== 1) return join(running, tell); // someone else asked first
    await running.done;
  }
  const have = await currentLesson(node.id);
  const round = await lastRound(session.id, node.id);
  const cause = round && `played:${round.id}`;
  if (have?.status === "ready" && (!round || await changedBy(have.id, cause!))) { tell({ type: "lesson.ready", lesson: have }); return false; }
  if (!round) { tell({ type: "lesson.failed", nodeId: node.id }); return false; }

  // The steps they never got to say how to play, and that's over.
  const seen = have ? await seenSteps(session.id, have) : new Set<string>();
  const steps = have?.steps.slice(0, have.steps.findLastIndex((s) => seen.has(s.id)) + 1) ?? [];
  const [about, own] = await Promise.all([aboutSlide(node), fromDocument(session.courseId, { slide: node })]);
  // Another request may have started a writer while this one read: go by that one, as above.
  if (writers.has(node.id)) return afterPlay(session, node, targets, tell);
  return write(session, node, tell, {
    role: "lesson_change", user: putIn(reviewUser({ ...about, targets, html: node.html, plays: round.plays }), own), rules: { targets, playing: false }, max: MAX_ADDED,
    document: own.places,
  }, { id: have?.id ?? newId("l"), nodeId: node.id, version: (have?.version ?? 0) + 1, status: "writing", steps }, cause,
  async () => !!have && await changedBy(have.id, cause!));
}

/**
 * Adds steps to `lesson` while the model writes them. A new lesson is announced at once, a changed one with its first new step.
 * `done`: whether another server has written it meanwhile, asked once this one holds the slide's lesson. `teaching`: the
 * slide's prepared lesson is played when the model gives nothing, or nothing in SLOW_MS, and goes on where the model stopped
 * before it had explained anything. `after`: once the model has written one. It gets all its steps, or null when some are missing.
 * `call`: who is asked, when it isn't the student's own session. Gives back whether the model did anything for it.
 */
function write(
  session: SessionRow, node: NodeRow, tell: Tell,
  { document, mayCall = true, call: asked, ...call }: Omit<LessonCall, "label"> & Pick<AgentContext["call"], "document"> & { mayCall?: boolean; call?: AgentContext["call"] }, start: Lesson, cause: string | null,
  done: () => Promise<boolean>, teaching: Teaching | null = null, after: (whole: NewStep[] | null) => Promise<void> = async () => {},
): Promise<boolean> {
  let hasCost = false;
  const writer: Writer = { html: node.html, lesson: null, listeners: new Set([tell]), done: Promise.resolve() };
  // A copy: whoever joins while this is being told has it already, in the lesson they got.
  const all: Tell = (e) => [...writer.listeners].forEach((l) => l(e));
  const isNew = start.version === 1;
  const set = async (lesson: Lesson) => {
    const first = !writer.lesson;
    writer.lesson = lesson;
    await saveLesson(session.id, lesson, cause);
    if (first) all({ type: "lesson.started", lesson: start });
  };
  const ready = async () => {
    const lesson = await currentLesson(node.id);
    all(lesson?.status === "ready" ? { type: "lesson.ready", lesson } : { type: "lesson.failed", nodeId: node.id });
  };
  // Registered at once, before anything is read, so a second request for this slide joins this writer.
  writer.done = (async () => {
    const key = `lesson:${node.id}`;
    for (;;) {
      const wrote = await withLease(key, async () => {
        if (await done()) return ready();
        await writeAll();
      });
      if (wrote) return;
      // Another server is writing it: wait for that, then tell what it wrote. Or write it here, when that was about a slide
      // that was false.
      while (await isLeased(key)) await sleep(400);
      const theirs = await currentLesson(node.id);
      if (!(theirs?.status === "failed" && theirs.steps.length)) return ready();
    }
  })()
    .catch((e) => {
      console.error(`lesson on slide ${node.label} failed:`, e);
      all({ type: "lesson.failed", nodeId: node.id });
    })
    .finally(() => writers.delete(node.id));
  writers.set(node.id, writer);
  return writer.done.then(() => hasCost);

  async function writeAll() {
    const nextId = await stepIds(start.id);
    const { off } = await getPrefs(session.ownerId); // a lesson can ask and offer, but only a question starts a slide or leads to another one
    if (isNew) await set(start);
    // The steps are saved and told one at a time, in the order they came. null: a question that didn't hold.
    const steps = inOrder(), heard: NewStep[] = [];
    const add = (coming: NewStep | Promise<NewStep | null>) => steps.add(async () => {
      const next = await coming;
      if (!next) return;
      heard.push(next);
      const step: LessonStep = { id: nextId(), detour: false, ...(await playable(next, { isOn: (f) => !off.includes(f) })) };
      await set({ ...(writer.lesson ?? start), steps: [...(writer.lesson ?? start).steps, step] });
      all({ type: "lesson.step", lessonId: start.id, step });
    });
    const kept = teaching?.prepared ? onSlide(teaching.prepared, call.rules.targets) : [];
    const stop = new AbortController();
    let from = null as "model" | "kept" | null, complete = false, written = 0;
    const playKept = (why: string) => {
      if (from || !kept.length) return;
      from = "kept";
      console.warn(`lesson on slide ${node.label}: the prepared one, because ${why}`);
      stop.abort();
      kept.forEach(add);
    };
    if (mayCall) {
      const late = setTimeout(playKept, SLOW_MS, `the model took longer than ${SLOW_MS / 1000} s`);
      try {
        const asking = { ...(asked ?? await callFor(session)), signal: stop.signal, document };
        // A question is answered blind before the student gets it, unless it is one of the slide's notes: those have been.
        const sure = questionGuard(asking, { ...call.rules, label: node.label });
        ({ complete } = await writeSteps(asking, { ...call, label: node.label }, (step) => {
          if (from === "kept") return;
          from = "model";
          written++;
          if (!isNoted(step, teaching?.notes?.questions ?? [])) return add(sure(step));
          // The guard still hears what is asked, because the questions after it are checked with what was said before them.
          add(sure({ ...step, act: undefined }).then((held) => (held?.say === step.say ? step : held)));
        }));
      } finally {
        clearTimeout(late);
        hasCost = written > 0 || from !== null; // it wrote something, or was too slow; not when it was away
      }
    }
    playKept(mayCall ? "the model gave none" : "no more may be spent on whoever is here");
    await steps.done();
    if (from === "model") {
      const have = (writer.lesson ?? start).steps.slice(start.steps.length);
      const rest = goesOnWith(kept, have, complete && have.length === written);
      if (rest.length) console.warn(`lesson on slide ${node.label}: goes on with the prepared one after ${have.length} steps`);
      rest.forEach(add);
      // The model didn't get to the end, and nothing else does: he says so, and they can have the rest.
      if (!complete && !rest.length && have.length && !call.rules.playing) add(brokeOffStep(have.map((s) => s.say), node.html));
      await steps.done();
    }
    // Steps from a call that broke off stay: the student may be looking at them.
    const lesson = writer.lesson;
    if (lesson && lesson.steps.length > start.steps.length) {
      const now = await first(db.select({ html: nodes.html }).from(nodes).where(eq(nodes.id, node.id)).limit(1));
      if (now?.html !== node.html) {
        await set({ ...lesson, status: "failed" });
        return all({ type: "lesson.failed", nodeId: node.id });
      }
      await set({ ...lesson, status: "ready" });
      all({ type: "lesson.ready", lesson: writer.lesson! });
      if (from === "model") await after(complete && heard.length === written ? heard : null);
    } else {
      if (isNew) await saveLesson(session.id, { ...start, steps: [], status: "failed" }, cause);
      all({ type: "lesson.failed", nodeId: node.id });
    }
  }
}

const callFor = async (session: SessionRow): Promise<AgentContext["call"]> => ({
  system: await systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion,
});

/* ---------- what the writer is told about a slide ---------- */

/** Where "next" leads after the last step: see "Moving around" in docs/TEACHING.md. */
async function whatComesNext(node: NodeRow): Promise<string | null> {
  const here = await db.select().from(nodes).where(and(eq(nodes.sessionId, node.sessionId), eq(nodes.status, "ready")));
  const next = here.filter((n) => n.kind === node.kind && n.parentId === node.parentId && n.order > node.order).sort((a, b) => a.order - b.order)[0];
  if (next) return `Slide ${next.label}: ${next.title}`;
  const from = here.find((n) => n.id === node.parentId);
  return from ? `back to Slide ${from.label}: ${from.title}, where the lesson goes on` : null;
}

export async function aboutSlide(node: NodeRow): Promise<LessonSlide> {
  const ask = node.eventId ? (await first(db.select({ ask: events.ask }).from(events).where(eq(events.id, node.eventId)).limit(1)))?.ask : undefined;
  return {
    label: node.label, title: node.title, next: await whatComesNext(node),
    madeFor: ask ? { question: ask.question, preset: ask.preset, format: ask.format } : null,
    lang: slideLang(node.html), wishes: (await getPrefs(await ownerOfSession(node.sessionId))).wishes ?? null,
  };
}

/* ---------- a question changes the lesson ---------- */

/**
 * Takes out the steps still to come that an answer has made needless, or puts new ones in place of all of them. `asked`: where
 * the question found them. null when nothing changes, or when the lesson wasn't there as a whole yet.
 */
export async function changeAhead(
  sessionId: string, eventId: string, asked: SoFar, { said, rest }: Ahead, isOn: Doing["isOn"],
): Promise<{ lesson: Lesson; after: string } | null> {
  const { after, ahead } = asked;
  const now = asked.lesson && await currentLesson(asked.lesson.nodeId);
  if (!after || !ahead.length || now?.status !== "ready" || asked.lesson?.status !== "ready" || now.id !== asked.lesson.id) return null;
  // The last step leads on to the next slide, so only a new ending can take its place.
  const over = rest.length ? ahead : ahead.filter((s) => said.includes(s.id) && s.id !== now.steps.at(-1)!.id);
  // The student may have moved on since the call began. Whatever they've seen by now stays.
  const seen = (await seenSteps(sessionId, now)).add(after);
  const gone = new Set(over.filter((s) => !seen.has(s.id)).map((s) => s.id));
  if (!gone.size && !rest.length) return null;
  const nextId = await stepIds(now.id);
  const added: LessonStep[] = [];
  for (const s of rest) added.push({ id: nextId(), detour: false, ...(await playable(s, { isOn })) });
  const lesson: Lesson = { ...now, version: now.version + 1, steps: [...now.steps.filter((s) => !gone.has(s.id)), ...added] };
  await saveLesson(sessionId, lesson, eventId);
  return { lesson, after };
}
