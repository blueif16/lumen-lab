// A person's courses as the outside pages show them: each with its first slides for a picture, its subject when it came
// from the catalog, and how far they are (docs/design/explore.md, "My courses").
import { and, asc, desc, inArray, isNull } from "drizzle-orm";
import { findEntry, starters, type Subject } from "./catalog";
import { db } from "./db";
import { courses as courseRows, sessions, slides } from "./db/schema";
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

/** One of our own courses, as /courses offers it. */
export interface DemoCourse {
  slug: string;
  title: string;
  /** How many slides it has. */
  slides: number;
  /** Its first slide, for the picture. null until that slide has been read, which is when someone first adds the course. */
  cover: string | null;
  /** How many slides `who` finished, and the lesson to go back to, if they have started it. */
  done: number;
  sessionId: string | null;
}

/** The library's courses that have their slides (lib/catalog.ts), with how far `who` is in each. Only their own lessons count:
 *  these courses are everyone's, so a lesson without an owner would send every new visitor into the same one. */
export async function demoCourses(who: OwnerId = null): Promise<DemoCourse[]> {
  const entries = starters();
  // Each entry is one course shared by everyone (lib/ingest/catalog.ts); the oldest is the one adding it gives.
  const made = await db.select({ id: courseRows.id, slug: courseRows.catalog }).from(courseRows)
    .where(and(inArray(courseRows.catalog, entries.map((e) => e.slug)), isNull(courseRows.ownerId))).orderBy(asc(courseRows.createdAt));
  const idOf = (slug: string) => made.find((c) => c.slug === slug)?.id;
  const ids = entries.map((e) => idOf(e.slug)).filter((id) => id !== undefined);
  const [bySlide, theirs, progress] = ids.length ? await Promise.all([
    db.select({ id: slides.id, courseId: slides.courseId, status: slides.status }).from(slides).where(inArray(slides.courseId, ids)).orderBy(asc(slides.order)),
    db.select({ id: sessions.id, courseId: sessions.courseId }).from(sessions).where(and(inArray(sessions.courseId, ids), ownedBy(sessions.ownerId, who))).orderBy(desc(sessions.createdAt)),
    progressOfAll(ids, who, ownedBy),
  ]) : [[], [], {} as Record<string, CourseProgress>];
  return entries.map((e) => {
    const id = idOf(e.slug), at = id ? progress[id] : undefined, first = bySlide.find((s) => s.courseId === id);
    return {
      slug: e.slug, title: e.title, slides: at?.total || e.topics.length, cover: first?.status === "ready" ? first.id : null,
      // Where they were last; or the lesson they opened and left before he said anything, as on the course page.
      done: at?.done.length ?? 0, sessionId: at?.at?.sessionId ?? theirs.find((s) => s.courseId === id)?.id ?? null,
    };
  });
}
