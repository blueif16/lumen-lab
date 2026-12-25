// What a course says about itself outside the lesson: the line on its card, and what stands in the way when it failed.

/** Why a course couldn't be planned (./failed.ts), as the course's page and its card show it. */
export interface Failure {
  /** topic: what they gave us can't be taught, so the same again fails again. ours: nothing is wrong with it. */
  fault: "topic" | "ours";
  /** For them to read. */
  error: string;
  /** What they typed, when it can be put differently. */
  topic: string | null;
}

// COPY: the whole object, for lib/copy.ts
export const words = {
  /** The one button on a course that couldn't be planned. */
  again: "Plan it again",
  /** The box above it, when we couldn't tell what to teach from their words. */
  topicLabel: "What would you like to learn?",
  /** To a page that was left open while the course was planned in another tab. */
  isPlanned: "This course has its plan by now. Load the page again to see it.",
  /** What a page says when a press didn't get through at all. */
  notSent: "That didn't reach us. Check your connection and press it again.",
};
