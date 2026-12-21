// Live check of the lessons, run by hand. Writes the lesson of every slide, prints it the way a student reads it, and says how
// long the first step took:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/lessons.ts [vla|biology|history|statistics …]
import { and, eq, gte } from "drizzle-orm";
import type { Lesson } from "../lib/types";
import { average, COURSES, liveCourse, seconds, show, targetsOnSlide, type CourseName } from "./live-courses";

const { teach } = await import("../lib/agents/teacher");
const { calls, db } = await import("../lib/db");
const { createSession, warmedUp } = await import("../lib/sessions");

const names = process.argv.slice(2).filter((a) => a !== "--") as CourseName[];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const startedAt = Date.now();
const first: number[] = [], whole: number[] = [], counts: number[] = [];

for (const name of names.length ? names : COURSES) {
  const courseId = await liveCourse(name as CourseName);
  const session = await createSession(courseId);
  await warmedUp(session.id);
  for (const node of session.nodes) {
    const t0 = performance.now();
    let firstMs: number | null = null;
    let lesson: Lesson | undefined;
    await (await teach(session.id, { nodeId: node.id, targets: await targetsOnSlide(courseId, node.order), reason: "open" }, (e) => {
      if (e.type === "lesson.step") firstMs ??= performance.now() - t0;
      if (e.type === "lesson.ready") lesson = e.lesson;
    })).finished;
    const ms = performance.now() - t0;
    if (firstMs !== null) { first.push(firstMs); whole.push(ms); counts.push(lesson!.steps.length); }
    console.log(`\n## ${session.courseTitle} · ${node.label} ${node.title}\n(first step ${seconds(firstMs)}, all ${seconds(ms)})\n`);
    for (const s of lesson?.steps ?? []) console.log(show(s));
    if (!lesson) console.log("NO LESSON");
  }
}

await pause(100); // the last call is written down just after it ends
const made = await db.select().from(calls).where(and(eq(calls.role, "lesson"), gte(calls.createdAt, startedAt)));
console.log(`\n## On average, over ${first.length} lessons
first step after ${seconds(average(first))}, of which waiting for the first word ${seconds(average(made.map((c) => c.clientTtftMs)))}
whole lesson after ${seconds(average(whole))}, with ${average(counts)?.toFixed(1)} steps and ${average(made.map((c) => c.completionTokens))?.toFixed(0)} tokens
from the cache: ${average(made.map((c) => (c.promptTokens ? (100 * (c.cachedPromptTokens ?? 0)) / c.promptTokens : null)))?.toFixed(0)}% of ${average(made.map((c) => c.promptTokens))?.toFixed(0)} tokens
served by ${Object.entries(Object.groupBy(made, (c) => c.servedModel.split("/").at(-1)!)).map(([m, c]) => `${m} (${c!.length})`).join(", ")}; not ok: ${made.filter((c) => c.status !== "ok").length}`);
process.exit(0);
