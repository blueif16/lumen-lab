// What the course pages and routes read and write. `who` is the person asking (lib/account): they see their own courses,
// the install's own, and the catalog courses in their collection (docs/design/accounts.md, "Who sees what").
import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { canSee, visibleTo, type OwnerId } from "../account/owner";
import { courses, db, first, shelf, slides, type Executor } from "../db";
import { newId } from "../ids";
import type { Course, CourseDetail } from "../types";
import { ingestingOf, isIngesting, resumeIngestion } from "./pipeline";

export interface CourseListItem extends Course {
  slideCount: number;
  /** See CourseDetail.ready. */
  ready: boolean;
  /** The catalog entry it came from, if any. */
  catalog: string | null;
  /** Slide titles, for drawing the cover. */
  titles: string[];
}

const asCourse = ({ id, title, latestPackVersion }: typeof courses.$inferSelect): Course => ({ id, title, latestPackVersion });
/** `ingesting`: a run is reading its slides or writing its pack now (lib/ingest/pipeline.ts). */
const isReady = (course: Course, all: { status: string }[], ingesting: boolean) =>
  course.latestPackVersion > 0 && !ingesting && all.some((s) => s.status === "ready") && all.every((s) => s.status === "ready" || s.status === "failed");

/** The courses in `who`'s collection, newest first. */
export async function listCourses(who: OwnerId = null): Promise<CourseListItem[]> {
  await resumeIngestion();
  const shelved = db.select({ id: shelf.courseId }).from(shelf).where(visibleTo(shelf.userId, who));
  const mine = await db.select().from(courses)
    .where(or(and(isNull(courses.catalog), visibleTo(courses.ownerId, who)), and(isNotNull(courses.catalog), inArray(courses.id, shelved))))
    .orderBy(desc(courses.createdAt));
  const rows = await db.select({ courseId: slides.courseId, status: slides.status, title: slides.title }).from(slides)
    .where(inArray(slides.courseId, mine.map((c) => c.id))).orderBy(asc(slides.order));
  const ingesting = await ingestingOf(mine.map((c) => c.id));
  return mine.map((row) => {
    const own = rows.filter((s) => s.courseId === row.id);
    return { ...asCourse(row), slideCount: own.length, ready: isReady(asCourse(row), own, ingesting.has(row.id)), catalog: row.catalog ?? null, titles: own.map((s) => s.title) };
  });
}

// A new course is made for work that starts right after (an upload, a map), so it is busy from the start (lib/ingest/busy.ts).
const newCourse = (title: string, catalog: string | null, owner: OwnerId) =>
  ({ id: newId("c"), title, latestPackVersion: 0, createdAt: Date.now(), catalog, ownerId: catalog ? null : owner, busyAt: Date.now() });

/** A catalog course has no owner: it's one course for everyone. Any other course is its maker's. `ex`: a transaction it is part of. */
export async function createCourse(title: string, catalog: string | null = null, owner: OwnerId = null, ex: Executor = db): Promise<Course> {
  const row = newCourse(title, catalog, owner);
  await ex.insert(courses).values(row);
  return asCourse(row);
}

/** The course, if `who` may open it: their own, the install's own, or a catalog course. */
export const courseOpenTo = async (id: string, who: OwnerId) => {
  const row = await first(db.select().from(courses).where(eq(courses.id, id)).limit(1));
  return row && canSee(row.ownerId, who) ? row : null;
};

/** Slides go only into a course of your own (or the install's own): a catalog course is everyone's. */
export const canAddSlides = (row: typeof courses.$inferSelect) => !row.catalog;

/** A course this person made. One of the library is everyone's, and one from before accounts is nobody's. */
export const isTheirs = (row: typeof courses.$inferSelect, who: OwnerId) => who !== null && !row.catalog && row.ownerId === who;

/** Another name for a course they made. "shared": it's one of the library. null: it isn't theirs. */
export async function renameCourse(id: string, who: OwnerId, title: string): Promise<Course | "shared" | null> {
  const row = await courseOpenTo(id, who);
  if (!row) return null;
  if (!isTheirs(row, who)) return row.catalog ? "shared" : null;
  await db.update(courses).set({ title }).where(eq(courses.id, id));
  return asCourse({ ...row, title });
}

export async function getCourse(id: string, who: OwnerId = null): Promise<CourseDetail | null> {
  await resumeIngestion();
  const row = await courseOpenTo(id, who);
  if (!row) return null;
  const list = await db.select({
    id: slides.id, courseId: slides.courseId, order: slides.order, sourceKind: slides.sourceKind, srcPath: slides.srcPath,
    status: slides.status, error: slides.error, title: slides.title, digest: slides.digest,
  }).from(slides).where(eq(slides.courseId, id)).orderBy(asc(slides.order));
  return { course: asCourse(row), slides: list, ready: isReady(asCourse(row), list, await isIngesting(id)) };
}
