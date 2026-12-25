// The words on the library's pages. They move to lib/copy.ts (lead) when the board is merged.
import type { ThingKind } from "@/lib/widgets/saved";

// COPY: the list of what they saved, and the page that opens one alone.
export const WORDS = {
  title: "What you saved",
  lede: "Everything you kept from your boards, newest first. Open one to see it on its own.",
  empty: "Nothing saved yet. On a board, point at anything and press Save to my library.",
  back: "Back to what you saved",
  /** Under the first events of a timeline. */
  moreEvents: (n: number) => `and ${n} more`,
  kind: {
    heading: "Heading", text: "Text", formula: "Formula", note: "Note", sketch: "Drawing", lab: "Lab", quiz: "Quiz", flashcards: "Cards", image: "Picture",
    steps: "Steps", graph: "Graph", timeline: "Timeline", concepts: "Concept map",
  } satisfies Record<ThingKind, string>,
} as const;
