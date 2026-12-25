// The board in the database and its log: things replaced by id, what the page reports, closing, and a log that only grows.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamItem } from "../../lib/board/types";
import { biology } from "../orchestrator/courses";
import { below, cell, next } from "./items";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-store-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { boards, db, sessions } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const store = await import("../../lib/board/store");
const { readLog, lastClosed } = await import("../../lib/board/log");

let sessionId = "", nodeId = "", boardId = "";
let seq = 0;
const item = (turn: number, it: Record<string, unknown>, sayId?: string) => ({ ...it, turn, seq: ++seq, ...(sayId && { sayId }) }) as StreamItem;
const p2 = async () => (await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1))[0].p2;

/** Runs `change` and checks that the log only grew at its end. Returns what was added. */
async function grows(change: () => Promise<unknown>): Promise<string> {
  const before = await readLog(boardId);
  await change();
  const after = await readLog(boardId);
  expect(after.startsWith(before)).toBe(true);
  return after.slice(before.length);
}

beforeAll(async () => {
  await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
  const s = await lib.createSession("bio");
  await lib.warmedUp(s.id);
  sessionId = s.id;
  nodeId = s.nodes[0].id;
});
beforeEach(async () => {
  boardId = (await store.createBoard({ sessionId, nodeId, title: "Why the membrane\nlets water through" })).id;
});

describe("a board", () => {
  it("starts empty, with its title on one line, and is the session's", async () => {
    const { board, things, said } = await store.boardView(boardId);
    expect(board).toMatchObject({ sessionId, nodeId, title: "Why the membrane lets water through", layout: "full", turns: 0 });
    expect(board).not.toHaveProperty("log");
    expect(things).toEqual([]);
    expect(said).toEqual([]);
    expect(board.id).toMatch(/^b_[0-9a-z]{12}$/);
    await expect(store.getBoard("b_nothere")).rejects.toThrow("This board doesn't exist.");
  });

  it("counts its turns, and only a board that had one is listed on its slide", async () => {
    expect((await store.boardsOn(sessionId, nodeId)).map((b) => b.id)).not.toContain(boardId);
    expect([await store.nextTurn(boardId), await store.nextTurn(boardId)]).toEqual([1, 2]);
    expect((await store.boardsOn(sessionId, nodeId)).map((b) => b.id)).toContain(boardId);
    expect(await store.boardsOn(sessionId, "n_other")).toEqual([]);
  });

  it("says which turn is the last that's over, and one that shows no sign of life for a minute is", async () => {
    const done = async () => (await store.boardView(boardId)).done;
    expect(await done()).toBe(0);
    await store.nextTurn(boardId);
    await store.nextTurn(boardId);
    await store.finishTurn(boardId, 1);
    expect(await done()).toBe(1);
    await db.update(boards).set({ updatedAt: Date.now() - store.TURN_QUIET_MS - 1 }).where(eq(boards.id, boardId));
    expect(await done()).toBe(2);
  });
});

describe("his items", () => {
  it("put text up, and the same id again replaces it in its place", async () => {
    const one = await grows(() => store.saveItem(boardId, item(1, { type: "write", id: "f1", kind: "formula", place: cell(1, 1, 8), text: "a = b" })));
    expect(one).toBe('- You wrote f1, a formula, at column 1, row 1, 8 wide: "a = b"\n');
    await store.saveItem(boardId, item(1, { type: "write", id: "t1", kind: "text", place: below("f1"), text: "two" }));
    await grows(() => store.saveItem(boardId, item(2, { type: "write", id: "f1", kind: "formula", place: cell(1, 1, 8), text: "a = 2b" })));
    const things = await store.thingsOn(boardId);
    expect(things.map((t) => t.id)).toEqual(["f1", "t1"]);
    expect(things[0]).toMatchObject({ item: { type: "write", text: "a = 2b" }, status: "ready", rect: null, turn: 2 });
    expect(things[0].item).not.toHaveProperty("seq");
  });

  it("put a widget up as building, move things and take them off; one that comes back is new", async () => {
    await store.saveItem(boardId, item(1, { type: "write", id: "f1", kind: "text", place: next(), text: "x" }));
    const w = await grows(() => store.saveItem(boardId, item(1, { type: "widget", id: "w1", place: next(6, 8), widget: { kind: "quiz", title: "Check", data: { q: 1 } } })));
    expect(w).toBe('- You put up w1, next, 6 wide and 8 tall: a quiz "Check": {"q":1}\n');
    expect(await store.thingOn(boardId, "w1")).toMatchObject({ status: "building" });
    await store.applyEvents(boardId, [{ type: "placed", id: "f1", rect: { col: 1, row: 1, w: 6, h: 2 } }]);
    expect(await grows(() => store.saveItem(boardId, item(2, { type: "move", id: "f1", place: below("w1") })))).toBe("- You moved f1: below w1, 6 wide.\n");
    expect(await store.thingOn(boardId, "f1")).toMatchObject({ item: { place: below("w1") }, rect: null });
    expect(await grows(() => store.saveItem(boardId, item(2, { type: "remove", id: "f1" })))).toBe("- You took f1 off the board.\n");
    expect((await store.thingsOn(boardId)).map((t) => t.id)).toEqual(["w1"]);
    await store.saveItem(boardId, item(3, { type: "write", id: "f1", kind: "text", place: next(), text: "back" }));
    expect((await store.thingsOn(boardId)).map((t) => t.id)).toEqual(["w1", "f1"]);
  });

  it("keep what he said, for its voice, and switch the layout", async () => {
    await grows(() => store.saveItem(boardId, item(1, { type: "say", text: "Look here.", at: null, face: "attentive" }, "t1.1")));
    expect(await store.saidOn(boardId)).toEqual([{ sayId: "t1.1", turn: 1, text: "Look here.", at: null, heard: null }]);
    expect(await readLog(boardId)).toContain('- You said (t1.1): "Look here."\n');
    await store.saveItem(boardId, item(1, { type: "layout", layout: "half" }));
    expect((await store.getBoard(boardId)).layout).toBe("half");
  });
});

describe("what the page reports", () => {
  beforeEach(async () => {
    await store.saveItem(boardId, item(1, { type: "say", text: "Water goes where there is more salt, because the salt can't follow it.", at: null, face: "attentive" }, "t1.1"));
    await store.saveItem(boardId, item(1, { type: "write", id: "f1", kind: "text", place: next(), text: "x" }));
    await store.saveItem(boardId, item(1, { type: "widget", id: "w1", place: next(6, 8), widget: { kind: "quiz", title: "Check", data: {} } }));
  });

  it("places, moves and selects things, and passes over what isn't on the board", async () => {
    const added = await grows(() => store.applyEvents(boardId, [
      { type: "placed", id: "f1", rect: { col: 1, row: 2, w: 6, h: 1 } },
      { type: "placed", id: "zz", rect: { col: 1, row: 2, w: 6, h: 1 } },
      { type: "moved", id: "w1", rect: { col: 7, row: 2, w: 6, h: 8 } },
      { type: "selected", id: "f1", text: "the\nwords" },
    ]));
    expect(added).toBe([
      "- f1 landed at columns 1–6, row 2.",
      "- The student moved w1 to columns 7–12, rows 2–9.",
      '- The student selected f1: "the words".', "",
    ].join("\n"));
    expect((await store.thingOn(boardId, "w1"))!.rect).toEqual({ col: 7, row: 2, w: 6, h: 8 });
    expect(await store.selectionOn(boardId)).toEqual({ id: "f1", text: "the\nwords" });
    await store.applyEvents(boardId, [{ type: "selected", id: null, text: null }]);
    expect(await store.selectionOn(boardId)).toBeNull();
  });

  it("says when a widget is ready or failed, once", async () => {
    const added = await grows(() => store.applyEvents(boardId, [
      { type: "widget", id: "w1", state: "failed", error: "x is not defined" },
      { type: "widget", id: "w1", state: "failed", error: "x is not defined" },
      { type: "widget", id: "f1", state: "ready", error: null },
    ]));
    expect(added).toBe("- w1 failed: x is not defined\n");
    expect(await store.thingOn(boardId, "w1")).toMatchObject({ status: "failed", error: "x is not defined" });
    expect(await grows(() => store.applyEvents(boardId, [{ type: "widget", id: "w1", state: "ready", error: null }]))).toBe(
      "- w1 is ready to use.\n- In w1 you can read question, questions, answered, right, done, answer, sure, tries, hints, sure_misses, missed, outcome; call check, hint, show, next, again, missed; and you hear when done fires.\n",
    );
    expect(await store.thingOn(boardId, "w1")).toMatchObject({ status: "ready", error: null });
  });

  it("writes down what they didn't hear, and nothing when they heard it all", async () => {
    expect(await grows(() => store.applyEvents(boardId, [{ type: "heard", sayId: "t1.1", words: "all" }]))).toBe("");
    expect((await store.saidOn(boardId))[0].heard).toBe("all");
    expect(await grows(() => store.applyEvents(boardId, [{ type: "heard", sayId: "t1.1", words: 4 }]))).toBe('- They heard t1.1 only up to "Water goes where there".\n');
    expect(await grows(() => store.applyEvents(boardId, [{ type: "heard", sayId: "t1.1", words: 0 }])))
      .toBe('- They didn\'t hear t1.1 at all: "Water goes where there is more salt, because the salt can\'t follow it."\n');
    expect(await grows(() => store.applyEvents(boardId, [{ type: "heard", sayId: "t1.1", words: 99 }]))).toBe("- They heard all of t1.1 after all.\n");
    expect(await grows(() => store.applyEvents(boardId, [{ type: "heard", sayId: "t9.9", words: 0 }]))).toBe("");
  });

  it("counts characters in a script without spaces", async () => {
    await store.saveItem(boardId, item(2, { type: "say", text: "水往盐多的地方走。", at: null, face: "attentive" }, "t2.1"));
    expect(await grows(() => store.applyEvents(boardId, [{ type: "heard", sayId: "t2.1", words: 3 }]))).toBe('- They heard t2.1 only up to "水往盐".\n');
  });

  it("takes the lines of the turn before that the page said nothing about as not heard, when the student talked over him", async () => {
    await store.saveItem(boardId, item(1, { type: "say", text: "Second.", at: null, face: "attentive" }, "t1.2"));
    await store.saveItem(boardId, item(2, { type: "say", text: "Later.", at: null, face: "attentive" }, "t2.1"));
    await store.applyEvents(boardId, [{ type: "heard", sayId: "t1.1", words: "all" }]);
    expect(await grows(() => store.unheardBefore(boardId, 2))).toBe("- They didn't hear t1.2 at all: \"Second.\"\n");
    expect((await store.saidOn(boardId)).map((s) => s.heard)).toEqual(["all", 0, null]);
  });

  it("switches the layout when they press it", async () => {
    expect(await grows(() => store.applyEvents(boardId, [{ type: "pressed", button: "half", id: null }]))).toBe("- The student switched the board to half, with the slide in view beside it.\n");
    expect((await store.getBoard(boardId)).layout).toBe("half");
  });
});

describe("closing", () => {
  it("gives the session path one line for what was done since it was opened, once", async () => {
    await store.nextTurn(boardId);
    await store.saveItem(boardId, item(1, { type: "say", text: "Here it is.", at: null, face: "attentive" }, "t1.1"));
    await store.saveItem(boardId, item(1, { type: "write", id: "h1", kind: "heading", place: cell(1, 1), text: "Osmosis in one line" }));
    await store.saveItem(boardId, item(1, { type: "widget", id: "w1", place: next(6, 8), widget: { kind: "quiz", title: "Check yourself", data: {} } }));
    const before = await p2();
    await store.applyEvents(boardId, [{ type: "pressed", button: "return", id: null }]);
    const line = (await p2()).slice(before.length);
    expect(line).toBe('- On slide 1 the student worked on a board, "Why the membrane lets water through" (turn 1). On it: "Osmosis in one line", a quiz "Check yourself"\n');
    expect(await readLog(boardId)).toMatch(/- The student pressed "back to the slide"\.\n- Closed after turn 1: back to the slide\.\n$/);
    expect(lastClosed(await readLog(boardId))).toBe(1);

    // Pressed again, or his own return after it: nothing new happened, so nothing more is written.
    const log = await readLog(boardId);
    await store.closeBoard(boardId);
    expect(await p2()).toBe(before + line);
    expect(await readLog(boardId)).toBe(log);

    // Opened again: only what is new goes on the path.
    await store.nextTurn(boardId);
    await store.nextTurn(boardId);
    await store.saveItem(boardId, item(3, { type: "say", text: "Only talk this time.", at: null, face: "attentive" }, "t3.1"));
    await store.saveItem(boardId, item(3, { type: "return" }));
    expect((await p2()).slice((before + line).length)).toBe('- On slide 1 the student worked on a board, "Why the membrane lets water through" (turns 2 to 3). Said: "Only talk this time."\n');
    expect(lastClosed(await readLog(boardId))).toBe(3);
  });

  it("names the parts on the path, its headings and widgets, without the markup", async () => {
    await store.nextTurn(boardId);
    await store.saveItem(boardId, item(1, { type: "write", id: "t1", kind: "text", place: next(), text: "**salt** stays, $H_2O$ moves" }));
    const before = await p2();
    await store.closeBoard(boardId);
    expect((await p2()).slice(before.length)).toMatch(/\(turn 1\)\. On it: "salt stays, H_2O moves"\n$/);

    await store.nextTurn(boardId);
    await store.saveItem(boardId, item(2, { type: "write", id: "h1", kind: "heading", place: cell(1, 1), text: "**Where** it goes" }));
    await store.saveItem(boardId, item(2, { type: "write", id: "t2", kind: "text", place: next(), text: "a detail" }));
    const again = await p2();
    await store.closeBoard(boardId);
    expect((await p2()).slice(again.length)).toMatch(/\(turn 2\)\. On it: "Where it goes"\n$/);
  });

  it("writes nothing on the path when nothing was done", async () => {
    const before = await p2();
    await store.nextTurn(boardId);
    await store.closeBoard(boardId);
    expect(await p2()).toBe(before);
  });
});

describe("the act board", () => {
  it("opens a new board on the slide, or one of this session's, and only one for each answer", async () => {
    const opens = store.opensBoard(sessionId, nodeId);
    const made = (await opens({ board: "new", layout: "half", topic: "How water crosses" }))!;
    expect(await store.getBoard(made)).toMatchObject({ sessionId, nodeId, title: "How water crosses", layout: "half" });
    expect(await opens({ board: "new", layout: "full", topic: "Another" })).toBeNull();
    expect(await store.opensBoard(sessionId, nodeId)({ board: ` ${boardId} `, layout: "half", topic: "Again" })).toBe(boardId);
    expect((await store.getBoard(boardId)).layout).toBe("half");
    expect(await store.opensBoard(sessionId, nodeId)({ board: "b_nothere", layout: "full", topic: "x" })).toBeNull();
  });

  it("never opens another session's board", async () => {
    const other = await lib.createSession("bio");
    expect(await store.opensBoard(other.id, other.nodes[0].id)({ board: boardId, layout: "full", topic: "x" })).toBeNull();
  });
});
