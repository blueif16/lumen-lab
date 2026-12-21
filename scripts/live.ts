// What the companion does with real questions, run by hand. Prints each answer the way a student gets it:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/live.ts [a|b] [--only biology] [--wishes "I love games."]
// With --wishes the same questions show what a student gets who wished for that.
import { parseArgs } from "node:util";
import { askLive, average, liveCourse, seconds, show, targetsOnSlide, type CourseName } from "./live-courses";
import { SETS } from "./live-questions";

const { getPrefs, savePrefs } = await import("../lib/prefs");
const { createSession, warmedUp } = await import("../lib/sessions");

const { values: args, positionals } = parseArgs({
  args: process.argv.slice(2).filter((x) => x !== "--"), allowPositionals: true, options: { only: { type: "string" }, wishes: { type: "string", default: "" } },
});
await savePrefs({ ...(await getPrefs()), wishes: args.wishes });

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
  console.log(`\n## ${q.course} ${q.slide}${q.about ? `, "${q.about}"` : ""}: ${q.question}\n${steps.map(show).join("\n") || "NOTHING CAME"}`);
  for (const n of made) console.log(`    → ${n.status} <${n.template}> ${n.title}: ${n.summary}`);
}
console.log(`\nFirst step after ${seconds(average(first))} on average, over ${first.length} questions.`);
process.exit(0);
