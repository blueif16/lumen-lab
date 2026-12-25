// What a person knows, as the pages and the server share it (docs/design/memory.md).

/** Where a question was asked: a step of a lesson, or a thing on a board. */
export interface AskedAt {
  sessionId?: string;
  nodeId?: string;
  lessonId?: string;
  stepId?: string;
  boardId?: string;
  thingId?: string;
}

/** One time a question was put to someone, from their first answer until they left it. */
export interface Asking {
  /** The first answer. */
  at: number;
  /** What they answered first, in its own words. null: they tapped something without words, or it isn't known. */
  picked: string | null;
  /** The first answer was right. */
  right: boolean;
  /** How many answers they have given this time. */
  tries: number;
  /** On a board: when the last of them came. A widget that is loaded again starts counting at 1, and an answer may arrive twice. */
  lastAt?: number;
  /** They got it in the end. */
  solved: boolean;
  /** They had help with it before their first answer. */
  helped: boolean;
  /** How sure they said they were. Missing: nobody asked. */
  sure?: boolean;
  /** Put to them when they came back, or because they asked for it: not in the lesson that had just taught it. */
  again?: boolean;
  from: AskedAt;
}

/* ---------- the questions that come back, as a stream of steps beside the lesson ---------- */

/** What such a stream has in place of the question it answers: `Lesson.aside.eventId`, with why it was brought. */
export const RECALL = "recall:";
type Beside = { aside?: { eventId: string } | null } | null | undefined;
export const isRecall = (lesson: Beside): boolean => !!lesson?.aside?.eventId.startsWith(RECALL);
/** It was for a returning learner, and not the missed ones at the end of a course. */
export const bringsBack = (lesson: Beside): boolean => !!lesson?.aside?.eventId.startsWith(`${RECALL}back:`);
/** Its steps are named after the rows they ask about: "r_4k2j….8f3a", another one each time it's asked. */
export const rowIdIn = (stepId: string): string | null => stepId.match(/^(r_\w+)\.\w+$/)?.[1] ?? null;

/** back: they've come back on another day. end: the course is over, so the ones they missed, once more. */
export type RecallWhy = "back" | "end";
export interface RecallStream {
  /** An aside on the slide they're on: one step for each question. */
  lesson: import("../types").Lesson;
  why: RecallWhy;
  /** By step: the slide the question is from, when it's another one than the one they're on. */
  about: Record<string, { order: number; title: string }>;
}
/** Body of POST /api/sessions/:id/recall. midnight: when the learner's day began, by their own clock. */
export interface RecallRequest { nodeId: string; why: RecallWhy; midnight?: number }

/* ---------- what they see of it ---------- */

/** One question, as the end of a course and the page "What you know" show it. */
export interface RecallItem {
  id: string;
  courseId: string;
  course: string;
  slide: { order: number; title: string } | null;
  question: string;
  answer: string;
  /** What they picked the last time they got it wrong. */
  picked: string | null;
  /** It asks for a tap on something, so it can only come back on its own slide. */
  onSlide: boolean;
  standing: import("./schedule").Standing;
  lastAt: number;
  /** null: it doesn't come back. WISHED (./schedule.ts): with their next visit. */
  dueAt: number | null;
}
/** What GET /api/sessions/:id/recall says about the course: counts are for the page to word, never a score. */
export interface CourseStanding { items: RecallItem[]; /** Missed ones that can be asked once more right here. */ again: number }

/* ---------- the step that takes up the last answer ---------- */

/** A step put in front of a lesson that was written already (lib/recall/opening.ts): "o7". Once the lesson has begun without it, it isn't shown. */
export const isOpening = (stepId: string): boolean => /^o\d+$/.test(stepId);
