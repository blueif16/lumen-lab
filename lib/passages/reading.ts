// What was read of a student's document and what wasn't, page by page, and in words they can read. It says what we know and
// no more: a page nobody has looked at yet is said to be one (docs/design/material.md).
import type { DocumentInfo } from "../roadmap/source";
import { ranges } from "./text";

/**
 * read: pages that were pictures, and what is on them was read. unread: pages that are pictures nobody could read. later:
 * pages that are pictures nobody has looked at yet, because there are so many; a unit has the ones it needs looked at. formulas, drawings: pages whose words are known, and not how their formulas stand or what their drawings show. blank: pages
 * with nothing on them. beyond: the pages after the last one we read. pictures: how many pictures were left out.
 */
export type ReadingKind = "read" | "unread" | "later" | "formulas" | "drawings" | "blank" | "beyond" | "pictures" | "long";
export interface Reading {
  /** null: it has no pages. */
  pages: number | null;
  /** One line for the whole of it. */
  words: string;
  /** What is worth knowing beside that, the most important first. */
  notes: { kind: ReadingKind; pages: number[]; words: string }[];
}

/** Places named one by one. A long book can have a hundred pages with formulas, and nobody reads a line of a hundred numbers. */
const NAMED = 10;
/** "3, 4–6 and 9", or "3, 4–6, … and 87 more". */
function listed(pages: number[]): string {
  const all = ranges(pages).split(", ");
  if (all.length === 1) return all[0];
  if (all.length <= NAMED) return `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
  const shown = all.slice(0, NAMED);
  const more = new Set(pages).size - shown.reduce((n, r) => { const [a, b = a] = r.split("–").map(Number); return n + b - a + 1; }, 0);
  return `${shown.join(", ")} and ${count(more)} more`;
}
const named = (pages: number[]) => `${pages.length === 1 ? "page" : "pages"} ${listed(pages)}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const count = (n: number) => n.toLocaleString("en");

// COPY: under the course's name, for the person whose document it is.
export function readingOf(d: DocumentInfo): Reading {
  const look = d.look ?? [];
  const pick = (test: (l: (typeof look)[number]) => boolean) => look.filter(test).map((l) => l.page);
  const [read, unread, later] = [pick((l) => !!l.bare && !!l.seen), pick((l) => !!l.bare && !l.seen && !!l.tries), pick((l) => !!l.bare && !l.seen && !l.tries)];
  const [formulas, drawings] = [pick((l) => !l.bare && !l.seen && l.why === "formulas"), pick((l) => !l.bare && !l.seen && l.why === "drawn")];
  const blank = d.blank ?? [];
  const beyond = d.pages !== null && d.read !== null && d.read < d.pages ? d.pages - d.read : 0;
  const notes: Reading["notes"] = [];
  const add = (kind: ReadingKind, pages: number[], words: string) => { if (pages.length || !["read", "unread", "later", "formulas", "drawings", "blank"].includes(kind)) notes.push({ kind, pages, words }); };
  add("unread", unread, `${capital(named(unread))} ${unread.length === 1 ? "is a picture" : "are pictures"}, and we couldn't read what is on ${unread.length === 1 ? "it" : "them"}.`);
  add("later", later, `${capital(named(later))} ${later.length === 1 ? "is a picture" : "are pictures"}, and we haven't read ${later.length === 1 ? "it" : "them"} yet. When we make a unit, we read the ones it needs.`);
  if (beyond) add("beyond", [], `Your document has ${count(d.pages!)} pages. We read the first ${count(d.read!)}.`);
  add("read", read, `${capital(named(read))} ${read.length === 1 ? "is a picture" : "are pictures"}. We read what is on ${read.length === 1 ? "it" : "them"}.`);
  add("formulas", formulas, `Some formulas on ${named(formulas)} may have come out wrong. Check them in your document.`);
  add("drawings", drawings, `On ${named(drawings)} there ${drawings.length === 1 ? "is a drawing" : "are drawings"}. The instructor knows the words in ${drawings.length === 1 ? "it" : "them"}, but he can't see ${drawings.length === 1 ? "it" : "them"}.`);
  add("blank", blank, `${capital(named(blank))} ${blank.length === 1 ? "is" : "are"} empty.`);
  if (d.morePictures) add("pictures", [], `${d.morePictures === 1 ? "One picture was" : `${count(d.morePictures)} pictures were`} left out.`);
  if (d.courseId && d.chars > d.kept) add("long", [], "Your document is long, so the units were planned from its headings and the start of each part. Each unit is then written from the full text of its own pages.");
  const got = (d.read ?? 0) - unread.length - later.length;
  const words = d.pages === null ? "We read all of it." : got >= d.pages ? (d.pages === 1 ? "We read its one page." : `We read all ${count(d.pages)} pages.`) : `We read ${count(got)} of its ${count(d.pages)} pages.`;
  return { pages: d.pages, words, notes };
}
