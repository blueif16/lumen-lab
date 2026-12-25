// What a course says about itself outside the lesson: the line on its card, and what stands in the way when it failed.
import type { CourseMap } from "@/lib/roadmap/types";

/** Every text on where to find help names this place (lib/roadmap/help.ts). On the page it can be pressed. */
export const HELP_AT = "findahelpline.com";

/** Why a course couldn't be planned (./failed.ts), as the course's page and its card show it. */
export interface Failure {
  /**
   * topic: what they gave us can't be taught, so the same again fails again. ours: nothing is wrong with it. danger: what they
   * typed says that somebody may be in danger. `error` is then where they find help, and there is nothing to plan again.
   */
  fault: "topic" | "ours" | "danger";
  /** For them to read. */
  error: string;
  /** What they typed, when it can be put differently. */
  topic: string | null;
}

/** What a course was planned as. `map` null: imported slides. `why`: only when it couldn't be planned. */
export interface Plan { map: CourseMap | null; why: Failure | null }

// COPY: the whole object, for lib/copy.ts
export const words = {
  /** The one button on a course that couldn't be planned. */
  again: "Plan it again",
  /** The box above it, when we couldn't tell what to teach from their words. */
  topicLabel: "What would you like to learn?",
  unmade: (n: number) => `Unit ${n} couldn't be made`,
  /** Pressed, and the server gave no reason for its no. */
  unmadeStill: "That didn't work. Try again in a moment.",
  notPlanned: "It couldn't be planned again. Try again in a moment.",
  /** To a page that was left open while the course was planned in another tab. */
  isPlanned: "This course has its plan by now. Load the page again to see it.",
  /** The one line on a course's card: what is new in it, or what waits for them. ./news.ts picks. */
  card: {
    planning: "We're planning it now",
    failed: "We couldn't plan it. Open it to try again",
    failedTopic: "We couldn't tell what to teach here. Open it to say it another way",
    failedOwn: "We couldn't find anything to teach in this",
    danger: "Open it to read where you can get help",
    making: (n: number) => `We're making unit ${n} now`,
    unitFailed: (n: number) => `${words.unmade(n)}. Open the course to try again`,
    unitReady: (n: number) => `Unit ${n} is ready for you`,
    canMake: (n: number) => `You can make unit ${n} now`,
    opens: (n: number, wait: string) => `Unit ${n} opens ${wait}`,
    inUnit: (n: number, done: number, total: number) => `Unit ${n}: ${done} of ${total} slides finished`,
    allUnits: (n: number) => (n === 1 ? "You've finished it" : n === 2 ? "You've finished both units" : `You've finished all ${n} units`),
    reading: (done: number, total: number) => (total === 1 ? "We're reading the slide" : `We're reading the slides, ${done} of ${total} so far`),
    noneRead: "None of the slides could be read",
    empty: "No slides in it yet",
    allSlides: "You've finished every slide",
    /** Added to the line when questions from an earlier lesson are due. */
    due: (n: number) => (n === 1 ? "a question from last time is waiting" : `${n} questions from last time are waiting`),
    also: (line: string, more: string) => `${line}, and ${more}`,
  },
  /** On a course's page while the server can't be reached. */
  unreached: "We can't reach this course right now. We'll keep trying, so you can leave the page open.",
  /** What a page says when a press didn't get through at all. */
  notSent: "That didn't reach us. Maybe your internet is gone, so check it and try again.",
  /** The small menu beside the name of a course they made. */
  own: {
    more: "Rename or delete this course",
    rename: "Rename",
    delete: "Delete",
    ask: "Delete this course?",
    takes: "Its slides and the files you gave us go with it, and so do your answers, your boards and the places where you stopped. Nobody can bring them back.",
    renameFailed: "The new name wasn't saved. Try again.",
    deleteFailed: "The course wasn't deleted. Try again in a moment.",
  },
};

/** The line on a card of a course that couldn't be planned. `why` null: not known. */
export function failedLine(why: Failure | null): string {
  const { card } = words;
  if (why?.fault === "danger") return card.danger;
  return why?.fault !== "topic" ? card.failed : why.topic === null ? card.failedOwn : card.failedTopic;
}
