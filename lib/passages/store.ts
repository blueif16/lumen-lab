// A document's passages in the database (lib/db/schema.ts: passages).
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, passages, type Executor } from "../db";
import { SECTION_SEP, type Passage } from "./types";
import { languageOf, paired } from "./words";

const COLUMNS = { n: passages.n, page: passages.page, pageEnd: passages.pageEnd, section: passages.section, level: passages.level, text: passages.text, kind: passages.kind };
const AT_ONCE = 400;

/** Saves passages, those with a number that is there already in place of the old ones. The words of their headings count more. `known`: the language its words are read in, when it is known. */
export async function savePassages(courseId: string, all: Passage[], x: Executor = db, known: string | null = null): Promise<void> {
  if (!all.length) return;
  const before = known ? null : (await x.select({ language: passages.language }).from(passages).where(eq(passages.courseId, courseId)).limit(1))[0];
  const language = known ?? before?.language ?? await languageOf(all.map((p) => p.text).join("\n"), x);
  const words = (p: Passage) => sql`setweight(to_tsvector(${language}::regconfig, ${paired(p.section.split(SECTION_SEP).join(" . "))}), 'A') || to_tsvector(${language}::regconfig, ${paired(p.text)})`;
  for (let i = 0; i < all.length; i += AT_ONCE) {
    await x.insert(passages).values(all.slice(i, i + AT_ONCE).map((p) => ({ ...p, courseId, language, words: words(p) })))
      .onConflictDoUpdate({ target: [passages.courseId, passages.n], set: { page: sql`excluded.page`, pageEnd: sql`excluded.page_end`, section: sql`excluded.section`, level: sql`excluded.level`, language: sql`excluded.language`, text: sql`excluded.text`, kind: sql`excluded.kind`, words: sql`excluded.words` } });
  }
}

/** All passages of a course's document in order. Empty for a course that isn't made from one. */
export const allPassages = (courseId: string, x: Executor = db): Promise<Passage[]> =>
  x.select(COLUMNS).from(passages).where(eq(passages.courseId, courseId)).orderBy(asc(passages.n));

export const dropPassages = (courseId: string, ns: number[], x: Executor = db) =>
  ns.length ? x.delete(passages).where(and(eq(passages.courseId, courseId), inArray(passages.n, ns))) : Promise.resolve();
