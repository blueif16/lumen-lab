// Courses for the live checks in this folder: the sample deck and the made-up ones from the tests. Needs LEARNEASE_DATA_DIR.
import fs from "node:fs";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { MAX_TARGETS, type Shape, type Target } from "../lib/types";
import { biology, history, statistics } from "../tests/orchestrator/courses";

if (!process.env.LEARNEASE_DATA_DIR) throw new Error("Set LEARNEASE_DATA_DIR to a folder of its own first");
const { db, slides } = await import("../lib/db");
const { addUploads, ingestionDone } = await import("../lib/ingest/pipeline");
const { createCourse, listCourses } = await import("../lib/ingest/courses");
const { SLIDE_TEMPLATES_MD } = await import("../lib/slide-kit/templates");
const { seedCourse } = await import("../tests/orchestrator/seed");

const made = { biology, history, statistics };
export const COURSES = ["vla", ...Object.keys(made)] as const;
export type CourseName = "vla" | keyof typeof made;

/** The course's id. The sample deck is read in the first time, which takes about 20 seconds. */
export async function liveCourse(name: CourseName): Promise<string> {
  const title = name === "vla" ? "VLAs in one sitting" : made[name].title;
  const have = listCourses().find((c) => c.title === title && c.ready);
  if (have) return have.id;
  if (name !== "vla") {
    seedCourse(name, made[name], SLIDE_TEMPLATES_MD);
    return name;
  }
  const { id } = createCourse(title);
  await addUploads(id, [{ name: "vla-deck.html", data: fs.readFileSync(path.resolve(import.meta.dirname, "../samples/vla-deck.html")) }]);
  await ingestionDone(id);
  return id;
}

/** Stands in for the frame's numbered list: one thing for each line of text, and one for each figure. */
export function targetsOf(shapes: Shape[]): Target[] {
  const kind = { title: "title", image: "figure", chart: "figure", text: "text", table: "text", other: "box" } as const;
  return shapes.flatMap((s) => (kind[s.kind] === "figure" ? [s.text] : s.text.split("\n")).filter((t) => t.trim() || kind[s.kind] === "figure").map((text) => ({ kind: kind[s.kind], text: text.trim().slice(0, 160) })))
    .slice(0, MAX_TARGETS).map((t, i) => ({ n: i + 1, ...t }));
}

export const targetsOnSlide = (courseId: string, order: number): Target[] =>
  targetsOf(db.select().from(slides).where(eq(slides.courseId, courseId)).orderBy(asc(slides.order)).all().find((s) => s.order === order)!.shapes);

export const average = (values: (number | null | undefined)[]) => {
  const known = values.filter((v) => typeof v === "number");
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};
export const seconds = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(2)} s`);
