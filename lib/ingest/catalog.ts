// Adding a course from the catalog (lib/catalog.ts): its files under samples/ go through the same reading as an upload.
// Each entry becomes one course, shared by everyone; adding it puts it on the person's shelf, and their study sessions in
// it are their own (docs/design/accounts.md, "Catalog courses").
import fs from "node:fs/promises";
import path from "node:path";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { visibleTo, type OwnerId } from "../account/owner";
import { shelve } from "../account/shelf";
import { CATALOG, findEntry, hasSlides } from "../catalog";
import { courses, db, first, shelf, type Executor } from "../db";
import { locked } from "../db/shared";
import { startNotes } from "../teaching/notes";
import { createCourse } from "./courses";
import { getPack } from "./pack";
import { addUploads } from "./pipeline";

const SAMPLES = path.resolve(/* turbopackIgnore: true */ process.cwd(), "samples");

/** The catalog courses in `who`'s collection, by slug. */
export async function addedFromCatalog(who: OwnerId = null): Promise<Record<string, string>> {
  const rows = await db.select({ id: courses.id, catalog: courses.catalog }).from(shelf).innerJoin(courses, eq(courses.id, shelf.courseId))
    .where(and(visibleTo(shelf.userId, who), isNotNull(courses.catalog))).orderBy(asc(shelf.addedAt));
  return Object.fromEntries(rows.map((r) => [r.catalog!, r.id]));
}

/** The one course this entry became, if it has been added by anyone. */
const sharedCourse = async (slug: string, ex: Executor = db) =>
  (await first(ex.select({ id: courses.id }).from(courses).where(and(eq(courses.catalog, slug), isNull(courses.ownerId))).orderBy(asc(courses.createdAt)).limit(1)))?.id;

export type AddResult = { id: string; added: boolean } | { error: "unknown" | "noSlides" };

// While an entry's files are being read, everyone on this server who adds it waits for the same course. Across servers, the
// course is made by one of them (make): the others find it.
const making = ((globalThis as unknown as { __learneaseCatalog?: Map<string, Promise<string>> }).__learneaseCatalog ??= new Map<string, Promise<string>>());

async function make(slug: string, title: string, files: string[]): Promise<string> {
  // Read first, so a missing file leaves no empty course behind.
  const read = await Promise.all(files.map(async (name) => ({ name, data: await fs.readFile(path.join(SAMPLES, path.basename(name))) })));
  const made = await locked(`catalog:${slug}`, async (tx) => {
    const there = await sharedCourse(slug, tx);
    return there ? null : (await createCourse(title, slug, null, tx)).id;
  });
  if (!made) return (await sharedCourse(slug))!;
  await addUploads(made, read);
  return made;
}

/** `added`: it wasn't in `who`'s collection before. The course itself is made only the first time anyone adds the entry. */
export async function addFromCatalog(slug: string, who: OwnerId = null): Promise<AddResult> {
  const entry = findEntry(slug);
  if (!entry) return { error: "unknown" };
  if (!hasSlides(entry)) return { error: "noSlides" };
  let id = await sharedCourse(slug);
  const isNew = !id;
  if (!id) {
    const pending = making.get(slug) ?? make(slug, entry.title, entry.files!).finally(() => making.delete(slug));
    making.set(slug, pending);
    id = await pending;
  }
  const added = await shelve(id, who);
  // Reading it in writes its notes and lessons. One that was read before we did that, or where it stopped, gets the rest now.
  if (added && !isNew && await getPack(id)) await startNotes(id);
  return { id, added };
}

/** For the tests: every entry with files names files that exist. */
export const catalogFiles = () => CATALOG.flatMap((e) => (e.files ?? []).map((f) => path.join(SAMPLES, path.basename(f))));
