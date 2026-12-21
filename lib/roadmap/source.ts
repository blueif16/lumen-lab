// What a course map made from the student's own material keeps in its one article (lib/roadmap/document.ts), and how the
// pipeline tells such a map from one of a topic. Types and one small function, so the planner and the prompts can use them
// without the database.
import type { Article } from "./records";

/** One of the material's pictures, which a slide may show by its number (lib/roadmap/pictures.ts). */
export interface DocPicture {
  n: number;
  /** Where the course's files are served: /api/assets/<courseId>/<hash>.webp */
  url: string;
  width: number;
  height: number;
  page: number;
  caption: string;
}

export interface DocumentInfo {
  kind: "pdf" | "text";
  /** The PDF's pages; null for text. */
  pages: number | null;
  /** Pages read, when the PDF is longer than we read. */
  read: number | null;
  pictures: DocPicture[];
  /** Characters of the material, and how many of them the prompts get (fewer for a long one: see fitMaterial). */
  chars: number;
  kept: number;
  /** The student gave the course its name. Otherwise the brief's title becomes the course's. */
  named?: boolean;
}

/** The map's one article when it is made from the student's material. `title` is its name, `url` is "". */
export type DocumentArticle = Article & { document: DocumentInfo };

export const documentOf = (articles: Article[] | null | undefined): DocumentArticle | null =>
  (articles?.find((a) => !!(a as Partial<DocumentArticle>).document) as DocumentArticle | undefined) ?? null;

/** Pasted text: below `min` it is a topic, which the search box takes; `max` is what the prompts get in full. */
export const TEXT_LIMITS = { min: 120, max: 60_000 };
