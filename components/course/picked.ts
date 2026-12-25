// What becomes of the files somebody drops, pastes or chooses in the import box. Slides (.pptx, .html) are imported as they
// are, as many as there are. A document, which is anything else we read, becomes a course of its own whose slides are written
// from it (POST /api/maps/document). Browser only.
import { isArticle } from "@/lib/ingest/article";
import { decodeHtml } from "@/lib/ingest/encoding";
import { isMaterialFile, MATERIAL_BYTES, MATERIAL_FILES } from "@/lib/roadmap/source";

const SLIDES = /\.(pptx|html?)$/i;
/** For the box's `accept`. */
export const ACCEPT = [...new Set([".pptx", ...MATERIAL_FILES])].join(",");
/** A name of a kind we take. What is in the file is looked at later. */
export const isOurs = (f: { name: string }) => SLIDES.test(f.name) || isMaterialFile(f.name);

export interface Picked {
  /** The one a course is written from. null: `slides` are imported. */
  document: File | null;
  slides: File[];
  /** Names of files we can't read. */
  left: string[];
  /** Names of files we can, which don't go with `document`. */
  aside: string[];
}

export async function pick(list: File[]): Promise<Picked> {
  // A drop gives files in any order. "Lecture 2" belongs before "Lecture 10".
  const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const good = sorted.filter(isOurs);
  const names = (files: File[]) => files.map((f) => f.name);
  const left = names(sorted.filter((f) => !isOurs(f)));
  // An article saved from the web is something to read. As a slide it would be a picture of its menu.
  const toRead = new Set<File>();
  await Promise.all(good.filter((f) => /\.html?$/i.test(f.name) && f.size <= MATERIAL_BYTES).map(async (f) => { if (isArticle(await f.arrayBuffer().then((b) => decodeHtml(new Uint8Array(b)), () => ""))) toRead.add(f); }));
  // Pages chosen together with slides belong to them, also the one that has much text on it.
  const withSlides = good.some((f) => SLIDES.test(f.name) && !toRead.has(f));
  const document = good.find((f) => !SLIDES.test(f.name) || (!withSlides && toRead.has(f))) ?? null;
  return document ? { document, slides: [], left, aside: names(good.filter((f) => f !== document)) } : { document: null, slides: good, left, aside: [] };
}

/** In sessionStorage, for the page of a course that was just made: the names of its files the server couldn't read. */
export const skippedKey = (courseId: string) => `learnease:skipped:${courseId}`;
