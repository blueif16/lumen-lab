// A person's courses as the outside pages show them: each with its first slides for a picture, its subject when it came
// from the catalog, and how far they are (docs/design/explore.md, "My courses").
import { asc } from "drizzle-orm";
import { findEntry, type Subject } from "./catalog";
import { db } from "./db";
import { slides } from "./db/schema";
import { listCourses } from "./ingest/courses";
import { progressOfAll, type CourseProgress } from "./progress";
import type { SlideStatus } from "./types";
import type { OwnerId } from "./account/owner";

export interface CollectionSlide { id: string; title: string; status: SlideStatus }

export interface CollectionItem {
  id: string;
  title: string;
  subject: Subject | null;
  /** The catalog course it was added from, if any. */
  catalog: string | null;
  slides: CollectionSlide[];
  ready: boolean;
  progress: CourseProgress;
}

/** The courses `who` may see (lib/account), newest first; the course they studied last comes first of all. */
export async function collection(who: OwnerId = null): Promise<CollectionItem[]> {
  const courses = await listCourses(who);
  const rows = await db.select({ id: slides.id, courseId: slides.courseId, title: slides.title, status: slides.status }).from(slides).orderBy(asc(slides.order));
  const progress = await progressOfAll(courses.map((c) => c.id), who);
  const items = courses.map((c): CollectionItem => ({
    id: c.id, title: c.title, catalog: c.catalog,
    subject: c.catalog ? findEntry(c.catalog)?.subject ?? null : null,
    slides: rows.filter((r) => r.courseId === c.id).map(({ id, title, status }) => ({ id, title, status })),
    ready: c.ready,
    progress: progress[c.id],
  }));
  // listCourses gives them newest first; sort keeps that order among courses not yet studied.
  const last = (i: CollectionItem) => i.progress.lastAt ?? 0;
  return items.sort((a, b) => last(b) - last(a));
}
