// Nothing wrong reaches a student unseen (docs/design/checks.md). A second call goes over what the first one wrote: it answers
// each question without seeing which answer is marked right, looks at a finished slide as a picture, and holds a plan against
// its articles. What it finds goes back with the reason, once. What still doesn't hold is left out or told more simply.
//
// For lessons, the one thing to call is `questionGuard`: give it each step the moment it's written.
//
//   const sure = questionGuard(call, { label: node.label, targets, playing });
//   const onStep = (step: NewStep) => { const held = sure(step); steps.add(async () => { const ok = await held; if (ok) … }); };
//
// A step without a question comes straight back. A question is checked while the student is on the steps before it, and waits
// HOLD_MS for that at most. A lesson that begins with a question begins at once: if that one turns out wrong, the step after it
// puts it right. null: it didn't hold twice, so leave it out.
import { createHash } from "node:crypto";
import { z } from "zod";
import { callModel, type CallOptions } from "../model";
import { putRightUser, rewriteQuestionUser, solveUser, withPlaces, type AskedBlind } from "../prompts/check";
import type { CallRole, Target } from "../types";
import { saveCheck } from "./checks-store";
import type { AgentContext } from "./context";
import { writeSteps, type NewStep, type StepRules } from "./lesson";

type Call = AgentContext["call"];

/* ---------- what a check costs ---------- */

/** Calls, tokens and time of everything done for one check, its corrections too. */
export interface Cost { calls: number; tokensIn: number; tokensOut: number; ms: number }
export const noCost = (): Cost => ({ calls: 0, tokensIn: 0, tokensOut: 0, ms: 0 });

// The checks use limits that fit and are otherwise unused: "router" (900 tokens, 8 s, temperature 0) hasn't been called since
// "live" took over its work. In the call log they are told apart by nodeKey, "check …".
const SHORT: CallRole = "router";

/** One check's call: JSON that fits `schema`. Never part of a question's own timings. Throws when nothing usable came. */
export async function askCheck<T>(call: Call, o: { name: string; user: string; schema: z.ZodType<T>; cost: Cost; role?: CallRole; picture?: string | null }): Promise<T> {
  const { document, ...by } = call;
  const user = withPlaces(o.user, await document);
  const t0 = performance.now();
  const opts: CallOptions = {
    ...by, eventId: undefined, role: o.role ?? SHORT, nodeKey: `check ${o.name}`, user, picture: o.picture ?? null,
    schema: z.toJSONSchema(o.schema) as Record<string, unknown>,
  };
  o.cost.calls++;
  try {
    const { text, record } = await callModel(opts);
    o.cost.tokensIn += record.promptTokens ?? 0;
    o.cost.tokensOut += record.completionTokens ?? 0;
    if (record.status === "truncated") throw new Error(`the check of ${o.name} ran out of room`);
    return o.schema.parse(JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")));
  } finally {
    o.cost.ms += Math.round(performance.now() - t0);
  }
}

/* ---------- questions ---------- */

/** A question with its key. */
export interface Question extends AskedBlind {
  /** Places in `options`, from 0, of everything that counts as right. Usually one; two boxes that are the same thing count as one answer. */
  right: number[];
  /** What stands on the slide it is asked on. A slide he made isn't in the slide records, so its own case is only here. */
  on?: string[];
}

/** holds: solved blind, the same single answer came out. wrong: see `reason`. unchecked: the check itself didn't come through. */
export type QuestionVerdict = { verdict: "holds" } | { verdict: "wrong"; reason: string } | { verdict: "unchecked"; reason: string };

/**
 * One entry for each question, and a reply with more is no reply. The words "answers" and "n" used to stand here, and in 8 of 20
 * replies there was an entry for every option instead: we read the first one, and threw out good questions (Dec 25).
 */
const solved = (questions: number) => z.object({
  questions: z.array(z.object({ question: z.number().int(), because: z.string(), fits: z.array(z.number().int()) })).max(questions),
});

/** What is wrong with a question whose blind answer is `fits` (places from 0), or null. */
export function disagreement(q: Question, fits: number[], because: string): string | null {
  const name = (i: number) => `"${q.options[i]}"`;
  const real = [...new Set(fits)].filter((i) => i >= 0 && i < q.options.length);
  const key = q.right.map(name).join(" and ");
  if (!real.length) return `Answered without knowing the key, none of the answers came out right, also not ${key}, which is marked as right. ${because}`;
  const others = real.filter((i) => !q.right.includes(i));
  if (!others.length) return null;
  return real.length === others.length
    ? `Answered without knowing the key, ${others.map(name).join(" and ")} came out right, and not ${key}, which is marked as right. ${because}`
    : `More than one answer can be right: ${others.map(name).join(" and ")} as well as ${key}, which is the only one marked as right. ${because}`;
}

/** The places of the options in an order that follows from their words, so it's the same every time. */
function mixed(options: string[]): number[] {
  const rank = (i: number) => createHash("sha256").update(`${options.length} ${options[i]}`).digest("hex");
  return options.map((_, i) => i).sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
}

/** More answers than this don't fit into one reply (900 tokens) in every language. A game has up to eight. */
const TOGETHER = 4;

/**
 * Answers the questions from the slide records without being told which answers are marked right. One verdict for each, in
 * their order. Never throws. `where`: "Slide 3". `before`: what was said just before them. `picture`: the slide, when the
 * questions are about a drawing on it.
 */
export async function checkQuestions(call: Call, questions: Question[], where: string, before: string[] = [], cost: Cost = noCost(), picture: string | null = null): Promise<QuestionVerdict[]> {
  if (questions.length > TOGETHER) {
    const parts = Array.from({ length: Math.ceil(questions.length / TOGETHER) }, (_, i) => questions.slice(i * TOGETHER, (i + 1) * TOGETHER));
    return (await Promise.all(parts.map((part) => checkQuestions(call, part, where, before, cost, picture)))).flat();
  }
  if (!questions.length) return [];
  // The instructions in the system message say where a writer puts the right answer, so the places are changed first.
  const orders = questions.map((q) => (q.how === "tap" ? q.options.map((_, i) => i) : mixed(q.options)));
  const blind = questions.map((q, i) => ({ ask: q.ask, how: q.how, options: orders[i].map((k) => q.options[k]) }));
  const on = [...new Set(questions.flatMap((q) => q.on ?? []))];
  try {
    const { questions: entries } = await askCheck(call, { name: `question ${where}`, user: solveUser(blind, where, before, on, !!picture), schema: solved(questions.length), cost, picture });
    return questions.map((q, i) => {
      const a = entries.find((x) => x.question === i + 1);
      if (!a) return { verdict: "unchecked", reason: "the check left this question out" };
      const reason = disagreement(q, a.fits.map((n) => orders[i][n - 1] ?? -1), a.because.trim());
      return reason ? { verdict: "wrong", reason } : { verdict: "holds" };
    });
  } catch (e) {
    if (!call.signal?.aborted) console.error(`check of the question on ${where}:`, (e as Error).message);
    return questions.map(() => ({ verdict: "unchecked", reason: (e as Error).message }));
  }
}

/** What a text says, without its spaces and punctuation. The vowel signs of Hindi or Thai count, and so does a lone "+". */
const letters = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "") || s.trim();
/** The same thing for whoever taps: a box and the label in it, or two things with the same words. */
function sameThing(a: Target, b: Target): boolean {
  if (a.n === b.n || letters(a.text) === letters(b.text)) return true;
  if (!a.bbox || !b.bbox) return false;
  const area = ([x0, y0, x1, y1]: number[]) => Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const [p, q] = [a.bbox, b.bbox];
  const shared = area([Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.min(p[2], q[2]), Math.min(p[3], q[3])]);
  const [small, large] = area(p) < area(q) ? [a, b] : [b, a];
  return shared >= 0.9 * area(small.bbox!) && letters(large.text).includes(letters(small.text));
}

/** The question a step puts to the student, with its key: an answer to pick, or a thing to tap. null when it asks nothing that has one. */
export function questionOf(step: Pick<NewStep, "say" | "act" | "check">, targets: Target[]): Question | null {
  if (step.act?.type === "choose") {
    return {
      ask: step.say, options: step.act.options.map((o) => o.label), right: step.act.options.flatMap((o, i) => (o.right ? [i] : [])),
      on: targets.filter((t) => t.kind !== "control").map((t) => t.text.trim()).filter(Boolean),
    };
  }
  const wanted = step.check && targets.find((t) => t.n === step.check!.n);
  if (!wanted) return null;
  const things = targets.filter((t) => t.text.trim() && t.kind !== "control");
  return { ask: step.say, how: "tap", options: things.map((t) => t.text), right: things.flatMap((t, i) => (sameThing(t, wanted) ? [i] : [])) };
}

/** What became of one question, for the record (lib/agents/checks-store.ts). noted: it was out already, and nothing after it put it right. */
export interface QuestionChecked { step: NewStep; verdict: QuestionVerdict["verdict"]; found: string; outcome: "kept" | "fixed" | "left_out" | "noted"; cost: Cost }

/**
 * A question is held for its check this long at most, from the moment it was written. The student needs about 7 s for the step
 * before it, and a check with its correction takes about 4 s. When the model hangs, a question nobody could check goes
 * out as it is, and one that was found wrong is left out.
 */
const HOLD_MS = 6_000;

/** The step as the model writes one, so it reads its own form. The order of the options isn't the one the student gets. */
function asWritten(step: NewStep, targets: Target[]): string {
  const thing = (n: number | null) => { const t = targets.find((x) => x.n === n); return t ? `${t.n} ${t.text}` : null; };
  const { say, face, pace, added = null, act = null, check } = step;
  return JSON.stringify({ at: thing(step.at), move: step.move, to: thing(step.to), say, added, face, pace, check: check && { at: thing(check.n), right: check.right, wrong: check.wrong }, act });
}

/**
 * Watches the questions of one lesson, or of an answer. Give it each step in order, the moment it's written: the check starts
 * then. A step that asks nothing comes back as it is. A question that doesn't hold is written again once with the reason;
 * null: that one didn't hold either. A question that couldn't be checked stays. Never rejects.
 *
 * The first step of a lesson is what the student waits for, so it comes back at once, also when it's a question. When the
 * check then finds it wrong, the step after it is written again so that it says so, while they're still reading and picking.
 */
export function questionGuard(call: Call, o: StepRules & { label: string; holdMs?: number; onChecked?: (c: QuestionChecked) => void }): (step: NewStep) => Promise<NewStep | null> {
  const holdMs = o.holdMs ?? HOLD_MS;
  const where = `Slide ${o.label}`;
  const things = o.targets.map((t) => `${t.n} ${t.text}`);
  const said: string[] = [];
  /** The first step of an answer is out before anything comes here (./aside.ts), and an answer's calls carry their question's id. */
  let isFirst = !call.eventId;
  /** A question that is with the student already. Settles when it's known whether it holds. */
  let out: Promise<Wrong | null> | null = null;
  return (step) => {
    const before = [...said];
    said.push(step.say);
    const question = o.playing ? null : questionOf(step, o.targets);
    const [first, open] = [isFirst, out];
    isFirst = false;
    out = null;
    if (first && question) {
      out = lookBack(step, question);
      return Promise.resolve(step);
    }
    const own = question ? settle(step, question, before) : Promise.resolve(step);
    return open ? open.then((wrong) => (wrong ? putRight(wrong, step, own) : own)) : own;
  };

  /** The question that is out already, with what is wrong with it. `tell` keeps the record once it's known what became of it. */
  interface Wrong { step: NewStep; reason: string; cost: Cost; tell: (c: Omit<QuestionChecked, "cost" | "step">) => void; taken: boolean }

  /** The calls for one question: they are given up when it has been held for as long as it may be. */
  function inTime(): Call {
    const late = AbortSignal.timeout(holdMs);
    return { ...call, signal: call.signal ? AbortSignal.any([call.signal, late]) : late };
  }

  function record(step: NewStep) {
    const cost = noCost();
    const t0 = performance.now();
    const tell = (c: Omit<QuestionChecked, "cost" | "step">) => {
      const spent = { ...cost, ms: Math.round(performance.now() - t0) };
      o.onChecked?.({ ...c, step, cost: spent });
      // The student doesn't wait for the record. A session's calls all carry its course and its own id (affinityKey in lib/sessions.ts).
      const [courseId, sessionId] = call.affinityKey.split(":");
      void saveCheck({ kind: "question", courseId, sessionId: sessionId ?? null, about: `${where}: ${step.say}`, ...c, before: c.verdict === "wrong" ? asWritten(step, o.targets) : null }, spent);
    };
    return { cost, tell };
  }

  async function oneStep(by: Call, user: string, cost: Cost): Promise<NewStep | null> {
    let written: NewStep | null = null;
    cost.calls++;
    const withOwn = withPlaces(user, await by.document);
    await writeSteps(by, { role: "lesson_change", label: o.label, max: 1, rules: { targets: o.targets, playing: false }, user: withOwn }, (s) => { written ??= s; }).catch(() => {});
    return written;
  }

  async function settle(step: NewStep, question: Question, before: string[]): Promise<NewStep | null> {
    const { cost, tell } = record(step);
    const by = inTime();
    const [first] = await checkQuestions(by, [question], where, before, cost);
    if (first.verdict !== "wrong") {
      tell({ verdict: first.verdict, found: "", outcome: "kept" });
      return step;
    }
    const again = await oneStep(by, rewriteQuestionUser({ where, step: asWritten(step, o.targets), reason: first.reason, before, things }), cost);
    const second = again && questionOf(again, o.targets);
    const [verdict] = second ? await checkQuestions(by, [second], where, before, cost) : [];
    const holds = verdict?.verdict === "holds";
    tell({ verdict: "wrong", found: first.reason, outcome: holds ? "fixed" : "left_out" });
    return holds ? again : null;
  }

  async function lookBack(step: NewStep, question: Question): Promise<Wrong | null> {
    const { cost, tell } = record(step);
    const [v] = await checkQuestions(inTime(), [question], where, [], cost);
    if (v.verdict !== "wrong") {
      tell({ verdict: v.verdict, found: "", outcome: "kept" });
      return null;
    }
    const wrong: Wrong = { step, reason: v.reason, cost, tell, taken: false };
    // It was the lesson's only step, so nothing puts it right.
    setTimeout(() => { if (!wrong.taken) tell({ verdict: "wrong", found: v.reason, outcome: "noted" }); }, holdMs).unref();
    return wrong;
  }

  /** The step after a question that was wrong. It says so and asks nothing itself, since that would have to be checked again. */
  async function putRight(wrong: Wrong, next: NewStep, own: Promise<NewStep | null>): Promise<NewStep | null> {
    const { step: asked, reason, cost, tell } = wrong;
    wrong.taken = true;
    const user = putRightUser({ where, asked: asWritten(asked, o.targets), next: asWritten(next, o.targets), reason, things });
    const again = await oneStep(inTime(), user, cost);
    const good = !!again && !questionOf(again, o.targets);
    tell({ verdict: "wrong", found: reason, outcome: good ? "fixed" : "noted" });
    return good ? again : own;
  }
}
