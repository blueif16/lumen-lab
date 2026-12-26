// The agent that writes steps: a slide's lesson, or the answer to a question. One call writes them all, and each one is handed
// over the moment it closes.
import { z } from "zod";
import { LAYOUTS } from "../board/types";
import { callModel } from "../model";
import { NO_WORDS } from "../prompts/build";
import { awayFrom } from "../service";
import { FORMATS, stepActSchema, writtenStepSchema, type LessonStep, type StepAct, type Target } from "../types";
import type { AgentContext } from "./context";
import { JsonStream } from "./json-stream";

const words = z.string().trim().min(1);
const ref = z.union([z.string(), z.number()]);
const [choose, offer, , , reply, draw, remember] = stepActSchema.options;
const mark = draw.shape.marks.element;
/** What a step does, as the model writes it: it names things and slides, and knows no numbers for sure and no ids. */
const writtenActSchema = z.discriminatedUnion("type", [
  choose.refine((a) => a.options.some((o) => o.right), "no answer is right"), offer, reply, remember,
  z.object({ type: z.literal("make"), format: z.enum(FORMATS), title: words, brief: words }),
  z.object({ type: z.literal("go"), slide: words }),
  z.object({ type: z.literal("draw"), marks: z.array(mark.extend({ at: ref, to: ref.nullable() })).min(1).max(8) }),
  /** board: "new", or the id of a board this session has. acts.ts settles which. */
  z.object({ type: z.literal("board"), board: words, layout: z.enum(LAYOUTS), topic: words }),
]);
/** The same with the marks on things that are there. What a slide becomes is settled in acts.ts. */
export type WrittenAct = Exclude<z.infer<typeof writtenActSchema>, { type: "draw" }> | Extract<StepAct, { type: "draw" }>;
/** A step before it has its place in a lesson. */
export type NewStep = Omit<LessonStep, "id" | "detour" | "act"> & { act?: WrittenAct };

export interface StepRules {
  /** What the model was shown. A number that isn't in here never reaches the page. */
  targets: Target[];
  /** A quiz or game that isn't over: pointing at a card could give it away, and a tap belongs to the game. */
  playing: boolean;
}

/** Text a student may be asked to find, or that gives a hint when the cursor goes there. */
const PLAYED_WITH = new Set<Target["kind"]>(["option", "card", "control"]);

const letters = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * The thing a step means. The model writes its number and its first words ("3 Tank"), because it sometimes takes the number
 * next to the right one and hardly ever the wrong words. So the words decide when the two disagree.
 * undefined: there is no such thing. "unsure": the number exists and its words say something else, or several things say this.
 */
export function findTarget(ref: string | number, targets: Target[]): Target | "unsure" | undefined {
  const [, n, rest] = String(ref).match(/^\s*(\d*)[\s:.)]*([\s\S]*)$/)!;
  const numbered = n ? targets.find((t) => t.n === Number(n)) : undefined;
  const words = letters(rest);
  if (numbered && !words) return numbered;
  const says = (wanted: string) => (t: Target) => letters(t.text || NO_WORDS).includes(wanted);
  if (numbered && says(words)(numbered)) return numbered;
  const wanted = numbered ? words : letters(String(ref));
  const same = targets.filter(says(wanted));
  // A box says what each of its lines says. Whatever says this and nothing else is meant.
  const exact = same.filter((t) => letters(t.text) === wanted);
  if (exact.length === 1) return exact[0];
  return same.length === 1 ? same[0] : numbered || same.length ? "unsure" : undefined;
}

// The order is the order the model writes in: first what the step is about, then what to say about it.
const shape = writtenStepSchema.shape;
const replySchema = z.object({
  at: ref.nullable(), move: shape.move, to: ref.nullable(), say: shape.say, face: shape.face, pace: shape.pace,
  check: z.object({ at: ref, right: shape.say, wrong: shape.say }).nullable(),
  // These two are extras, so a bad one never costs the step its sentence.
  added: z.string().trim().max(160).nullish().catch(null),
  act: writtenActSchema.nullish().catch(null),
});

/** The marks on things that are there. Like a step, a mark never goes on a card that's still in play. */
function readMarks(marks: { move: "ring" | "underline" | "trace" | "point"; at: string | number; to: string | number | null; text: string | null }[], { targets, playing }: StepRules) {
  const there = (r: string | number) => {
    const t = findTarget(r, targets);
    return t && t !== "unsure" && !(playing && PLAYED_WITH.has(t.kind)) ? t : null;
  };
  const read = marks.flatMap(({ move, text, ...m }) => {
    const at = there(m.at), to = move === "trace" && m.to !== null ? there(m.to) : null;
    return at && (move !== "trace" || (to && to !== at)) ? [{ move, text: text || null, at, to }] : [];
  });
  return { marks: read.map((m) => ({ ...m, at: m.at.n, to: m.to?.n ?? null })), on: read.flatMap((m) => [m.at, m.to]) };
}

/** The step as the page gets it, or what is wrong with it. */
export function readStep(raw: unknown, { targets, playing }: StepRules): NewStep | string {
  const parsed = replySchema.safeParse(raw);
  if (!parsed.success) return `a step is not valid: ${z.prettifyError(parsed.error)}`;
  const { say, face, added } = parsed.data;
  let { move, pace } = parsed.data;
  const [at0, to0, find] = [parsed.data.at, parsed.data.to, parsed.data.check?.at ?? null].map((r) => (r === null ? null : findTarget(r, targets)));
  if (find === undefined || find === "unsure") return `a step asks for something that isn't on the slide: ${JSON.stringify(parsed.data)}`;
  // Without a place to point at, the sentence still helps.
  let at = at0 === "unsure" ? null : at0 ?? null;
  let to = to0 === "unsure" ? null : to0 ?? null;
  const drawn = parsed.data.act?.type === "draw" ? readMarks(parsed.data.act.marks, { targets, playing }) : null;
  const act: WrittenAct | null = parsed.data.act?.type !== "draw" ? parsed.data.act ?? null : drawn!.marks.length ? { type: "draw", marks: drawn!.marks } : null;

  const { right, wrong } = parsed.data.check ?? {};
  // One thing to do at a time, and what the act asks for comes first.
  const check = pace === "click" && !playing && !act && find ? { n: find.n, right: right!, wrong: wrong! } : null;
  if (pace === "click" && !check) pace = "press";
  // The cursor would be standing on the thing they have to find.
  if (check && (at === find || to === find)) at = null;
  if (playing && [at, to].some((t) => t && PLAYED_WITH.has(t.kind))) at = null;
  if (move !== "trace" || to === at) to = null;
  if (move === "trace" && !to) move = "point";
  if (!at || move === "none") [at, to, move] = [null, null, "none"];

  const step = writtenStepSchema.safeParse({ say, move, at: at?.n ?? null, to: to?.n ?? null, face, pace, check });
  if (!step.success) return `a step is not valid: ${z.prettifyError(step.error)}`;
  return { ...step.data, anchors: [...new Set([at, to, check && find, ...(act && drawn ? drawn.on : [])])].filter((t): t is Target => !!t), ...(added && { added }), ...(act && { act }) };
}

/**
 * A step in the form the model writes one, naming each thing by its number and its words. readStep gives it back, also on
 * another list of the same things: the words decide.
 */
export function writtenForm({ anchors, act, check, at, to, ...step }: NewStep): Record<string, unknown> & { say: string } {
  const thing = (n: number | null) => {
    const t = n === null ? undefined : anchors.find((a) => a.n === n);
    return t ? `${t.n} ${t.text.slice(0, 80) || NO_WORDS}` : null;
  };
  return {
    ...step, at: thing(at), to: thing(to), check: check && { at: thing(check.n), right: check.right, wrong: check.wrong },
    ...(act && { act: act.type === "draw" ? { ...act, marks: act.marks.map((m) => ({ ...m, at: thing(m.at), to: thing(m.to) })) } : act }),
  };
}

// What the model is held to while it writes. Only the shape: the limits are checked afterwards. `added` comes after
// `say` because the model judges a finished sentence far better than one it is about to write. `material` is for the model
// alone: it counts what there is for a game before it has named one, because afterwards it makes the material fit.
const thing = z.string().nullable();
const wireAct = {
  choose: z.object({ type: z.literal("choose"), options: z.array(z.object({ label: z.string(), right: z.boolean(), reply: z.string() })).min(2).max(4) }),
  offer: z.object({ type: z.literal("offer"), options: z.array(z.object({ label: z.string(), question: z.string().nullable(), format: z.enum(FORMATS).nullable() })).min(1).max(3) }),
  reply: z.object({ type: z.literal("reply") }),
  draw: z.object({ type: z.literal("draw"), marks: z.array(z.object({ move: mark.shape.move, at: z.string(), to: thing, text: thing })).min(1).max(8) }),
  make: z.object({ type: z.literal("make"), material: z.string().nullable(), format: z.enum(FORMATS), title: z.string(), brief: z.string() }),
  go: z.object({ type: z.literal("go"), slide: z.string() }),
  remember: z.object({ type: z.literal("remember"), text: z.string(), asked: z.boolean() }),
  board: z.object({ type: z.literal("board"), board: z.string(), layout: z.enum(LAYOUTS), topic: z.string() }),
};
const wireStep = z.object({
  at: thing, move: shape.move, to: thing, say: z.string(), added: z.string().nullable(), face: shape.face, pace: shape.pace,
  check: z.object({ at: z.string(), right: z.string(), wrong: z.string() }).nullable(),
});
// A lesson is written before anyone has said a word, so it makes no slides, goes nowhere, opens no board and has nothing to
// remember.
const lessonStep = wireStep.extend({ act: z.union([wireAct.choose, wireAct.reply, wireAct.offer, wireAct.draw]).nullable() });
const liveStep = wireStep.extend({ act: z.union(Object.values(wireAct)).nullable() });
// The plan the model writes to itself first is here because the steps follow it closely: a question to the student that isn't
// in it hardly ever gets asked, and until Dec 24 the plan named the stops first and one question after them, so in 531 lessons
// none asked before it had explained (docs/design/notes.md). Now the question they try comes before the stops. The first step
// waits for this plan to be written, so it is no longer than it was.
const SCHEMAS = {
  lesson: z.toJSONSchema(z.object({ missed: z.string(), ask: z.string().nullable(), stops: z.array(z.string()), alone: z.string().nullable(), steps: z.array(lessonStep).min(1) })),
  lesson_change: z.toJSONSchema(z.object({ steps: z.array(lessonStep).min(1) })),
  live: z.toJSONSchema(z.object({ want: z.string(), steps: z.array(liveStep).min(1), said: z.array(z.string()), rest: z.array(lessonStep).nullable() })),
} as Record<"lesson" | "lesson_change" | "live", Record<string, unknown>>;

export interface LessonCall {
  role: keyof typeof SCHEMAS;
  user: string;
  rules: StepRules;
  /** The slide's label, for the call log. */
  label: string;
  /** With more steps than this, the last one takes the place of the others past it: it's the one that leads on. */
  max: number;
}

/** What becomes of the steps of the lesson that are still to come (live only). */
export interface Ahead {
  /** Ids of those that have nothing left to say. */
  said: string[];
  /** Written in place of all of them. */
  rest: NewStep[];
  /** The reply came through to its end, with at least one step in it. */
  complete: boolean;
  /** Not one step came, and it was because the model couldn't be reached. */
  away?: boolean;
}

/**
 * Resolves when the call is over, however it went.
 * A reply without a single usable step is asked for once more, because nobody has seen anything of it yet.
 */
export async function writeSteps(call: AgentContext["call"], { role, user, rules, label, max }: LessonCall, onStep: (step: NewStep) => void): Promise<Ahead> {
  const nothing: Ahead = { said: [], rest: [], complete: false };
  let again = true, away = false;
  for (let attempt = 0; attempt < 2 && again; attempt++) {
    let written = 0;
    let last: NewStep | null = null;
    const ahead: Ahead = { said: [], rest: [], complete: true };
    const breaks = (why: string) => { problems.push(why); ahead.rest = []; ahead.complete = false; }; // half an ending can't replace a whole one
    const problems: string[] = [];
    const take = (use: (step: NewStep) => void) => (raw: unknown) => {
      const step = readStep(raw, rules);
      if (typeof step === "string") return void problems.push(step);
      const { act } = raw as { act?: unknown };
      if (act && !step.act) problems.push(`what a step does can't be used: ${JSON.stringify(act)}`);
      use(step);
    };
    const stream = new JsonStream({
      steps: take((step) => {
        if (++written < max) onStep(step);
        else last = step;
      }),
      said: (id) => { if (typeof id === "string") ahead.said.push(id); },
      rest: take((step) => ahead.rest.push(step)),
    }, (problem) => problems.push(problem));
    try {
      const { record } = await callModel({ ...call, role, nodeKey: label, user, schema: SCHEMAS[role], onDelta: (t) => stream.push(t) });
      if (record.status !== "ok" || !stream.complete) breaks("the reply was cut off");
    } catch (e) {
      if (call.signal?.aborted) return nothing;
      breaks((e as Error).message);
      away = !!awayFrom(e);
      again = false; // callModel has already tried again
    }
    if (problems.length) console.error(`${role} on slide ${label}:`, problems.join(" | "));
    if (last) onStep(last);
    if (written) return ahead;
  }
  return { ...nothing, away };
}
