// The agent that writes a lesson's steps. One call writes them all, and each one is handed over the moment it closes.
import { z } from "zod";
import { callModel } from "../fireworks";
import { NO_WORDS } from "../prompts/build";
import { writtenStepSchema, type LessonStep, type Target } from "../types";
import type { AgentContext } from "./context";
import { JsonStream } from "./json-stream";

/** A step before it has its place in a lesson. */
export type NewStep = Omit<LessonStep, "id" | "detour">;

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
 * undefined: there is no such thing. "unsure": the number exists, and its words say something else.
 */
export function findTarget(ref: string | number, targets: Target[]): Target | "unsure" | undefined {
  const [, n, rest] = String(ref).match(/^\s*(\d*)[\s:.)]*([\s\S]*)$/)!;
  const numbered = n ? targets.find((t) => t.n === Number(n)) : undefined;
  const words = letters(rest);
  if (numbered && !words) return numbered;
  const says = (wanted: string) => (t: Target) => letters(t.text || NO_WORDS).includes(wanted);
  if (numbered && says(words)(numbered)) return numbered;
  const same = targets.filter(says(numbered ? words : letters(String(ref))));
  return same.length === 1 ? same[0] : numbered && "unsure";
}

// The order is the order the model writes in: first what the step is about, then what to say about it.
const shape = writtenStepSchema.shape;
const ref = z.union([z.string(), z.number()]);
const replySchema = z.object({
  at: ref.nullable(), move: shape.move, to: ref.nullable(), say: shape.say, face: shape.face, pace: shape.pace,
  check: z.object({ at: ref, right: shape.say, wrong: shape.say }).nullable(),
  added: z.string().trim().max(160).nullish().catch(null), // a note about the step, so a bad one never costs the step
});
/** The step as the page gets it, or what is wrong with it. */
export function readStep(raw: unknown, { targets, playing }: StepRules): NewStep | string {
  const parsed = replySchema.safeParse(raw);
  if (!parsed.success) return `a step is not valid: ${z.prettifyError(parsed.error)}`;
  const { say, face, added } = parsed.data;
  let { move, pace } = parsed.data;
  const [at0, to0, find] = [parsed.data.at, parsed.data.to, parsed.data.check?.at ?? null].map((r) => (r === null ? null : findTarget(r, targets)));
  if ([at0, to0, find].includes(undefined) || find === "unsure") return `a step is about something that isn't on the slide: ${JSON.stringify(parsed.data)}`;
  let at = at0 === "unsure" ? null : at0!;
  let to = to0 === "unsure" ? null : to0!;

  const { right, wrong } = parsed.data.check ?? {};
  const check = pace === "click" && !playing && find ? { n: find.n, right: right!, wrong: wrong! } : null;
  if (pace === "click" && !check) pace = "press";
  // The cursor would be standing on the thing they have to find.
  if (check && (at === find || to === find)) at = null;
  if (playing && [at, to].some((t) => t && PLAYED_WITH.has(t.kind))) at = null;
  if (move !== "trace" || to === at) to = null;
  if (move === "trace" && !to) move = "point";
  if (!at || move === "none") [at, to, move] = [null, null, "none"];

  const step = writtenStepSchema.safeParse({ say, move, at: at?.n ?? null, to: to?.n ?? null, face, pace, check });
  if (!step.success) return `a step is not valid: ${z.prettifyError(step.error)}`;
  return { ...step.data, anchors: [...new Set([at, to, check && find])].filter((t): t is Target => !!t), ...(added && { added }) };
}

// What the model is held to while it writes. Only the shape: the limits are checked afterwards. `added` comes after
// `say` because the model judges a finished sentence far better than one it is about to write.
const thing = z.string().nullable();
const wireStep = z.object({
  at: thing, move: shape.move, to: thing, say: z.string(), added: z.string().nullable(), face: shape.face, pace: shape.pace,
  check: z.object({ at: z.string(), right: z.string(), wrong: z.string() }).nullable(),
});
const SCHEMAS = {
  lesson: z.toJSONSchema(z.object({ missed: z.string(), stops: z.array(z.string()), steps: z.array(wireStep).min(1) })),
  lesson_change: z.toJSONSchema(z.object({ steps: z.array(wireStep).min(1), said: z.array(z.string()), rest: z.array(wireStep).nullable() })),
} as Record<"lesson" | "lesson_change", Record<string, unknown>>;

export interface LessonCall {
  role: "lesson" | "lesson_change";
  user: string;
  rules: StepRules;
  /** The slide's label, for the call log. */
  label: string;
  /** With more steps than this, the last one takes the place of the others past it: it's the one that leads on. */
  max: number;
}

/** What becomes of the steps still to come (lesson_change only). */
export interface Ahead {
  /** Ids of those that have nothing left to say. */
  said: string[];
  /** Written in place of all of them. */
  rest: NewStep[];
}

/**
 * Resolves when the call is over, however it went.
 * A reply without a single usable step is asked for once more, because nobody has seen anything of it yet.
 */
export async function writeSteps(call: AgentContext["call"], { role, user, rules, label, max }: LessonCall, onStep: (step: NewStep) => void): Promise<Ahead> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let written = 0;
    let last: NewStep | null = null;
    const ahead: Ahead = { said: [], rest: [] };
    const problems: string[] = [];
    const take = (use: (step: NewStep) => void) => (raw: unknown) => {
      const step = readStep(raw, rules);
      if (typeof step === "string") problems.push(step);
      else use(step);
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
      // What was cut off can't replace a whole ending.
      if (record.status !== "ok" || !stream.complete) { problems.push("the reply was cut off"); ahead.rest = []; }
    } catch (e) {
      problems.push((e as Error).message);
      if (!written) { console.error(`lesson on slide ${label}:`, problems.join(" | ")); return ahead; } // callModel has already tried again
      ahead.rest = [];
    }
    if (problems.length) console.error(`lesson on slide ${label}:`, problems.join(" | "));
    if (last) onStep(last);
    if (written) return ahead;
  }
  return { said: [], rest: [] };
}
