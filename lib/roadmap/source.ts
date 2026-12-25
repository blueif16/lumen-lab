// What a course map made from the student's own material keeps in its one article (lib/roadmap/document.ts), and how the
// pipeline tells such a map from one of a topic. Types and one small function, so the planner and the prompts can use them
// without the database.
import type { LookWhy } from "../ingest/document";
import type { Article } from "./records";

/** One of the material's pictures, which a slide may show by its number (lib/roadmap/pictures.ts). */
export interface DocPicture {
  n: number;
  /** Where the course's files are served: /api/assets/<courseId>/<hash>.webp */
  url: string;
  width: number;
  height: number;
  /** null in a document without pages. */
  page: number | null;
  caption: string;
}

/** What a file was before it became text. "text" is what was pasted into the box. */
export type DocumentForm = "pdf" | "docx" | "web" | "markdown" | "text";

/**
 * A page whose text doesn't say what is on it (lib/ingest/document.ts). `seen`: the model has looked at it since, and what
 * it read is among the passages. `tries`: how often it looked and couldn't read it.
 */
export interface PageLeft {
  page: number;
  why: LookWhy;
  bare?: true;
  /** How much of its formulas is lost: the worst pages are looked at first. */
  much?: number;
  seen?: true;
  tries?: number;
}

export interface DocumentInfo {
  /** Whether it has pages. */
  kind: "pdf" | "text";
  /** Missing in maps from before Dec 25: a PDF is a PDF, anything else was pasted. */
  form?: DocumentForm;
  /** Where a web page or a linked file was read. */
  link?: string;
  /** It was a file, also when its `form` is "text". Missing in maps from before Dec 25, where a "text" was always pasted. */
  asFile?: true;
  /** The PDF's pages; null for text. */
  pages: number | null;
  /** Pages read, when the PDF is longer than we read. */
  read: number | null;
  pictures: DocPicture[];
  /** Pictures left out because there were too many. */
  morePictures?: number;
  /** Characters of the material, and how many of them the prompts get (fewer for a long one: see planText). */
  chars: number;
  kept: number;
  /** The student gave the course its name. Otherwise the brief's title becomes the course's. */
  named?: boolean;
  /** Its course, whose passages table has the whole text (lib/passages). Missing in maps from before Dec 25, which have none. */
  courseId?: string;
  /** The original file in our storage, to look at its pages with (lib/ingest/files.ts). */
  file?: string;
  look?: PageLeft[];
  /** The units whose pages were looked at: once each, so that all slides of a unit are written from the same text. */
  lookedFor?: number[];
  blank?: number[];
}

/** The map's one article when it is made from the student's material. `title` is its name, `url` is "". */
export type DocumentArticle = Article & { document: DocumentInfo };

export const documentOf = (articles: Article[] | null | undefined): DocumentArticle | null =>
  (articles?.find((a) => !!(a as Partial<DocumentArticle>).document) as DocumentArticle | undefined) ?? null;

/** How they gave it to us, for the course's page. "file" is a text file or Markdown, "text" what they pasted. */
export type GivenAs = "pdf" | "docx" | "web" | "file" | "link" | "text";
export function givenAs(d: DocumentInfo): GivenAs {
  if (d.link) return "link";
  if (d.kind === "pdf" || d.form === "docx" || d.form === "web") return d.kind === "pdf" ? "pdf" : (d.form as "docx" | "web");
  return d.asFile ? "file" : "text";
}

/** Pasted text: below `min` it is a topic, which the search box takes; `max` is what the prompts get in full. */
export const TEXT_LIMITS = { min: 120, max: 60_000 };
/** The largest file a course is written from. */
export const MATERIAL_BYTES = 50 * 1024 * 1024;
/** The files a course can be written from, for a box's `accept`. Slides (.pptx, .html decks) are imported as they are instead. */
export const MATERIAL_FILES = [".pdf", ".docx", ".md", ".markdown", ".txt", ".html", ".htm"];
export const isMaterialFile = (name: string) => MATERIAL_FILES.some((ending) => name.toLowerCase().endsWith(ending));
