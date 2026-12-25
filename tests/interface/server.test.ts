// The server's side of the two-way widget: set and call are his to write and are checked against what the widget has; the
// user message shows what's happening inside each widget now; a mark is a line of the log; a widget's marks must watch
// states it has; and the page only takes our own messages from a frame.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardThing, WidgetSpec } from "../../lib/board/types";
import { biology } from "../orchestrator/courses";
import projectile from "../widgets/fixtures/lab-projectile.json";
import quiz from "../widgets/fixtures/quiz.json";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-interface-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const store = await import("../../lib/board/store");
const { readLog } = await import("../../lib/board/log");
const { BOARD_SCHEMA, readItem } = await import("../../lib/agents/board");
const { boardUser } = await import("../../lib/prompts/board");
const { BOARD_ITEMS } = await import("../../lib/board/types");
const { checkWidget, offersOf } = await import("../../lib/widgets");
const { parseWidgetMessage } = await import("../../lib/widgets/messages");

const place = { where: "next" as const, of: null, col: null, row: null, w: 6, h: 8 };
const lab = checkWidget(projectile);
if (!lab.ok) throw new Error(lab.issues.join("; "));
const labSpec: WidgetSpec = lab.spec;
const quizSpec = (() => { const q = checkWidget(quiz); if (!q.ok) throw new Error(q.issues.join("; ")); return q.spec; })();

let boardId = "";
beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  const s = await lib.createSession("bio");
  await lib.warmedUp(s.id);
  boardId = (await store.createBoard({ sessionId: s.id, nodeId: s.nodes[0].id, title: "Throws" })).id;
  await store.saveItem(boardId, { type: "widget", id: "lab1", place, widget: labSpec, turn: 1, seq: 1 });
  await store.saveItem(boardId, { type: "widget", id: "q1", place, widget: quizSpec, turn: 1, seq: 2 });
  await store.saveItem(boardId, { type: "write", id: "f1", place: { ...place, h: null }, kind: "text", text: "Range", turn: 1, seq: 3 });
});

describe("set and call", () => {
  it("are his to write now: they're in the model's schema", () => {
    expect(BOARD_ITEMS).toEqual(expect.arrayContaining(["set", "call"]));
    const types = JSON.stringify(BOARD_SCHEMA);
    expect(types).toContain('"set"');
    expect(types).toContain('"call"');
  });

  it("set moves a control the widget has, and puts a number outside its range inside it", async () => {
    expect(await readItem({ type: "set", id: "lab1", values: { speed: 12, "aim.x": 3 } }, boardId)).toEqual({
      item: { type: "set", id: "lab1", values: { speed: 12, "aim.x": 3 } }, changed: [],
    });
    const over = await readItem({ type: "set", id: "lab1", values: { speed: 50 } }, boardId);
    expect(over).toMatchObject({ item: { values: { speed: 20 } } });
    expect(typeof over !== "string" && over.changed[0]).toMatch(/speed goes from 5 to 20, so it was set to 20, not 50/);
  });

  it("set is refused for what isn't there, isn't a control, or isn't the right kind of value", async () => {
    expect(await readItem({ type: "set", id: "nope", values: { speed: 1 } }, boardId)).toBe("set nope: there is no nope on the board");
    expect(await readItem({ type: "set", id: "f1", values: { speed: 1 } }, boardId)).toBe("set f1: f1 is text, not a widget");
    expect(await readItem({ type: "set", id: "lab1", values: { range: 3 } }, boardId)).toBe("set lab1: lab1 has no control \"range\"; it has aim.x, aim.y, speed");
    expect(await readItem({ type: "set", id: "lab1", values: { speed: "fast" } }, boardId)).toBe("set lab1: speed takes a number");
    expect(await readItem({ type: "set", id: "q1", values: { speed: 2 } }, boardId)).toMatch(/^set q1: q1 has no control "speed"; it has .*pick/);
  });

  it("call presses an action the widget has: every button of a lab", async () => {
    expect(await readItem({ type: "call", id: "lab1", action: "fire" }, boardId)).toEqual({ item: { type: "call", id: "lab1", action: "fire" }, changed: [] });
    expect(await readItem({ type: "call", id: "lab1", action: "reset" }, boardId)).toBe('call lab1: lab1 has no action "reset"; it has fire');
    expect(await readItem({ type: "call", id: "q1", action: "next" }, boardId)).toEqual({ item: { type: "call", id: "q1", action: "next" }, changed: [] });
    expect(await readItem({ type: "call", id: "q1", action: "skip" }, boardId)).toMatch(/^call q1: q1 has no action "skip"; it has check, hint/);
  });

  it("work on a picture: its divider is set, and an action it hasn't got is refused by name", async () => {
    const pair = { kind: "image" as const, title: "The lake", data: { source: "web", url: "https://a.example/1.jpg", alt: "The lake, twice.", compare: { names: ["2000", "2018"], url: "https://a.example/2.jpg" } } };
    await store.saveItem(boardId, { type: "widget", id: "p1", place, widget: pair, turn: 1, seq: 4 });
    expect(await readItem({ type: "set", id: "p1", values: { divider: 30 } }, boardId)).toEqual({ item: { type: "set", id: "p1", values: { divider: 30 } }, changed: [] });
    expect(await readItem({ type: "call", id: "p1", action: "next" }, boardId)).toMatch(/^call p1: p1 has no action "next"/);
    await store.applyEvents(boardId, [{ type: "widget", id: "p1", state: "ready", error: null }]);
    expect(await readLog(boardId)).toContain("- In p1 you can read view, divider, done; set divider; and you hear when done fires.\n");
  });

  it("are refused on a widget that failed", async () => {
    await store.applyEvents(boardId, [{ type: "widget", id: "lab1", state: "failed", error: "x is not defined" }]);
    expect(await readItem({ type: "call", id: "lab1", action: "fire" }, boardId)).toBe("call lab1: lab1 failed, so there is nothing to press in it");
  });

  it("are written in the log as what he did", async () => {
    await store.saveItem(boardId, { type: "set", id: "lab1", values: { speed: 12 }, turn: 2, seq: 1 });
    await store.saveItem(boardId, { type: "call", id: "lab1", action: "fire", turn: 2, seq: 2 });
    expect(await readLog(boardId)).toContain("- You set lab1: speed = 12.\n- You pressed \"fire\" in lab1.\n");
  });
});

describe("what he knows about a widget", () => {
  it("the log says what a widget offers when it's ready, and a mark that fired is a line of its own", async () => {
    await store.applyEvents(boardId, [
      { type: "widget", id: "lab1", state: "ready", error: null },
      { type: "mark", id: "lab1", mark: "landed", note: "The ball landed 21.5 m away." },
      { type: "mark", id: "nothere", mark: "landed", note: "Not logged." },
    ]);
    const log = await readLog(boardId);
    expect(log).toContain("- lab1 is ready to use.\n- In lab1 you can read aim.x, aim.y, speed, fire, angle, range, time; set aim.x, aim.y, speed; call fire.\n");
    expect(log).toContain("- In lab1: The ball landed 21.5 m away.\n");
    expect(log).not.toContain("Not logged");
  });

  const ask = (things: BoardThing[], state?: Record<string, Record<string, number | boolean | string>>) => boardUser({
    turn: 3, title: "Throws", slide: "1", lang: null, layout: "full", input: { source: "typed", text: "What's happening in it now?" },
    selection: null, things, wishes: null, state,
  });

  it("the user message shows what's happening inside each widget right now, with units, and what he can do with it", async () => {
    await store.applyEvents(boardId, [{ type: "widget", id: "lab1", state: "ready", error: null }, { type: "widget", id: "q1", state: "ready", error: null }]);
    const msg = ask(await store.thingsOn(boardId), {
      lab1: { "aim.x": 5, "aim.y": 5, speed: 15, angle: 45, range: 22.96, time: 2.16 },
      q1: { question: 2, questions: 3, answered: 1, right: 1, done: false },
    });
    expect(msg).toContain('- lab1, lab "Launch angle and range", ');
    expect(msg).toContain(". Now: aim.x = 5, aim.y = 5, speed = 15 m/s, angle = 45°, range = 22.96 m, time = 2.16 s. You can set aim.x, aim.y, speed; call fire");
    expect(msg).toContain(". Now: question = 2, questions = 3, answered = 1, right = 1, done = false");
  });

  it("only for widgets on the board, and cut short whatever the page sends", async () => {
    await store.applyEvents(boardId, [{ type: "widget", id: "lab1", state: "ready", error: null }]);
    const lots = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`s${i}`, "x".repeat(200)]));
    const msg = ask(await store.thingsOn(boardId), { lab1: lots, ghost: { a: 1 } });
    expect(msg).not.toContain("ghost");
    expect((msg.match(/s\d+ = /g) ?? []).length).toBe(12);
    expect(msg.length).toBeLessThan(2500);
  });

  it("without a state, a widget's line is as before, plus what he can do with it", async () => {
    await store.applyEvents(boardId, [{ type: "widget", id: "lab1", state: "ready", error: null }]);
    const msg = ask(await store.thingsOn(boardId));
    expect(msg).not.toContain("Now:");
    expect(msg).toContain("ready. You can set aim.x, aim.y, speed; call fire");
  });

  it("a mark turn says what happened, not that the student spoke", () => {
    const msg = boardUser({
      turn: 4, title: "Throws", slide: null, lang: null, layout: "full", input: { source: "mark", text: "lab1: The ball landed 21.5 m away." },
      selection: null, things: [], wishes: null,
    });
    expect(msg).toContain('Something you asked to hear about happened in a widget: "lab1: The ball landed 21.5 m away."');
  });
});

describe("a widget's marks", () => {
  const withMarks = (marks: unknown, spec: WidgetSpec = labSpec) => checkWidget({ ...spec, marks });

  it("watch states the widget has, or are fired by its script", () => {
    expect(withMarks([{ id: "far", when: { state: "range", op: "above", value: 20 }, note: "Past 20 m: {range} m." }]).ok).toBe(true);
    const fired = checkWidget({ ...labSpec, data: { ...labSpec.data, script: `${labSpec.data.script as string}\non('fire', () => mark('thrown'));` }, marks: [{ id: "thrown", when: null, note: "Thrown." }] });
    expect(fired.ok).toBe(true);
    expect(withMarks([{ id: "done", when: { state: "right", op: "reach", value: 3 }, note: "All right." }], quizSpec).ok).toBe(true);
  });

  it("are told when they watch a state that isn't there, compare a text, or the script fires one that isn't declared", () => {
    expect(withMarks([{ id: "x", when: { state: "height", op: "above", value: 2 }, note: "n" }])).toEqual({
      ok: false, issues: ['marks.0.when.state: "height" is no state of this lab; it has aim.x, aim.y, speed, fire, angle, range, time'],
    });
    expect(withMarks([{ id: "x", when: { state: "speed", op: "above", value: "fast" }, note: "n" }])).toMatchObject({ ok: false, issues: [expect.stringMatching(/compares numbers/)] });
    const undeclared = checkWidget({ ...labSpec, data: { ...labSpec.data, script: `${labSpec.data.script as string}\non('fire', () => mark('thrown'));` } });
    expect(undeclared).toMatchObject({ ok: false, issues: [expect.stringMatching(/mark\("thrown"\) names no mark/)] });
  });

  it("the lab offers its controls, readouts, buttons and what its script reports", () => {
    const o = offersOf({ ...labSpec, data: { ...labSpec.data, script: `${labSpec.data.script as string}\nreport('landed', false); action('reset', () => {});` } });
    expect(o.state).toEqual(["aim.x", "aim.y", "speed", "fire", "angle", "range", "time", "landed"]);
    expect(o.actions).toEqual(["fire", "reset"]);
    expect(o.units).toMatchObject({ speed: "m/s", angle: "°", range: "m" });
  });
});

describe("the frame's messages", () => {
  const t = "tok";
  it("take state, marks, parts and offers, rebuilt and cut to size", () => {
    expect(parseWidgetMessage({ token: t, type: "ready", offers: { state: ["a", "a", "b c", 3], actions: ["fire"], marks: ["m"] } }, t))
      .toEqual({ type: "ready", offers: { state: ["a"], actions: ["fire"], marks: ["m"] } });
    expect(parseWidgetMessage({ token: t, type: "state", values: { a: 1, b: NaN, c: { x: 1 }, d: "x".repeat(300), e: true, "bad name": 1 } }, t))
      .toEqual({ type: "state", values: { a: 1, d: `${"x".repeat(199)}…`, e: true } });
    expect(parseWidgetMessage({ token: t, type: "mark", mark: "landed", note: "  The ball\nlanded. " }, t)).toEqual({ type: "mark", mark: "landed", note: "The ball landed." });
    expect(parseWidgetMessage({ token: t, type: "parts", parts: { speed: { x: 1, y: 2, w: 3, h: 4 }, bad: { x: "1" } } }, t))
      .toEqual({ type: "parts", parts: { speed: { x: 1, y: 2, w: 3, h: 4 } } });
  });
  it("drop anything without the token", () => {
    expect(parseWidgetMessage({ token: "other", type: "state", values: { a: 1 } }, t)).toBeNull();
    expect(parseWidgetMessage({ type: "mark", mark: "m", note: "n" }, t)).toBeNull();
  });
});

describe("a mark turn in the log", () => {
  it("says what happened, as one sentence", async () => {
    const { inputLine } = await import("../../lib/board/log");
    expect(inputLine(6, { source: "mark", text: "lab1: The ball landed 35.3 m away." }))
      .toBe("- Turn 6. Something you asked to hear about happened: lab1: The ball landed 35.3 m away.\n");
  });
});
