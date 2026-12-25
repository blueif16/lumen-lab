// Whether somebody had help with a question before they first answered it. One rule for both sides: what he says about it at the
// end of a slide (lib/lesson/loop.ts), and when it comes back (./trail.ts).
import { LATER_MS } from "./schedule";
import { rowIdIn } from "./types";

/** A step he showed them. */
export interface Shown { lessonId: string; stepId: string; at: number }

/**
 * Anything else he showed them on this slide between asking and their answer: they asked him, went on, or went back to look.
 * Another of the questions that came back tells them nothing about this one. `shown`: the slide's steps in the order they came
 * up, until that answer. Where a night lies between, it's asked anew.
 */
export function hadHelp(shown: Shown[], question: Pick<Shown, "lessonId" | "stepId">, answeredAt: number): boolean {
  const isIt = (e: Shown) => e.lessonId === question.lessonId && e.stepId === question.stepId;
  const asked = shown.findIndex((e) => isIt(e) && answeredAt - e.at < LATER_MS);
  return asked >= 0 && shown.slice(asked + 1).some((e) => !isIt(e) && !(rowIdIn(question.stepId) && rowIdIn(e.stepId)));
}
