// What he knows about a slide beyond what is on it, and the lesson that is kept ready for it (docs/design/notes.md).
import type { Target } from "../types";

/** A question whose wrong answers each stand for one misunderstanding, with its solution worked out before the answers were written. */
export interface NotedQuestion {
  /** first: asked before anything is explained, answerable from what they know already. fresh: a new case, for after it. */
  use: "first" | "fresh";
  ask: string;
  working: string;
  right: { label: string; reply: string };
  /** belief: what somebody who picks this thinks. nudge: what he says to it, without the answer. */
  wrong: { label: string; belief: string; nudge: string }[];
}

/** Written once for each slide when a course is read in, and kept with the course. */
export interface TeachingNotes {
  /** The reason under the slide's main point: what the slide states and doesn't explain. */
  why: string;
  /** One case from everyday life in which the same thing happens. */
  everyday: string | null;
  /** The mistake students usually make here, the belief it comes from, and what shows that it isn't so. */
  mistake: { mistake: string; belief: string; shows: string } | null;
  /** Words on the slide that somebody at this point of the course may not know, each in plain words. */
  terms: { term: string; means: string }[];
  /** What must be known before the slide makes sense. */
  before: string[];
  questions: NotedQuestion[];
  /** What these notes state and no slide says. */
  beyond: string[];
}

/**
 * A step of a prepared lesson, in the form the model writes a step in: it names things by their words, so it can be played
 * on the slide as it is then (readStep in lib/agents/lesson.ts gives it today's numbers).
 */
export type PreparedStep = Record<string, unknown> & { say: string };

/** The list of things on the slide a lesson was written for. */
export type PreparedFor = Target[];
