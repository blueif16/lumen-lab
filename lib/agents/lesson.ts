// The agent that writes a lesson's steps. One call writes them all, and each one is handed over the moment it closes.
import { z } from "zod";
import { callModel } from "../fireworks";
import { writtenStepSchema, type LessonStep, type Target, type WrittenStep } from "../types";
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

/** The step as the page gets it, or what is wrong with it. */
export function readStep(raw: unknown, { targets, playing }: StepRules): NewStep | string {
  const parsed = writtenStepSchema.safeParse(raw);
  if (!parsed.success) return `a step is not valid: ${z.prettifyError(parsed.error)}`;
  let { move, at, to, pace, check } = parsed.data;
  const named = [at, to, check?.n].filter((n) => typeof n === "number");
  const anchors = [...new Set(named)].map((n) => targets.find((t) => t.n === n));
  const missing = named.find((n) => !targets.some((t) => t.n === n));
  if (missing !== undefined) return `a step names thing ${missing}, which isn't on the slide`;

  if (pace !== "click" || playing) check = null;
  if (pace === "click" && !check) pace = "press";
  // The cursor would be standing on the thing they have to find.
  if (check && (at === check.n || to === check.n)) at = null;
  if (playing && anchors.some((t) => t && PLAYED_WITH.has(t.kind))) at = null;
  if (move !== "trace" || to === at) to = null;
  if (move === "trace" && to === null) move = "point";
  if (at === null || move === "none") [at, to, move] = [null, null, "none"];

  const used = [at, to, check?.n];
  return { ...parsed.data, move, at, to, pace, check, anchors: anchors.filter((t): t is Target => !!t && used.includes(t.n)) };
}

// The order is the order the model writes in: first what the step is about, then what to say about it.
const shape = writtenStepSchema.shape;
const wireStep = z.object({
  at: shape.at, move: shape.move, to: shape.to, say: z.string(), face: shape.face, pace: shape.pace,
  check: z.object({ n: z.number().int(), right: z.string(), wrong: z.string() }).nullable(),
} satisfies Record<keyof WrittenStep, z.ZodType>);
const SCHEMAS = {
  lesson: z.toJSONSchema(z.object({ goal: z.string(), steps: z.array(wireStep).min(1) })),
  lesson_change: z.toJSONSchema(z.object({ steps: z.array(wireStep).min(1), rest: z.array(wireStep).nullable() })),
} as Record<"lesson" | "lesson_change", Record<string, unknown>>;

export interface LessonCall {
  role: "lesson" | "lesson_change";
  user: string;
  rules: StepRules;
  /** The slide's label, for the call log. */
  label: string;
  /** Steps past this one are left out. */
  max: number;
}

/**
 * Resolves when the call is over, however it went, with the steps that replace the ones still to come (lesson_change only).
 * A reply without a single usable step is asked for once more, because nobody has seen anything of it yet.
 */
export async function writeSteps(call: AgentContext["call"], { role, user, rules, label, max }: LessonCall, onStep: (step: NewStep) => void): Promise<NewStep[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let written = 0;
    const rest: NewStep[] = [];
    const problems: string[] = [];
    const take = (use: (step: NewStep) => void) => (raw: unknown) => {
      const step = readStep(raw, rules);
      if (typeof step === "string") problems.push(step);
      else use(step);
    };
    const stream = new JsonStream({
      steps: take((step) => { if (written++ < max) onStep(step); }),
      rest: take((step) => rest.push(step)),
    }, (problem) => problems.push(problem));
    try {
      const { record } = await callModel({ ...call, role, nodeKey: label, user, schema: SCHEMAS[role], onDelta: (t) => stream.push(t) });
      // What was cut off can't replace a whole ending.
      if (record.status !== "ok" || !stream.complete) { problems.push("the reply was cut off"); rest.length = 0; }
    } catch (e) {
      problems.push((e as Error).message);
      if (!written) { console.error(`lesson on slide ${label}:`, problems.join(" | ")); return []; } // callModel has already tried again
      rest.length = 0;
    }
    if (problems.length) console.error(`lesson on slide ${label}:`, problems.join(" | "));
    if (written) return rest;
  }
  return [];
}
