// Live check of what he makes of a wrong answer, run by hand with the real model; it takes about a minute:
//   LEARNEASE_DATA_DIR=/tmp/somewhere pnpm tsx --env-file=.env.local scripts/recall.ts [vla|biology|history|statistics]
// A student picks a wrong answer on a slide while the next lesson is written already. It prints the step that takes this up
// and how long it took, what he answers to "What did I get wrong so far?", and the next lesson written from scratch.
// The student it makes has a course and a session of the script's own: nobody else's answers are touched.
import type { Lesson, TrailEvent } from "../lib/types";
import { liveCourse, seconds, show, targetsOnSlide, type CourseName } from "./live-courses";

const { teach } = await import("../lib/agents/teacher");
const { recordTrail } = await import("../lib/agents/lesson-store");
const { startAsk } = await import("../lib/orchestrator");
const { withLearner } = await import("../lib/recall/current");
const { learnerNote } = await import("../lib/recall/learner");
const { takeUp, toTakeUp } = await import("../lib/recall/opening");
const { createSession, ownSession, readyNode, sessionView, warmedUp } = await import("../lib/sessions");

const courseId = await liveCourse((process.argv[2] ?? "biology") as CourseName);
const session = await createSession(courseId);
await warmedUp(session.id);

async function lessonOn(at: number): Promise<Lesson> {
  const node = session.nodes[at];
  let lesson: Lesson | undefined;
  const note = await learnerNote(session.id);
  await (await withLearner(note, async () => teach(session.id, { nodeId: node.id, targets: await targetsOnSlide(courseId, node.order), reason: "open" }, (e) => {
    if (e.type === "lesson.ready") lesson = e.lesson;
  }))).finished;
  if (!lesson) throw new Error(`No lesson on slide ${node.label}`);
  return lesson;
}

// The first slide whose lesson asks something they can pick from, and that isn't the last one or the one before it.
let at = 0, lesson = await lessonOn(at);
const asks = (l: Lesson) => l.steps.find((s) => s.act?.type === "choose");
while (!asks(lesson) && at < session.nodes.length - 3) lesson = await lessonOn(++at);
const step = asks(lesson);
if (step?.act?.type !== "choose") throw new Error("None of these lessons asks a question to pick from. Try another course.");
const next = await lessonOn(at + 1);

const option = step.act.options.findIndex((o) => !o.right);
const spot = { nodeId: lesson.nodeId, lessonId: lesson.id, stepId: step.id };
const events: TrailEvent[] = [{ type: "step", ...spot, at: Date.now(), by: "next", target: null }, { type: "chose", ...spot, at: Date.now() + 1, option, right: false }];
await recordTrail(session.id, async () => true, { events, place: null });
console.log(`\n## Slide ${session.nodes[at].label}: "${step.say}"\nThey pick "${step.act.options[option].label}".\n\nThe lesson on slide ${session.nodes[at + 1].label} began with:\n${show(next.steps[0])}`);

const t0 = performance.now();
const node = await readyNode(session.id, next.nodeId);
const missed = await toTakeUp(node);
if (!missed) throw new Error("It found nothing to take up.");
await takeUp(await ownSession(session.id, null), node, await targetsOnSlide(courseId, node.order), missed);
const now = (await sessionView(session.id)).lessons!.find((l) => l.id === next.id)!;
console.log(`\nIt begins with this now (${seconds(performance.now() - t0)} after their answer; the quickest student we've seen took 2.8 s to get there):\n${now.version > next.version ? show(now.steps[0]) : "NOTHING NEW: the step couldn't be written"}`);

console.log(`\n## What he's told about them\n${await learnerNote(session.id)}\n\n## "What did I get wrong so far?"`);
await (await startAsk(session.id, { nodeId: node.id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "What did I get wrong so far?", source: "chat" }, () => {})).finished;
for (const s of (await sessionView(session.id)).lessons!.findLast((l) => l.aside)?.steps ?? []) console.log(show(s));

if (session.nodes[at + 2]) {
  console.log(`\n## The lesson after that, written with it (slide ${session.nodes[at + 2].label})`);
  for (const s of (await lessonOn(at + 2)).steps) console.log(show(s));
}
process.exit(0);
