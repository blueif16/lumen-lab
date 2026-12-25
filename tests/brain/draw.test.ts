// Drawing by hand, on the server: what he may draw and mark, what he is told when it misses, and how it stands in the log,
// in "On the board now" and in the database, together with the student's own pen.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { penLines } from "../../lib/board/ink";
import { MOST_PEN_LINES, type Sketch, type StreamItem, type WrittenItem } from "../../lib/board/types";
import { biology } from "../orchestrator/courses";
import { fake } from "../orchestrator/fake-model";
import { next, reply, say, write } from "./items";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-draw-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const store = await import("../../lib/board/store");
const { readLog } = await import("../../lib/board/log");
const { BOARD_SCHEMA, readItem, startTurn } = await import("../../lib/agents/board");

let boardId = "";
const sketch = (strokes: unknown[], id = "s1") => ({ type: "sketch", id, place: next(7), units: [12, 7], strokes });
const ground = { id: "ground", draw: "line", points: [[1, 6], [11, 6]] };
const ball = { id: "ball", draw: "circle", rests: "ground.30%", r: 1, label: "ball" };
const push = { id: "push", draw: "arrow", points: ["ball.right", "ball.right+3"], label: "$F$", color: "coral" };
async function play(...items: unknown[]) {
  fake.script.board = () => reply(...items);
  const out: StreamItem[] = [], rejected: string[] = [];
  await (await startTurn(boardId, { input: { source: "typed", text: "go on" }, events: [] }, (e) => { if (e.type === "item") out.push(e.item); if (e.type === "item.rejected") rejected.push(e.reason); })).finished;
  return { items: out, rejected };
}
const s1 = async () => (await store.anyOn(boardId, "s1"))!.item as Sketch;
const read = async (raw: unknown) => { const r = await readItem(raw, boardId); return typeof r === "string" ? r : { ...r, item: r.item as WrittenItem }; };

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake.reset();
  const s = await lib.createSession("bio");
  await lib.warmedUp(s.id);
  boardId = (await store.createBoard({ sessionId: s.id, nodeId: s.nodes[0].id, title: "A ball" })).id;
  fake.calls = [];
});

describe("drawing", () => {
  it("is offered to him, in the shape the checks read", () => {
    const text = JSON.stringify(BOARD_SCHEMA);
    for (const type of ["sketch", "draw", "rub", "mark"]) expect(text).toContain(`"const":"${type}"`);
  });

  it("grows over several items, and each of them starts from what is there", async () => {
    const { items, rejected } = await play(say("Here."), sketch([ground, ball]), say("Look.", "s1.ball"), { type: "draw", id: "s1", strokes: [push] }, { type: "rub", id: "s1", strokes: ["push"] });
    expect(rejected).toEqual([]);
    expect(items.map((i) => i.type)).toEqual(["say", "sketch", "say", "draw", "rub"]);
    expect(items[2]).toMatchObject({ at: "s1.ball" });
    const now = await s1();
    expect(now.strokes.map((s) => [s.id, s.n, !!s.rubbed])).toEqual([["ground", 0, false], ["ball", 0, false], ["push", 1, true]]);
    expect(await readLog(boardId)).toContain('- You drew s1, a sketch of 12 by 7 units, next, 7 wide: ground line [1, 6] to [11, 6]; ball circle rests ground.30% r 1 "ball"\n');
    expect(await readLog(boardId)).toContain("- You rubbed out s1.push.\n");
  });

  it("draws what can be drawn and tells him what couldn't, and why", async () => {
    const { items, rejected } = await play(say("Here."), sketch([ground, { id: "pull", draw: "arrow", points: ["box", [3, 3]] }, { id: "odd", draw: "zigzag" }]), { type: "draw", id: "s1", strokes: [{ id: "x", draw: "line", points: ["ground.5", [1, 1]] }] }, { type: "draw", id: "s9", strokes: [push] });
    expect((items[1] as Extract<WrittenItem, { type: "sketch" }>).strokes.map((s) => s.id)).toEqual(["ground"]);
    const log = await readLog(boardId);
    expect(log).toContain('pull wasn\'t drawn: there is no "box" in s1; it has ground');
    expect(log).toMatch(/odd wasn't drawn: draw /);
    expect(rejected[0]).toContain('ground has no "5"');
    expect(rejected[1]).toBe("draw s9: there is no s9 on the board; a new drawing is a sketch, with a place");
  });

  it("points at the sketch when the stroke isn't there, and at nothing when the sketch isn't", async () => {
    await play(say("Here."), sketch([ground]), write("t1", "words"));
    expect(await read(say("This.", "s1.ball"))).toMatchObject({ item: { at: "s1" } });
    expect(await read(say("This.", "s2.ball"))).toMatchObject({ item: { at: null } });
    expect(await read(say("This.", "t1.ball"))).toMatchObject({ item: { at: null } });
  });

  it("shows him each stroke with its room, in the sketch's units", async () => {
    await play(say("Here."), sketch([ground, ball]));
    await play(say("Go on."));
    expect(fake.of("board").at(-1)!.user).toContain("- s1, a sketch of 12 by 7 units, next, 7 wide (not placed yet): ground (line, x 1 to 11, y 6 to 6), ball (circle, x 3 to 5, y 4 to 6)");
  });
});

describe("marks", () => {
  beforeEach(async () => { await play(say("Here."), write("f1", "a = g \\sin\\theta", next(), "formula"), write("t1", "Its **mass** drops out."), sketch([ground, ball])); });

  it("go on a thing, on words in it, or on a stroke, and stay with it", async () => {
    expect((await play({ type: "mark", id: "f1", how: "ring", words: "g \\sin \\theta", to: null }, { type: "mark", id: "t1", how: "highlight", words: "Its mass", to: null }, { type: "mark", id: "s1.ball", how: "ring", words: null, to: null }, { type: "mark", id: "f1", how: "arrow", words: null, to: "s1.ball" })).rejected).toEqual([]);
    expect((await store.anyOn(boardId, "f1"))!.item.marks).toEqual([
      { by: "him", how: "ring", part: null, words: "g \\sin \\theta", to: null }, { by: "him", how: "arrow", part: null, words: null, to: "s1.ball" },
    ]);
    expect((await s1()).marks).toMatchObject([{ part: "ball" }]);
    await play({ type: "rub", id: "f1", strokes: null });
    expect((await store.anyOn(boardId, "f1"))!.item.marks).toEqual([]);
  });

  it("say what is there when they miss", async () => {
    expect(await read({ type: "mark", id: "f1", how: "ring", words: "\\cos\\theta", to: null })).toContain('"\\cos\\theta" isn\'t in f1, which says "a = g \\sin\\theta"');
    expect(await read({ type: "mark", id: "s1.wall", how: "ring", words: null, to: null })).toContain("there is no wall in s1; it has ground, ball");
    expect(await read({ type: "mark", id: "f1", how: "arrow", words: null, to: null })).toContain('an arrow needs "to"');
    expect(await read({ type: "rub", id: "t1", strokes: null })).toBe("rub t1: there are no marks of yours on t1");
    // The words of a label are marked on the stroke that carries them.
    expect(await read({ type: "mark", id: "s1", how: "underline", words: "ball", to: null })).toMatchObject({ item: { id: "s1.ball", words: null } });
  });
});

describe("the student's pen", () => {
  beforeEach(async () => { await play(say("Here."), write("t1", "Words here."), sketch([ground, ball])); });

  it("reaches him in words, on his sketch, on a text and on the empty board", async () => {
    await store.applyEvents(boardId, [
      { type: "drew", id: "s1", rect: null, stroke: { id: "pen1", path: [[1, 1], [2, 2]], seen: "a ring around s1.ball" } },
      { type: "drew", id: "t1", rect: null, stroke: { id: "pen2", path: [[10, 30], [90, 31]], seen: 'a line under "here" in t1' } },
      { type: "drew", id: "yours1", rect: { col: 9, row: 1, w: 2, h: 3 }, stroke: { id: "pen3", path: [[10, 10], [60, 60]], seen: "a scribble" } },
    ]);
    expect(await readLog(boardId)).toContain('- The student drew pen1 on s1: a ring around s1.ball.\n- The student drew pen2 on t1: a line under "here" in t1.\n- The student drew yours1, at columns 9–10, rows 1–3: a scribble.\n');
    await play(say("I see it.", "s1.pen1"), { type: "draw", id: "s1", strokes: [{ id: "to", draw: "arrow", points: ["ball.top", [6, 1]] }] });
    const user = fake.of("board").at(-1)!.user;
    expect(user).toContain("the student's pen1 (a ring around s1.ball)");
    expect(user).toContain('. On it: the student\'s pen2 (a line under "here" in t1)');
    expect(user).toContain("- yours1, a drawing of the student's own, columns 9–10, rows 1–3: the student's pen3 (a scribble)");
    // He can start from a line of theirs, and hears which lines there are when he names one that isn't.
    expect(await read({ type: "draw", id: "s1", strokes: [{ id: "from", draw: "arrow", points: ["pen1", [6, 1]] }] })).toMatchObject({ item: { strokes: [{ id: "from" }] } });
    expect(await read({ type: "draw", id: "s1", strokes: [{ id: "off", draw: "arrow", points: ["pen7", [6, 1]] }] })).toContain("pen1");
    // Their lines are theirs: he can't draw them anew.
    expect(await read({ type: "draw", id: "s1", strokes: [{ id: "pen1", draw: "line", points: [[1, 1], [2, 2]] }] })).toContain("a line of the student's");
    expect(await read({ type: "draw", id: "yours1", strokes: [push] })).toContain("isn't a sketch of yours");
  });

  it("stops at the most one board takes, and goes on when something is rubbed out", async () => {
    const drawn = (n: number) => ({ type: "drew" as const, id: n % 2 ? "s1" : "t1", rect: null, stroke: { id: `pen${n}`, path: [[n, 1], [n, 2]], seen: "a line" } });
    await store.applyEvents(boardId, Array.from({ length: MOST_PEN_LINES }, (_, i) => drawn(i + 1)));
    const there = async () => penLines(await store.thingsOn(boardId)).map((l) => l.stroke);
    expect(await there()).toHaveLength(MOST_PEN_LINES);
    await store.applyEvents(boardId, [drawn(901)]);
    expect(await there()).not.toContain("pen901");
    expect(await readLog(boardId)).not.toContain("pen901");
    await store.applyEvents(boardId, [{ type: "rubbed", id: "s1", stroke: "pen1" }, drawn(902)]);
    expect(await there()).toContain("pen902");
  }, 30_000);

  it("isn't lost when they draw on what he is drawing on", async () => {
    const drawn = (n: number) => ({ type: "drew" as const, id: "s1", rect: null, stroke: { id: `pen${n}`, path: [[n, 1], [n, 2]], seen: "a line" } });
    const his = await read({ type: "draw", id: "s1", strokes: [{ id: "mine", draw: "line", points: [[1, 1], [3, 1]] }] });
    if (typeof his === "string") throw new Error(his);
    await Promise.all([store.applyEvents(boardId, [drawn(1), drawn(2)]), store.saveItem(boardId, { ...his.item, turn: 2, seq: 9 } as unknown as StreamItem), store.applyEvents(boardId, [drawn(3)])]);
    const s1 = await store.anyOn(boardId, "s1");
    expect(s1?.item.type === "sketch" && s1.item.strokes.map((s) => s.id).sort()).toEqual(expect.arrayContaining(["mine", "pen1", "pen2", "pen3"]));
  });

  it("is rubbed out again, and a drawing of theirs goes with its last line", async () => {
    await store.applyEvents(boardId, [
      { type: "drew", id: "yours1", rect: { col: 9, row: 1, w: 2, h: 3 }, stroke: { id: "pen1", path: [[10, 10], [60, 60]], seen: "a scribble" } },
      { type: "drew", id: "yours1", rect: { col: 8, row: 1, w: 3, h: 3 }, stroke: { id: "pen2", path: [[10, 10], [60, 60]], seen: "a dot" } },
      { type: "rubbed", id: "yours1", stroke: "pen1" },
    ]);
    expect((await store.anyOn(boardId, "yours1"))).toMatchObject({ rect: { col: 8, w: 3 }, item: { strokes: [{ id: "pen2" }] } });
    await store.applyEvents(boardId, [{ type: "rubbed", id: "yours1", stroke: "pen2" }]);
    expect(await store.anyOn(boardId, "yours1")).toBeUndefined();
    expect((await store.thingsOn(boardId)).map((t) => t.id)).toEqual(["t1", "s1"]);
  });

  it("picks one stroke by its name", async () => {
    await store.applyEvents(boardId, [{ type: "selected", id: "s1", text: "ball" }]);
    expect(await store.selectionOn(boardId)).toEqual({ id: "s1.ball", text: null });
    expect(await readLog(boardId)).toMatch(/- The student selected s1\.ball\.\n$/);
  });
});
