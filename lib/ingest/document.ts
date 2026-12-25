// What every reader of a learner's own material gives back, whatever kind of file it was: ./pdf.ts, ./docx.ts, ./text.ts
// (Markdown and plain text) and ./webpage.ts. lib/roadmap/document.ts makes the course's material from it.

export interface DocBlock {
  kind: "heading" | "text";
  /** 1 to 3 for a heading; 0 for text. */
  level: number;
  /** A table has a line for each row, its cells apart by " | ". */
  text: string;
  /** The page it starts on, and the one it ends on when that is another. null where a document has no pages. */
  page: number | null;
  pageEnd?: number;
}

/**
 * scan: the page is a picture of a page. drawn: something on it is a drawing, such as a chart. formulas: its text lost how
 * they stand. `bare`: there is no text on the page at all, so until somebody looks nothing of it is known.
 */
export type LookWhy = "scan" | "drawn" | "formulas";
export interface PageToSee {
  page: number;
  why: LookWhy;
  bare?: true;
  /** How much of its formulas is lost, to look at the worst pages first when not all can be. */
  much?: number;
}

export interface DocumentPicture {
  page: number | null;
  /** Pixels, after scaling down to at most 1600 on the longer side. */
  width: number;
  height: number;
  webp: Buffer;
  /** Its caption, such as "Figure 2: …", or "". The caption is not in `blocks` then. */
  caption: string;
  /** The index in `blocks` it comes before: it is drawn above that block. blocks.length: after all of them. */
  before: number;
}

export interface ReadDocument {
  /** From its largest heading or its own properties, or null when neither says. */
  title: string | null;
  /** null: it has no pages, such as a web page or pasted text. */
  pages: number | null;
  /** Pages read: fewer than `pages` when the document is longer than the limit. */
  read: number | null;
  blocks: DocBlock[];
  pictures: DocumentPicture[];
  /** Pictures that were left out because there were more than the limit. */
  morePictures?: number;
  /** Pages whose text doesn't say what is on them, so that somebody has to look at them. */
  look: PageToSee[];
  /** Pages with nothing on them. */
  blank: number[];
  /** The file itself, when it is one whose pages can be looked at as pictures: a PDF. */
  original?: Uint8Array;
}

/** The longer side of a picture that is kept, in pixels. */
export const PICTURE_SIDE = 1600;
