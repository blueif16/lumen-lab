// What the companion does with real questions, run by hand. Prints each answer the way a student gets it:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/live.ts [a|b|c] [--only biology] [--wishes "I love games."]
// With --wishes the same questions show what a student gets who wished for that.
//
// Set c runs its sessions beside each other, so it takes about a minute, and prints what a right answer holds next to each one:
// wrong ideas, "simpler", "how do we know that?", homework, other languages (scripts/teaching-eval/questions.ts). At its end
// it says how often he was wrong and put it right.
import { parseArgs } from "node:util";
import { desc, inArray } from "drizzle-orm";
import { askLive, average, liveCourse, seconds, show, targetsOnSlide, type CourseName } from "./live-courses";
import { SETS } from "./live-questions";
import { GROUPS } from "./teaching-eval/questions";

const { getPrefs, savePrefs } = await import("../lib/prefs");
const { createSession, warmedUp } = await import("../lib/sessions");
const { db, checks } = await import("../lib/db");

const { values: args, positionals } = parseArgs({
  args: process.argv.slice(2).filter((x) => x !== "--"), allowPositionals: true, options: { only: { type: "string" }, wishes: { type: "string", default: "" } },
});
await savePrefs({ ...(await getPrefs()), wishes: args.wishes });

type Steps = Awaited<ReturnType<typeof askLive>>["steps"];
const told = (steps: Steps) => steps.map((s) => `${show(s)}${s.added ? `\n      [Not in your slides: ${s.added}]` : ""}`).join("\n") || "NOTHING CAME";

if (positionals[0] === "c") {
  const groups = GROUPS.filter((g) => !args.only || g.course === args.only);
  for (const course of new Set(groups.map((g) => g.course))) await liveCourse(course);
  const t0 = performance.now();
  const done = await Promise.all(groups.map(async ({ course, asks }) => {
    const courseId = await liveCourse(course);
    const view = await createSession(courseId);
    await warmedUp(view.id);
    const out: string[] = [], first: (number | null)[] = [];
    let at: { lessonId: string; version: number; stepId: string } | undefined;
    for (const q of asks) {
      const { steps, made, firstMs } = await askLive(view.id, { nodeId: view.nodes.find((n) => n.label === String(q.slide))!.id, question: q.question, targets: await targetsOnSlide(courseId, q.slide), ...(at && { lesson: at }) });
      first.push(firstMs);
      const last = steps.at(-1);
      // Where the next question finds them: at the end of this answer, so "this" and "simpler" mean it.
      at = last && { lessonId: last.id.replace(/\.[^.]*$/, ""), version: 1, stepId: last.id };
      out.push(`\n## ${course} ${q.slide}, ${q.kind}: ${q.question}\n   Should hold: ${q.expect}\n${told(steps)}${made.map((n) => `\n    → ${n.status} <${n.template}> ${n.title}: ${n.summary}`).join("")}`);
    }
    return { sessionId: view.id, out, first };
  }));
  if (process.env.MODEL_PROVIDER === "fireworks" && /localhost|127\.0\.0\.1/.test(process.env.FIREWORKS_BASE_URL ?? "")) console.log("THESE ANSWERS ARE THE STAND-IN'S. They say nothing about him.");
  for (const d of done) console.log(d.out.join("\n"));
  const rows = (await db.select().from(checks).where(inArray(checks.sessionId, done.map((d) => d.sessionId))).orderBy(desc(checks.id))).filter((r) => r.kind === "answer");
  const wrong = rows.filter((r) => r.verdict === "wrong"), answersAsked = done.reduce((n, d) => n + d.first.length, 0);
  console.log(`\nWhat he had wrong and put right (${wrong.length} times in ${answersAsked} answers; ${rows.filter((r) => r.verdict === "unchecked").length} of ${rows.length} looks didn't come through):`);
  for (const r of wrong) console.log(`- he had: ${r.before}\n  then:   ${r.found}`);
  console.log(`\nThe first step came after ${seconds(average(done.flatMap((d) => d.first)))} on average, over ${answersAsked} questions. A look at the course took ${seconds(average(rows.map((r) => r.ms)))}. All of it: ${seconds(performance.now() - t0)}.`);
  process.exit(0);
}

const sessions = new Map<CourseName, { courseId: string; view: Awaited<ReturnType<typeof createSession>> }>();
const first: (number | null)[] = [];
for (const q of SETS[positionals[0] === "b" ? "b" : "a"].filter((x) => !args.only || x.course === args.only)) {
  if (!sessions.has(q.course)) {
    const courseId = await liveCourse(q.course);
    const view = await createSession(courseId);
    await warmedUp(view.id);
    sessions.set(q.course, { courseId, view });
  }
  const { courseId, view } = sessions.get(q.course)!;
  const { steps, made, firstMs } = await askLive(view.id, {
    nodeId: view.nodes.find((n) => n.label === String(q.slide))!.id, question: q.question, targets: await targetsOnSlide(courseId, q.slide),
    ...(q.about && { selection: { kind: "text", bbox: null, text: q.about } }),
  });
  first.push(firstMs);
  console.log(`\n## ${q.course} ${q.slide}${q.about ? `, "${q.about}"` : ""}: ${q.question}\n${told(steps)}`);
  for (const n of made) console.log(`    → ${n.status} <${n.template}> ${n.title}: ${n.summary}`);
}
console.log(`\nFirst step after ${seconds(average(first))} on average, over ${first.length} questions.`);
process.exit(0);
