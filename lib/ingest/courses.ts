// What the course pages and routes read and write. `who` is the person asking (lib/account): they see their own courses,
// the install's own, and the catalog courses in their collection (docs/design/accounts.md, "Who sees what").
import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { canSee, visibleTo, type OwnerId } from "../account/owner";
import { courses, db, shelf, slides } from "../db";
import { newId } from "../ids";
import type { Course, CourseDetail } from "../types";
import { isIngesting, resumeIngestion } from "./pipeline";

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
const isReady = (course: Course, all: { status: string }[]) =>
  course.latestPackVersion > 0 && !isIngesting(course.id) && all.some((s) => s.status === "ready") && all.every((s) => s.status === "ready" || s.status === "failed");

/** The courses in `who`'s collection, newest first. */
export function listCourses(who: OwnerId = null): CourseListItem[] {
  resumeIngestion();
  const shelved = db.select({ id: shelf.courseId }).from(shelf).where(visibleTo(shelf.userId, who));
  const mine = db.select().from(courses)
    .where(or(and(isNull(courses.catalog), visibleTo(courses.ownerId, who)), and(isNotNull(courses.catalog), inArray(courses.id, shelved))))
    .orderBy(desc(courses.createdAt)).all();
  const rows = db.select({ courseId: slides.courseId, status: slides.status, title: slides.title }).from(slides)
    .where(inArray(slides.courseId, mine.map((c) => c.id))).orderBy(asc(slides.order)).all();
  return mine.map((row) => {
    const own = rows.filter((s) => s.courseId === row.id);
    return { ...asCourse(row), slideCount: own.length, ready: isReady(asCourse(row), own), catalog: row.catalog ?? null, titles: own.map((s) => s.title) };
  });
}

/** A catalog course has no owner: it's one course for everyone. Any other course is its maker's. */
export function createCourse(title: string, catalog: string | null = null, owner: OwnerId = null): Course {
  const row = { id: newId("c"), title, latestPackVersion: 0, createdAt: Date.now(), catalog, ownerId: catalog ? null : owner };
  db.insert(courses).values(row).run();
  return asCourse(row);
}

/** The course, if `who` may open it: their own, the install's own, or a catalog course. */
export const courseOpenTo = (id: string, who: OwnerId) => {
  const row = db.select().from(courses).where(eq(courses.id, id)).get();
  return row && canSee(row.ownerId, who) ? row : null;
};

/** Slides go only into a course of your own (or the install's own): a catalog course is everyone's. */
export const canAddSlides = (row: typeof courses.$inferSelect) => !row.catalog;

export function getCourse(id: string, who: OwnerId = null): CourseDetail | null {
  resumeIngestion();
  const row = courseOpenTo(id, who);
  if (!row) return null;
  const list = db.select({
    id: slides.id, courseId: slides.courseId, order: slides.order, sourceKind: slides.sourceKind, srcPath: slides.srcPath,
    status: slides.status, error: slides.error, title: slides.title, digest: slides.digest,
  }).from(slides).where(eq(slides.courseId, id)).orderBy(asc(slides.order)).all();
  return { course: asCourse(row), slides: list, ready: isReady(asCourse(row), list) };
}
