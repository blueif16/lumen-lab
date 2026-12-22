// A person's courses as the outside pages show them: each with its first slides for a picture, its subject when it came
// from the catalog, and how far they are (docs/design/explore.md, "My courses").
import { and, asc, desc, inArray, isNull } from "drizzle-orm";
import { findEntry, starters, type Subject } from "./catalog";
import { db } from "./db";
import { courses as courseRows, slides } from "./db/schema";
import { listCourses } from "./ingest/courses";
import { progressOfAll, type CourseProgress } from "./progress";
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

/** A course as /courses shows it. */
export interface CourseOnShow {
  id: string;
  title: string;
  /** How many slides it has. */
  slides: number;
  /** A slide for the picture. null until one has been read. */
  cover: string | null;
  /** How many slides `who` finished. */
  done: number;
}
/** One of our own courses. `id` is null until someone first opens it, which is when its slides are read. */
export type DemoCourse = Omit<CourseOnShow, "id"> & { slug: string; id: string | null };

/** The library's courses that have their slides (lib/catalog.ts), with how far `who` is in each. */
export async function demoCourses(who: OwnerId = null): Promise<DemoCourse[]> {
  const entries = starters();
  // Each entry is one course shared by everyone (lib/ingest/catalog.ts); the oldest is the one adding it gives.
  const made = await db.select({ id: courseRows.id, slug: courseRows.catalog }).from(courseRows)
    .where(and(inArray(courseRows.catalog, entries.map((e) => e.slug)), isNull(courseRows.ownerId))).orderBy(asc(courseRows.createdAt));
  const idOf = (slug: string) => made.find((c) => c.slug === slug)?.id ?? null;
  const [bySlide, progress] = await slidesAndProgress(entries.map((e) => idOf(e.slug)).filter((id) => id !== null), who);
  return entries.map((e) => {
    const id = idOf(e.slug), at = id ? progress[id] : undefined, first = bySlide.find((s) => s.courseId === id);
    return { slug: e.slug, id, title: e.title, slides: at?.total || e.topics.length, cover: first?.status === "ready" ? first.id : null, done: at?.done.length ?? 0 };
  });
}

/** The courses `who` made from their own slides, newest first. Without the install's own, which every visitor would share. */
export async function ownCourses(who: OwnerId = null): Promise<CourseOnShow[]> {
  const made = await db.select({ id: courseRows.id, title: courseRows.title }).from(courseRows)
    .where(and(isNull(courseRows.catalog), ownedBy(courseRows.ownerId, who))).orderBy(desc(courseRows.createdAt));
  const [bySlide, progress] = await slidesAndProgress(made.map((c) => c.id), who);
  return made.map((c) => ({
    ...c, slides: progress[c.id]?.total ?? 0, done: progress[c.id]?.done.length ?? 0,
    cover: bySlide.find((s) => s.courseId === c.id && s.status === "ready")?.id ?? null,
  }));
}

/** The slides of these courses, in order, and how far `who`'s own lessons have come in each. */
const slidesAndProgress = async (ids: string[], who: OwnerId) => ids.length ? Promise.all([
  db.select({ id: slides.id, courseId: slides.courseId, status: slides.status }).from(slides).where(inArray(slides.courseId, ids)).orderBy(asc(slides.order)),
  progressOfAll(ids, who, ownedBy),
]) : [[], {} as Record<string, CourseProgress>] as const;
