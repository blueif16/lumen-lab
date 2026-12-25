// A person's courses as the outside pages show them: each with its first slides for a picture, its subject when it came
// from the catalog, and how far they are (docs/design/explore.md, "My courses").
import { and, asc, desc, inArray, isNull } from "drizzle-orm";
import { findEntry, starters, type Subject } from "./catalog";
import { db } from "./db";
import { courses as courseRows, slides } from "./db/schema";
import { listCourses } from "./ingest/courses";
import { progressIn, type CourseProgress } from "./progress";
import type { SlideStatus } from "./types";
import { ownedBy, type OwnerId } from "./account/owner";

export interface CollectionSlide { id: string; title: string; status: SlideStatus }

export interface CollectionItem {
  id: string;
  title: string;
  subject: Subject | null;
  /** The catalog course it was added from, if any. */
  catalog: string | null;
  slides: CollectionSlide[];
  progress: CourseProgress;
}

/** The courses `who` may see (lib/account), newest first; the course they studied last comes first of all. */
export async function collection(who: OwnerId = null): Promise<CollectionItem[]> {
  const courses = await listCourses(who);
  const [rows, progress] = await Promise.all([
    db.select({ id: slides.id, courseId: slides.courseId, title: slides.title, status: slides.status }).from(slides).where(inArray(slides.courseId, courses.map((c) => c.id))).orderBy(asc(slides.order)),
    progressIn(courses, who),
  ]);
  const items = courses.map((c): CollectionItem => ({
    id: c.id, title: c.title, catalog: c.catalog,
    subject: c.catalog ? findEntry(c.catalog)?.subject ?? null : null,
    slides: rows.filter((r) => r.courseId === c.id).map(({ id, title, status }) => ({ id, title, status })),
    progress: progress[c.id],
  }));
  // listCourses gives them newest first; sort keeps that order among courses not yet studied.
  const last = (i: CollectionItem) => i.progress.lastAt ?? 0;
  return items.sort((a, b) => last(b) - last(a));
}

/** A course on /courses. What its card says is in components/course/news.ts. */
export interface OnShow { id: string; title: string; catalog: string | null }
/** One of our own courses. `id` is null until someone first opens it, which is when its slides are read. `slides`: how many it will have. */
export type DemoCourse = Omit<OnShow, "id" | "catalog"> & { id: string | null; catalog: string; slides: number };

/** The library's courses that have their slides (lib/catalog.ts). */
export async function demoCourses(): Promise<DemoCourse[]> {
  const entries = starters();
  // Each entry is one course shared by everyone (lib/ingest/catalog.ts); the oldest is the one adding it gives.
  const made = await db.select({ id: courseRows.id, slug: courseRows.catalog }).from(courseRows)
    .where(and(inArray(courseRows.catalog, entries.map((e) => e.slug)), isNull(courseRows.ownerId))).orderBy(asc(courseRows.createdAt));
  return entries.map((e) => ({ id: made.find((c) => c.slug === e.slug)?.id ?? null, title: e.title, catalog: e.slug, slides: e.topics.length }));
}

/** The courses `who` made from their own slides, newest first. Without the install's own, which every visitor would share. */
export const ownCourses = (who: OwnerId = null): Promise<OnShow[]> =>
  db.select({ id: courseRows.id, title: courseRows.title, catalog: courseRows.catalog }).from(courseRows)
    .where(and(isNull(courseRows.catalog), ownedBy(courseRows.ownerId, who))).orderBy(desc(courseRows.createdAt));
