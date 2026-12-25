// A learner's own document in passages: its whole text, cut where its paragraphs end, each piece with its own page and
// section (docs/design/material.md). Types only, so the table (lib/db/schema.ts) and the pages can use them.

/**
 * text: part of what the document says. aside: its reference lists and thanks, kept to be found but not taught from.
 * seen: read off a picture of its page by the model (lib/roadmap/pictures.ts), because the page had no text or its
 * formulas came apart.
 */
export type PassageKind = "text" | "aside" | "seen";

export interface Passage {
  /** Their order in the document. */
  n: number;
  /** The page it starts on and the one it ends on; null for a document without pages. */
  page: number | null;
  pageEnd: number | null;
  /** The headings it stands under, from the top one down, joined by SECTION_SEP. "" before the first heading. */
  section: string;
  /** 1 to 3 when it is the first of its section; null when it goes on from the passage before it. */
  level: number | null;
  /** Its paragraphs, with a blank line between two. "" when a heading has nothing of its own under it. */
  text: string;
  kind: PassageKind;
}

export const SECTION_SEP = " › ";
/** The heading a passage stands under directly. "" before the first. */
export const headingOf = (p: Pick<Passage, "section">) => p.section.split(SECTION_SEP).at(-1)!;
