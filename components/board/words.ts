// The words the student reads on a board. They move to lib/copy.ts (lead) when the board is merged.
import type { WidgetKind } from "@/lib/board/types";

// COPY: the board's buttons and its quiet states.
export const words = {
  back: "Back to the slide",
  layouts: "How the board is shown",
  paper: "The board's paper",
  papers: { dots: "Dots", grid: "Grid", lines: "Lines", plain: "Plain" },
  full: "Full board",
  half: "Side by side",
  newest: "New on the board",
  grip: "Drag to move. With the keyboard: select it, then use the arrow keys.",
  corner: "Drag to resize. With the keyboard: select it, then hold Shift and use the arrow keys.",
  tools: "What you can do with it",
  smaller: "Smaller text",
  bigger: "Bigger text",
  save: "Save to my library",
  alone: "Open alone",
  close: "Close",
  /** After something was saved to their library, or wasn't. */
  saved: "Saved to your library.",
  notSaved: "That didn't save. Try it again.",
  openSaved: "Open it",
  kind: { lab: "Lab", quiz: "Quiz", flashcards: "Cards", image: "Picture", steps: "Steps", graph: "Graph", timeline: "Timeline", concepts: "Concept map" } satisfies Record<WidgetKind, string>,
  building: { lab: "Building the lab", quiz: "Writing the questions", flashcards: "Writing the cards", image: "Making the picture", steps: "Writing the steps", graph: "Drawing the graph", timeline: "Laying out the timeline", concepts: "Drawing the map" } satisfies Record<WidgetKind, string>,
  /** It isn't ready after the time one usually takes. It still can be. */
  late: "This is taking longer than usual.",
  failed: "This one didn't come out right.",
  slide: "The slide",
  /** The student's own pen on the board. */
  pen: "Draw",
  penHint: "Draw on the board. He sees what you circle, underline or point at.",
  /** Their pen has drawn as much as one board takes. */
  penFull: "This board is full of your lines. Rub some out to draw more.",
  rubOut: "Rub out",
  undo: "Undo",
  penDone: "Stop drawing",
  /** A drawing of his, and one of the student's: what a screen reader calls it, and its name where it has no words on it. */
  drawing: "Drawing",
  yourDrawing: "Your drawing",
  /** What a screen reader calls each thing on the board. */
  item: "board item",
} as const;
