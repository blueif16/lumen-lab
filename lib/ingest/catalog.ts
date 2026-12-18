// Adding a course from the catalog (lib/catalog.ts): its files under samples/ go through the same reading as an upload.
import fs from "node:fs/promises";
import path from "node:path";
import { CATALOG, findEntry, hasSlides } from "../catalog";
import { courses, db } from "../db";
import { createCourse } from "./courses";
import { addUploads } from "./pipeline";

const SAMPLES = path.resolve(/* turbopackIgnore: true */ process.cwd(), "samples");

/** The course each catalog entry became, by slug. An entry is added once; adding it again opens the same course. */
export function addedFromCatalog(): Record<string, string> {
  const rows = db.select({ id: courses.id, catalog: courses.catalog }).from(courses).all();
  return Object.fromEntries(rows.filter((r) => r.catalog).map((r) => [r.catalog!, r.id]));
}

export type AddResult = { id: string; added: boolean } | { error: "unknown" | "noSlides" };

export async function addFromCatalog(slug: string): Promise<AddResult> {
  const entry = findEntry(slug);
  if (!entry) return { error: "unknown" };
  if (!hasSlides(entry)) return { error: "noSlides" };
  const before = addedFromCatalog()[slug];
  if (before) return { id: before, added: false };
  // Read first, so a missing file leaves no empty course behind.
  const files = await Promise.all(entry.files!.map(async (name) => ({ name, data: await fs.readFile(path.join(SAMPLES, path.basename(name))) })));
  const course = createCourse(entry.title, slug);
  await addUploads(course.id, files);
  return { id: course.id, added: true };
}

/** For the tests: every entry with files names files that exist. */
export const catalogFiles = () => CATALOG.flatMap((e) => (e.files ?? []).map((f) => path.join(SAMPLES, path.basename(f))));
