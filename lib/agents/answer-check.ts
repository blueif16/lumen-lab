// A second look at what he answers (docs/design/answers.md): a short call beside the answer that compares each step with the
// slide records. It starts when the first step is with the student and never holds that one up. The steps after it wait for it
// while the student reads: what contradicts the course is said right from the start there, and what he got wrong in a step
// they have already read he puts right in his next one. It also settles the mark "Not in your slides", because the model
// marks its own sentences badly.
// Questions with a right answer go through questionGuard (./check.ts) as in a lesson.
import { z } from "zod";
import { checkAnswerUser, type ComparedStep } from "../prompts/answer";
import type { LessonStep, StepAct } from "../types";
import { askCheck, noCost, type Cost } from "./check";
import type { AgentContext } from "./context";

export interface Compared {
  /** wrong: `fix` has what is so. unchecked: the check didn't come through, so nothing is known. */
  verdict: "holds" | "beyond" | "wrong" | "unchecked";
  /** The fact no slide has, for the mark. Only with "beyond". */
  beyond: string | null;
  /** What he says instead, or next when the step had been said already. Only with "wrong". */
  fix: string | null;
  /** What the slide records say about it. */
  record: string;
  /** A question about what the student means or wants: whatever they pick is right. */
  open: boolean;
}

const reply = z.object({
  steps: z.array(z.object({
    n: z.number().int(), record: z.string(), holds: z.enum(["yes", "beyond", "no"]), beyond: z.string().nullable(), fix: z.string().nullable(), open: z.boolean(),
  })),
  look: z.string().nullable(),
});

/** The limits of a step (writtenStepSchema and `added` in lib/agents/lesson.ts). */
const MAX_SAY = 320, MAX_ADDED = 160;
const unchecked = (record = ""): Compared => ({ verdict: "unchecked", beyond: null, fix: null, record, open: false });

/** What a step does, for the check: a question with its key, or a slide with what it is to show. */
export function doesInWords({ act, check, anchors }: Pick<LessonStep, "act" | "check" | "anchors">, slide?: { title: string; brief: string } | null): string | null {
  if (check) return `it asks them to tap "${anchors.find((a) => a.n === check.n)?.text ?? ""}", and says "${check.right}" when they do and "${check.wrong}" when they tap something else`;
  switch (act?.type) {
    case "choose": return `it asks them to pick: ${act.options.map((o) => `"${o.label}" (${o.right ? "marked right" : "marked wrong"}, and he then says "${o.reply}")`).join("; ")}`;
    case "make": return slide ? `it makes them a slide, "${slide.title}": ${slide.brief}` : null;
    default: return null;
  }
}

export interface Comparison {
  /** One verdict for each number in `which`, in that order. */
  steps: Compared[];
  /** What he has just said he's looking up, as a search for the web. */
  look: string | null;
}

/** Never rejects. */
export async function compareSteps(call: AgentContext["call"], o: Parameters<typeof checkAnswerUser>[0], cost: Cost = noCost()): Promise<Comparison> {
  try {
    const { steps, look } = await askCheck(call, { name: `answer ${o.where}`, user: checkAnswerUser(o), schema: reply, cost });
    return { look: look?.trim() || null, steps: o.which.map((n) => {
      const found = steps.find((s) => s.n === n);
      if (!found) return unchecked();
      const [record, open] = [found.record.trim(), found.open];
      const fix = found.fix?.trim() ?? "", beyond = found.beyond?.trim() ?? "";
      // Something is wrong with it, and nobody knows what is so: that helps the student as little as no check.
      if (found.holds === "no") return fix && [...fix].length <= MAX_SAY ? { verdict: "wrong", beyond: null, fix, record, open } : unchecked(record);
      return found.holds === "beyond" && beyond ? { verdict: "beyond", beyond: beyond.slice(0, MAX_ADDED), fix: null, record, open } : { verdict: "holds", beyond: null, fix: null, record, open };
    }) };
  } catch (e) {
    if (!call.signal?.aborted) console.error(`check of an answer on ${o.where}:`, (e as Error).message);
    return { steps: o.which.map(() => unchecked()), look: null };
  }
}

/** What they meant can't be wrong, so nothing there is marked: each answer becomes something they say by pressing it. */
export const asOffer = (act: Extract<StepAct, { type: "choose" }>): StepAct =>
  ({ type: "offer", options: act.options.map(({ label }) => ({ label, question: label, format: null })) });

/** For whoever builds a slide out of an answer that had something wrong in it. */
export const whatIsSo = (wrong: Compared[]): WhatIsSo | null =>
  wrong.length ? {
    forBuilder: `The brief was written by someone who had this wrong. What is so, and what the slide has to show: ${wrong.map((w) => [w.fix, w.record && `(${w.record})`].filter(Boolean).join(" ")).join(" ")}`,
    words: wrong.map((w) => w.fix).filter(Boolean).join(" "),
  } : null;
/** What the comparison found to be so where he was wrong. `forBuilder` is an instruction; only `words` may stand in front of a student. */
export interface WhatIsSo { forBuilder: string; words: string }

export type { ComparedStep };
