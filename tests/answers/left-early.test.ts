// An answer they leave early must not cost them steps of the lesson. When an answer has said what some steps to come would
// have said, the server takes those steps out (changeAhead) as soon as the answer is written, and the page drops them there
// and then (change in lib/lesson/loop.ts). What the student hears of the answer after that is up to them. Leaving it closes
// it, so the rest of the answer is never said, and the steps it stood in for are gone as well.
//
// The real server path, from startAsk to its events, and the page's own reducer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryOf, type LoopAction } from "../../lib/lesson/loop";
import type { AskStreamEvent, Lesson } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake, liveJson, say } from "../orchestrator/fake-model";
import { student } from "../lesson/fixtures";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-left-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { startAsk } = await import("../../lib/orchestrator");
const { saveLesson, recordTrail } = await import("../../lib/agents/lesson-store");
const { newId } = await import("../../lib/ids");

const OWN = ["s1", "s2", "s3", "s4", "s5"];
let sessionId = "", nodeId = "", lesson: Lesson;
beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  fake.reset();
  const view = await lib.createSession("bio");
  sessionId = view.id;
  nodeId = view.nodes[2].id;
  await lib.warmedUp(sessionId);
  const plain = { move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, detour: false, anchors: [] } as const;
  lesson = { id: newId("l"), nodeId, version: 1, status: "ready", steps: OWN.map((id) => ({ id, say: `Words of ${id}.`, ...plain })) };
  await saveLesson(sessionId, lesson);
});

/** They ask at s2. The answer has three steps, and says what s3 and s4 would have said. */
async function askedAtS2() {
  const { nodes } = await lib.sessionView(sessionId);
  const me = student(nodes, [lesson], nodeId);
  while (me.at !== `${nodeId} s2`) me.do("next");
  // Every move the page has made so far, as it sends them.
  for (const sent of me.s.outbox) await recordTrail(sessionId, async () => true, sent);
  fake.script.live = () => liveJson([say("Answer, one."), say("Answer, two."), say("Answer, three.")], { said: ["s3", "s4"] });
  const page = (e: AskStreamEvent): LoopAction[] => {
    if (e.type === "lesson.started" || e.type === "lesson.ready") return [{ type: "lesson", lesson: e.lesson }];
    if (e.type === "lesson.step") return [{ type: "asking", on: false }, { type: "step", lessonId: e.lessonId, step: e.step }];
    return e.type === "lesson.changed" ? [{ type: "changed", lesson: e.lesson, after: e.after }] : [];
  };
  me.do({ type: "asking", on: true });
  const { finished } = await startAsk(sessionId, {
    nodeId, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Why?", source: "popover", lesson: { lessonId: lesson.id, stepId: "s2" },
  }, (e) => { me.do(...page(e)); });
  await finished;
  return me;
}
type Student = Awaited<ReturnType<typeof askedAtS2>>;
/** What he says from here on, up to the end of this slide. */
function heard(me: Student, first: LoopAction | "next"): string[] {
  const out: string[] = [];
  for (let next = first; out.length < 12; next = "next") {
    me.do(next);
    const [at, step] = me.at.split(" ");
    if (at !== nodeId || !step || me.s.ended) break;
    if (step === out.at(-1)) break;
    out.push(step);
  }
  return out.filter((id) => OWN.includes(id));
}

describe("the steps an answer stands in for", () => {
  it("aren't said again to someone who has heard the whole answer", async () => {
    const me = await askedAtS2();
    expect(heard(me, "next")).toEqual(["s5"]);
  }, 20_000);

  it("still come when they leave the answer after its first step", async () => {
    const me = await askedAtS2();
    expect(heard(me, { type: "resume" })).toEqual(["s2", "s3", "s4", "s5"]);
  }, 20_000);

  it("still come after a reload, and after another question", async () => {
    const me = await askedAtS2();
    me.do({ type: "resume" });
    const memory = JSON.parse(JSON.stringify(memoryOf(me.s)));
    const { lessons, places } = await lib.sessionView(sessionId);
    const again = student(me.nodes, [], nodeId);
    again.do({ type: "opened", nodeId, teaching: true, lessons: lessons!, places: places ?? [], memory, fresh: false });
    expect(lessons!.filter((l) => !l.aside)[0].steps.map((x) => x.id)).toEqual(["s1", "s2", "s5"]);
    expect(again.s.lessons[nodeId].steps.map((x) => x.id)).toEqual(OWN);
  }, 20_000);
});
