// How good the lessons are, run by hand. Writes the notes and then the lesson of every slide, prints each the way a student
// reads it, with what the ruler finds wrong in it (lib/teaching/measure.ts), and ends with the sums beside those of the 34
// lessons the audit of Dec 24, 2026 judged by hand, and how long the first step took. About a minute for one course:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/lessons.ts [vla|biology|history|statistics …]
//     --no-notes   without the teaching notes, to see what they bring
//     --prepared   also writes the lesson that is kept for when the model is away, and shows it
// Without the model:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx scripts/lessons.ts --kept   the lessons that come with the app
import fs from "node:fs";
import path from "node:path";
import { and, eq, gte, inArray } from "drizzle-orm";
import type { NewStep } from "../lib/agents/lesson";
import { KEPT } from "../lib/teaching/kept";
import { givenAway, measure, restated, sum, unexplained, type Measured, type MeasuredSlide, type MeasuredStep } from "../lib/teaching/measure";
import type { Lesson, LessonStep, Target } from "../lib/types";
import type { CourseName } from "./live-courses";

// The run's own database is made in this folder as soon as live-courses is loaded, and that doesn't make the folder itself.
if (process.env.LEARNEASE_DATA_DIR) fs.mkdirSync(process.env.LEARNEASE_DATA_DIR, { recursive: true });
const { average, COURSES, liveCourse, seconds, show, targetsOnSlide } = await import("./live-courses");

const flags = process.argv.slice(2).filter((a) => a.startsWith("--") && a !== "--");
const names = process.argv.slice(2).filter((a) => !a.startsWith("--")) as CourseName[];
const fixture = <T>(name: string): T => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../tests/fixtures/${name}.json`), "utf8")) as T;

/* ---------- the ruler ---------- */

/** What it finds in one lesson, by the numbers of its steps. */
function faults(steps: MeasuredStep[], slide: MeasuredSlide): string[] {
  const g = givenAway(steps, slide), at = (is: number[]) => is.map((i) => i + 1).join(", ");
  const told = restated(steps, slide).which, words = unexplained(steps, slide).which;
  return [
    told.length && `only says the slide again: step ${at(told)}`, g.said.length && `he had just said the answer: step ${at(g.said)}`,
    g.printed.length && `the slide prints the answer: step ${at(g.printed)}`, words.length && `never explained: ${words.join(", ")}`,
  ].filter((f) => typeof f === "string");
}
const share = ({ n, of }: { n: number; of: number }) => `${String(n).padStart(4)} of ${String(of).padEnd(4)}${of ? `${Math.round((100 * n) / of)}%`.padStart(5) : "     "}`;
function compare(now: Measured[], what: string) {
  const judged = fixture<{ slides: Record<string, MeasuredSlide>; lessons: { slide: string; steps: MeasuredStep[] }[] }>("judged-lessons");
  const before = sum(judged.lessons.map((l) => measure(l.steps, judged.slides[l.slide]))), after = sum(now);
  const row = (name: string, k: keyof Measured) => `${name.padEnd(46)}${share(before[k]).padEnd(20)}${share(after[k])}`;
  console.log(`\n## Held against the ${judged.lessons.length} lessons judged on Dec 24\n${"".padEnd(46)}${"then".padEnd(20)}${what}\n${[
    row("steps that only say the slide again", "restated"), row("questions given away before they're asked", "given"),
    row("hard words used and never explained", "unexplained"), row("lessons that ask in the first two steps", "asksFirst"),
  ].join("\n")}\nThe ruler counts words, so it is off for a single lesson. Read a few as well.`);
}

if (flags.includes("--kept")) {
  const { onSlide } = await import("../lib/teaching/prepared");
  const decks = fixture<Record<string, { title: string; targets: Target[] }[]>>("deck-targets");
  const all = Object.entries(KEPT).flatMap(([course, kept]) => kept.map(({ title, notes, lesson }) => {
    const { targets } = decks[course].find((s) => s.title === title)!;
    const steps = onSlide(lesson, targets), slide = { text: targets.map((t) => t.text).join("\n"), terms: notes.terms };
    console.log(`\n## ${course} · ${title}\n${steps.map((s, i) => show({ ...s, id: String(i + 1), detour: false } as LessonStep)).join("\n")}`);
    for (const f of faults(steps, slide)) console.log(`   ! ${f}`);
    return { questions: notes.questions.length, m: measure(steps, slide) };
  }));
  compare(all.filter((a) => a.questions).map((a) => a.m), "kept");
  process.exit(0);
}

/* ---------- the model's ---------- */

const { teach } = await import("../lib/agents/teacher");
const { calls, db, leases, preparedLessons, slideNotes, slides } = await import("../lib/db");
const { runsSettled } = await import("../lib/jobs/run");
const { createSession, warmedUp } = await import("../lib/sessions");
const { onSlide, prepare } = await import("../lib/teaching/prepared");
const { notesBlock, startNotes } = await import("../lib/teaching/notes");

const withNotes = !flags.includes("--no-notes");
const startedAt = Date.now();
const first: number[] = [], whole: number[] = [], counts: number[] = [], measured: Measured[] = [];

for (const name of names.length ? names : COURSES) {
  const courseId = await liveCourse(name as CourseName);
  const t = performance.now();
  await db.delete(leases).where(inArray(leases.key, [`notes:${courseId}`]));
  if (withNotes) { await startNotes(courseId); await runsSettled(); }
  const noted = await db.select().from(slideNotes).where(eq(slideNotes.courseId, courseId));
  if (withNotes) console.log(`\n# ${name}: notes on ${noted.length} slides after ${seconds(performance.now() - t)}`);
  // Without them: as if they had been written and had nothing in them.
  else for (const s of await db.select({ id: slides.id }).from(slides).where(eq(slides.courseId, courseId))) {
    const nothing = { slideId: s.id, courseId, version: 1, notes: null, createdAt: Date.now() };
    await db.insert(slideNotes).values(nothing).onConflictDoUpdate({ target: slideNotes.slideId, set: nothing });
  }
  const session = await createSession(courseId);
  await warmedUp(session.id);
  // Nobody prepares anything beside the lessons that are timed.
  const all = await db.select().from(slides).where(eq(slides.courseId, courseId));
  if (!flags.includes("--prepared")) await db.insert(leases).values(all.map((s) => ({ key: `prepare:${s.id}`, holder: "scripts/lessons", until: Date.now() + 600_000 }))).onConflictDoNothing();
  for (const node of session.nodes) {
    const t0 = performance.now();
    let firstMs: number | null = null;
    let lesson: Lesson | undefined;
    const targets = await targetsOnSlide(courseId, node.order);
    await (await teach(session.id, { nodeId: node.id, targets, reason: "open" }, (e) => {
      if (e.type === "lesson.step") firstMs ??= performance.now() - t0;
      if (e.type === "lesson.ready") lesson = e.lesson;
    })).finished;
    const ms = performance.now() - t0;
    if (firstMs !== null) { first.push(firstMs); whole.push(ms); counts.push(lesson!.steps.length); }
    console.log(`\n## ${session.courseTitle} · ${node.label} ${node.title}\n(first step ${seconds(firstMs)}, all ${seconds(ms)})\n`);
    const notes = noted.find((n) => n.slideId === node.slideId)?.notes ?? null;
    if (notes) console.log(`${notesBlock(notes)}\n`);
    for (const s of lesson?.steps ?? []) console.log(show(s));
    if (!lesson) { console.log("NO LESSON"); continue; }
    const slide = { text: all.find((s) => s.id === node.slideId)!.text, terms: notes?.terms ?? [] };
    for (const f of faults(lesson.steps, slide)) console.log(`   ! ${f}`);
    measured.push(measure(lesson.steps, slide));
    if (!flags.includes("--prepared") || !node.slideId) continue;
    await prepare({ slideId: node.slideId, courseId, notes, isNoted: true, own: null, prepared: null, isPrepared: false }, targets);
    await runsSettled();
    const row = (await db.select().from(preparedLessons).where(eq(preparedLessons.slideId, node.slideId)))[0];
    console.log(`\n   For when the model is away: ${row?.steps ? "kept" : "none kept"}${row?.problems.length ? ` (${row.problems.join(" | ")})` : ""}`);
    for (const s of row?.steps ? onSlide(row.steps, targets) as NewStep[] : []) console.log(`   ${s.say}`);
  }
}

await new Promise((r) => setTimeout(r, 100)); // the last call is written down just after it ends
if (measured.length) compare(measured, `now${withNotes ? "" : ", without notes"}`);
const made = (await db.select().from(calls).where(and(eq(calls.role, "lesson"), gte(calls.createdAt, startedAt))));
console.log(`\n## On average, over ${first.length} lessons
first step after ${seconds(average(first))}, of which waiting for the first word ${seconds(average(made.map((c) => c.clientTtftMs)))}
whole lesson after ${seconds(average(whole))}, with ${average(counts)?.toFixed(1)} steps and ${average(made.map((c) => c.completionTokens))?.toFixed(0)} tokens
from the cache: ${average(made.map((c) => (c.promptTokens ? (100 * (c.cachedPromptTokens ?? 0)) / c.promptTokens : null)))?.toFixed(0)}% of ${average(made.map((c) => c.promptTokens))?.toFixed(0)} tokens
served by ${Object.entries(Object.groupBy(made, (c) => c.servedModel.split("/").at(-1)!)).map(([m, c]) => `${m} (${c!.length})`).join(", ")}; not ok: ${made.filter((c) => c.status !== "ok").length}`);
process.exit(0);
