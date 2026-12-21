// The act `board` in an answer: a new board on the slide, one that's there, someone else's, and the boards the live call is told about.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskEvent, AskStreamEvent, LessonStep, TreeNode } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake, liveJson, say } from "../orchestrator/fake-model";
import { reply, say as boardSay } from "./items";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-act-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const store = await import("../../lib/board/store");
const { startAsk } = await import("../../lib/orchestrator");
const { startTurn } = await import("../../lib/agents/board");
const { playable } = await import("../../lib/agents/acts");
const { savePrefs, getPrefs } = await import("../../lib/prefs");

let sessionId = "";
let trunk: TreeNode[] = [];
const opening = (board: string, over: Record<string, unknown> = {}) =>
  say("Let's go to a board and work it out step by step.", { act: { type: "board", board, layout: "full", topic: "Work out\nwhy water moves", ...over } });

async function ask(over: Partial<AskEvent> = {}) {
  const seen: AskStreamEvent[] = [];
  await (await startAsk(sessionId, {
    nodeId: trunk[1].id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Walk me through it", source: "popover", ...over,
  }, (e) => seen.push(e))).finished;
  return seen.flatMap((e) => (e.type === "lesson.step" ? [e.step] : [])) as LessonStep[];
}
const liveData = (n = -1) => JSON.parse(fake.of("live").at(n)!.user.split("\n\n")[0].slice("ROLE: live\n".length)) as Record<string, unknown>;

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  fake.reset();
  const s = await lib.createSession("bio");
  await lib.warmedUp(s.id);
  sessionId = s.id;
  trunk = s.nodes;
});

describe("the act board", () => {
  it("opens a new board on this slide, and the step carries it to the page", async () => {
    fake.script.live = () => liveJson([opening("new", { layout: "half" })]);
    const [step] = await ask();
    expect(step.say).toBe("Let's go to a board and work it out step by step.");
    expect(step.act).toEqual({ type: "board", boardId: expect.stringMatching(/^b_/), layout: "half", topic: "Work out why water moves" });
    const board = await store.getBoard((step.act as { boardId: string }).boardId);
    expect(board).toMatchObject({ sessionId, nodeId: trunk[1].id, title: "Work out why water moves", layout: "half", turns: 0 });
  });

  it("goes on with a board that's there, and the live call is told about the boards on its slide that were used", async () => {
    const used = await store.createBoard({ sessionId, nodeId: trunk[1].id, title: "Water and salt" });
    const unused = await store.createBoard({ sessionId, nodeId: trunk[1].id, title: "Never opened" });
    await store.createBoard({ sessionId, nodeId: trunk[2].id, title: "On another slide" });
    fake.script.board = () => reply(boardSay("Here."));
    await (await startTurn(used.id, { input: { source: "open", text: "Water and salt" }, events: [] }, () => {})).finished;

    fake.script.live = () => liveJson([opening(used.id)]);
    const [step] = await ask();
    expect(step.act).toMatchObject({ type: "board", boardId: used.id, layout: "full" });
    expect(liveData().boards).toEqual([{ id: used.id, title: "Water and salt" }]);
    expect(JSON.stringify(liveData())).not.toContain(unused.id);

    await ask({ nodeId: trunk[3].id });
    expect(liveData()).not.toHaveProperty("boards");
  });

  it("drops the act for a board that isn't this session's, and keeps the sentence", async () => {
    const other = await lib.createSession("bio");
    const theirs = await store.createBoard({ sessionId: other.id, nodeId: other.nodes[1].id, title: "Theirs" });
    fake.script.live = () => liveJson([opening(theirs.id), opening("b_madeup")]);
    const steps = await ask();
    expect(steps.map((s) => s.say)).toHaveLength(2);
    expect(steps.map((s) => s.act)).toEqual([undefined, undefined]);
  });

  it("opens one board for each answer", async () => {
    fake.script.live = () => liveJson([opening("new"), opening("new")]);
    const steps = await ask();
    expect(steps.map((s) => s.act?.type)).toEqual(["board", undefined]);
  });

  it("is a format the student can switch off", async () => {
    await savePrefs({ ...(await getPrefs(null)), off: ["board"] }, null);
    try {
      fake.script.live = () => liveJson([opening("new")]);
      const [step] = await ask();
      expect(step.act).toBeUndefined();
    } finally {
      await savePrefs({ ...(await getPrefs(null)), off: [] }, null);
    }
    const written = { say: "x", move: "none" as const, at: null, to: null, face: "attentive" as const, pace: "press" as const, check: null, anchors: [] };
    const act = { type: "board" as const, board: "new", layout: "full" as const, topic: "t" };
    expect(await playable({ ...written, act }, { isOn: () => true })).not.toHaveProperty("act"); // nobody to open it
    expect(await playable({ ...written, act }, { isOn: () => true, board: async () => "b_1" })).toMatchObject({ act: { type: "board", boardId: "b_1" } });
  });

  it("is what the format board asks for", async () => {
    fake.script.live = () => liveJson([opening("new")]);
    await ask({ question: null, format: "board" });
    expect(liveData().wants).toMatch(/Open one with the act board/);
    expect(fake.of("live")[0].schema).toMatchObject({}); // the live schema lets the model write it
    expect(JSON.stringify(fake.of("live")[0].schema)).toContain('"board"');
  });
});
