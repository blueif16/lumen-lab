// Courses for the live checks in this folder: the sample deck and the made-up ones from the tests. Needs LEARNEASE_DATA_DIR.
import fs from "node:fs";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { MAX_TARGETS, type AskEvent, type AskStreamEvent, type LessonStep, type Shape, type Target, type TreeNode } from "../lib/types";
import { biology, history, statistics } from "../tests/orchestrator/courses";

if (!process.env.LEARNEASE_DATA_DIR) throw new Error("Set LEARNEASE_DATA_DIR to a folder of its own first");
const { db, slides } = await import("../lib/db");
const { addUploads, ingestionDone } = await import("../lib/ingest/pipeline");
const { createCourse, listCourses } = await import("../lib/ingest/courses");
const { SLIDE_TEMPLATES_MD } = await import("../lib/slide-kit/templates");
const { startAsk } = await import("../lib/orchestrator");
const { seedCourse } = await import("../tests/orchestrator/seed");

const made = { biology, history, statistics };
export const COURSES = ["vla", ...Object.keys(made)] as const;
export type CourseName = "vla" | keyof typeof made;

/** The course's id. The sample deck is read in the first time, which takes about 20 seconds. */
export async function liveCourse(name: CourseName): Promise<string> {
  const title = name === "vla" ? "VLAs in one sitting" : made[name].title;
  const have = (await listCourses()).find((c) => c.title === title && c.ready);
  if (have) return have.id;
  if (name !== "vla") {
    await seedCourse(name, made[name], SLIDE_TEMPLATES_MD);
    return name;
  }
  const { id } = await createCourse(title);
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

export const targetsOnSlide = async (courseId: string, order: number): Promise<Target[]> =>
  targetsOf((await db.select().from(slides).where(eq(slides.courseId, courseId)).orderBy(asc(slides.order))).find((s) => s.order === order)!.shapes);

/** Asks one question and waits for everything that comes of it. */
export async function askLive(sessionId: string, ask: Pick<AskEvent, "nodeId" | "question"> & Partial<AskEvent>) {
  const t0 = performance.now();
  let firstMs: number | null = null;
  const seen: AskStreamEvent[] = [];
  await (await startAsk(sessionId, { selection: { kind: "slide", bbox: null, text: "" }, preset: null, source: "popover", ...ask }, (e) => {
    if (e.type === "lesson.step") firstMs ??= performance.now() - t0;
    seen.push(e);
  })).finished;
  const steps = seen.flatMap((e) => (e.type === "lesson.step" ? [e.step] : []));
  const made = seen.flatMap((e): TreeNode[] => (e.type === "slide.ready" || e.type === "slide.failed" ? [e.node] : []));
  return { firstMs, steps, made, changed: seen.flatMap((e) => (e.type === "lesson.changed" ? [e.lesson] : []))[0] };
}

const thing = (s: LessonStep, n: number | null) => `"${s.anchors.find((a) => a.n === n)?.text.slice(0, 60)}"`;
function does({ act, ...s }: LessonStep): string[] {
  switch (act?.type) {
    case "choose": return act.options.map((o) => `(${o.right ? "x" : " "}) ${o.label}: ${o.reply}`);
    case "offer": return act.options.map((o) => `[${o.label}] ${o.question}${o.format ? ` <${o.format}>` : ""}`);
    case "draw": return act.marks.map((m) => `${m.move} ${thing(s, m.at)}${m.to ? ` to ${thing(s, m.to)}` : ""}${m.text ? ` "${m.text}"` : ""}`);
    case "remember": return [`remembers: ${act.text}`];
    case undefined: return s.check ? [`find ${thing(s, s.check.n)}`, `right: ${s.check.right}`, `wrong: ${s.check.wrong}`] : [];
    default: return [act!.type];
  }
}
/** A step the way a student gets it. */
export const show = (s: LessonStep) =>
  [`${s.id.replace(/^.*\./, "").padEnd(3)} ${s.say}`, `[${s.face}, ${s.pace}${s.move === "none" ? "" : ` ${s.move} ${thing(s, s.at)}${s.to ? ` to ${thing(s, s.to)}` : ""}`}]`, ...does(s)].join("\n      ");

export const average = (values: (number | null | undefined)[]) => {
  const known = values.filter((v) => typeof v === "number");
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};
export const seconds = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(2)} s`);
