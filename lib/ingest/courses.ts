// What the course pages and routes read and write.
import { asc, desc, eq } from "drizzle-orm";
import { courses, db, slides } from "../db";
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

export function listCourses(): CourseListItem[] {
  resumeIngestion();
  const rows = db.select({ courseId: slides.courseId, status: slides.status, title: slides.title }).from(slides).orderBy(asc(slides.order)).all();
  return db.select().from(courses).orderBy(desc(courses.createdAt)).all().map((row) => {
    const own = rows.filter((s) => s.courseId === row.id);
    return { ...asCourse(row), slideCount: own.length, ready: isReady(asCourse(row), own), catalog: row.catalog ?? null, titles: own.map((s) => s.title) };
  });
}

export function createCourse(title: string, catalog: string | null = null, owner: string | null = null): Course {
  const row = { id: newId("c"), title, latestPackVersion: 0, createdAt: Date.now(), catalog, owner };
  db.insert(courses).values(row).run();
  return asCourse(row);
}

export function getCourse(id: string): CourseDetail | null {
  resumeIngestion();
  const row = db.select().from(courses).where(eq(courses.id, id)).get();
  if (!row) return null;
  const list = db.select({
    id: slides.id, courseId: slides.courseId, order: slides.order, sourceKind: slides.sourceKind, srcPath: slides.srcPath,
    status: slides.status, error: slides.error, title: slides.title, digest: slides.digest,
  }).from(slides).where(eq(slides.courseId, id)).orderBy(asc(slides.order)).all();
  return { course: asCourse(row), slides: list, ready: isReady(asCourse(row), list) };
}
