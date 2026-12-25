// Short ways to write down the lessons that come with the app. Each gives a step in the form the model writes one, so it goes
// through the same reading (readStep in lib/agents/lesson.ts) and names things by their number and first words.
import type { LessonStep } from "../../types";
import type { NotedQuestion, PreparedStep } from "../types";

interface Extra { face?: LessonStep["face"]; auto?: boolean; added?: string; move?: "point" | "ring" | "underline" | "spotlight" }

const step = (say: string, at: string | null, { face = "attentive", auto = false, added, move = "point" }: Extra, more: Record<string, unknown> = {}): PreparedStep =>
  ({ at, move: at ? move : "none", to: null, say, added: added ?? null, face, pace: auto ? "auto" : "press", check: null, act: null, ...more });

/** He says something, at a thing on the slide or at none. auto: the next step completes the thought. */
export const says = (say: string, at: string | null = null, extra: Extra = {}) => step(say, at, extra);

/** One of the slide's questions. `say`: when it needs other words here than in the notes. */
export const asks = (q: NotedQuestion, at: string | null = null, say = q.ask, extra: Extra = {}) => step(say, at, { face: "curious", ...extra }, {
  act: { type: "choose", options: [{ label: q.right.label, right: true, reply: q.right.reply }, ...q.wrong.map((w) => ({ label: w.label, right: false, reply: w.nudge }))] },
});

/** They find it on the slide by tapping it. */
export const finds = (say: string, at: string, right: string, wrong: string) => step(say, null, { face: "curious" }, { pace: "click", check: { at, right, wrong } });

/** Several places in view together. Marks: the thing, and what is written next to it. */
export const rings = (say: string, marks: [at: string, text: string | null][], extra: Extra = {}) =>
  step(say, null, extra, { act: { type: "draw", marks: marks.map(([at, text]) => ({ move: "ring", at, to: null, text })) } });
