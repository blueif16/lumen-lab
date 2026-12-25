// One turn on a board, with a scripted model: items checked as they close, a broken one rejected while the rest goes on,
// the prompt only growing at its end, turns waiting for the one before, and what they didn't hear.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardStreamEvent, BoardTurn, WrittenItem } from "../../lib/board/types";
import type { CallOptions } from "../../lib/fireworks";
import { biology } from "../orchestrator/courses";
import { fake, tick } from "../orchestrator/fake-model";
import { below, cell, job, next, reply, say, widget, write } from "./items";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-turn-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));
// The kit's own checks belong to lane widgets. Here a widget with `broken` in its data fails them, whatever the kit becomes.
vi.mock("../../lib/widgets", async (original) => {
  const real = await original<typeof import("../../lib/widgets")>();
  return {
    ...real,
    WIDGET_KIT_MD: "## Widget kit\n\n(kinds)",
    checkWidget: (value: unknown) => {
      const data = (value as { data?: Record<string, unknown> } | null)?.data;
      return data && "broken" in data ? { ok: false as const, issues: ["data.broken: no such field"] } : real.checkWidget(value);
    },
  };
});

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const store = await import("../../lib/board/store");
const { readLog } = await import("../../lib/board/log");
const { recordBoardAnswer } = await import("../../lib/recall/store");
const { ServiceError } = await import("../../lib/service");
const { BOARD_SCHEMA, readItem, startTurn, timing, TURN_FAILED } = await import("../../lib/agents/board");

let sessionId = "", boardId = "";
const turn = (text: string | null, over: Partial<BoardTurn["input"]> = {}, events: BoardTurn["events"] = []): BoardTurn =>
  ({ input: { source: "typed", text, ...over }, events });
async function run(t: BoardTurn, onEvent?: (e: BoardStreamEvent) => void) {
  const seen: BoardStreamEvent[] = [];
  const { finished } = await startTurn(boardId, t, (e) => { seen.push(e); onEvent?.(e); });
  await finished;
  return { seen, items: seen.flatMap((e) => (e.type === "item" ? [e.item] : [])), types: seen.map((e) => e.type) };
}
const silent = () => vi.spyOn(console, "error").mockImplementation(() => {});

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.restoreAllMocks();
  fake.reset();
  const s = await lib.createSession("bio");
  await lib.warmedUp(s.id);
  sessionId = s.id;
  boardId = (await store.createBoard({ sessionId, nodeId: s.nodes[0].id, title: "How water crosses" })).id;
  fake.calls = [];
});

describe("a turn", () => {
  it("hands over each item as it closes, numbered, with an id for every line he says", async () => {
    fake.script.board = () => reply(say("Two numbers decide it."), write("h1", "Osmosis", cell(1, 1), "heading"), say("This is the rule.", "h1"), write("f1", "a = b", below("h1"), "formula"));
    const { seen, items, types } = await run(turn(null, { source: "open", text: "How water crosses a membrane" }));
    expect(types).toEqual(["accepted", "item", "item", "item", "item", "done"]);
    expect(seen[0]).toEqual({ type: "accepted", turn: 1 });
    expect(items.map((i) => [i.type, i.seq, i.sayId])).toEqual([["say", 1, "t1.1"], ["write", 2, undefined], ["say", 3, "t1.2"], ["write", 4, undefined]]);
    expect(items[2]).toMatchObject({ at: "h1", turn: 1 });
    expect((await store.getBoard(boardId)).turns).toBe(1);
    expect((await store.thingsOn(boardId)).map((t) => t.id)).toEqual(["h1", "f1"]);
    expect((await store.saidOn(boardId)).map((s) => s.sayId)).toEqual(["t1.1", "t1.2"]);
  });

  it("rejects a broken item, says why, and goes on with the rest", async () => {
    silent();
    fake.script.board = () => reply(
      say("First."),
      write("f1", "", next()), // empty text
      { type: "write", id: "f2", kind: "text", text: "no place" },
      widget("w1", "Broken", { broken: true }),
      { type: "move", id: "nothere", place: next() },
      { type: "save", id: "f3" },
      write("f3", "kept", next()),
      { type: "save", id: "f3" },
      say("Last."),
    );
    const { seen, items } = await run(turn("go on"));
    expect(items.map((i) => i.seq)).toEqual([1, 2, 3, 4, 5]);
    // The widget the check refused isn't dropped: a job writes it again, from what he wrote and what was wrong. And any thing
    // on the board can be saved, text too: only the save of a thing that isn't there yet is turned down.
    expect(items.map((i) => i.type)).toEqual(["say", "job", "write", "save", "say"]);
    const job = items[1] as Extract<WrittenItem, { type: "job" }>;
    expect(job).toMatchObject({ id: "w1", kind: "flashcards", title: "Broken" });
    expect(job.brief).toMatch(/^He wrote this himself and the check refused it: data\.broken: no such field\./);
    expect(await readLog(boardId)).toContain("w1: it couldn't be used as you wrote it (data.broken: no such field), so a job is writing it again");
    const rejected = seen.flatMap((e) => (e.type === "item.rejected" ? [e.reason] : []));
    expect(rejected).toHaveLength(4);
    expect(rejected[0]).toMatch(/^write f1: text /);
    expect(rejected[1]).toMatch(/^write f2: place /);
    expect(rejected[2]).toBe("move nothere: there is no nothere on the board");
    expect(rejected[3]).toBe("save f3: there is no f3 on the board");
    expect(seen.every((e) => e.type !== "item.rejected" || e.turn === 1)).toBe(true);
    expect((await readLog(boardId)).match(/^- Not carried out: /gm)).toHaveLength(4);
  });

  it("makes a place the page can carry out, and tells him what changed", async () => {
    fake.script.board = () => reply(say("Here."), write("a", "x", below("ghost")), write("b", "y", cell(10, 2, 6)), widget("w", "Cards", undefined, next(6, null)), say("Look.", "nothing"));
    const { items } = await run(turn("show me"));
    expect(items[1]).toMatchObject({ place: next(6) });
    expect(items[2]).toMatchObject({ place: cell(10, 2, 3) });
    expect(items[3]).toMatchObject({ place: next(6, 8) });
    expect(items[4]).toMatchObject({ type: "say", at: null });
    const log = await readLog(boardId);
    expect(log).toContain("- a: its place was below ghost, which isn't on the board, so it went next.\n");
    expect(log).toContain("- b: 6 wide from column 10 runs off the board, so it is 3 wide.\n");
    expect(log).toContain("- w: a widget needs a height, so it got 8 rows.\n");
  });

  it("asks once more when nothing in the reply could be used, and says so when nothing came at all", async () => {
    silent();
    fake.script.board = (_o, nth) => (nth === 0 ? "not json at all" : reply(say("Now it works.")));
    const { items } = await run(turn("hello"));
    expect(fake.of("board")).toHaveLength(2);
    expect(items.map((i) => i.sayId)).toEqual(["t1.1"]);

    fake.script.board = () => new Error("down");
    const { types } = await run(turn("again"));
    expect(types).toEqual(["accepted", "error", "done"]);
    expect(await readLog(boardId)).toMatch(/- \(Turn 2 got no reply from you: it broke off before anything came\.\)\n$/);
  });

  it("asks again when a call hasn't written a word for too long", async () => {
    silent();
    timing.firstWordMs = 30;
    try {
      fake.script.board = (o: CallOptions, nth: number) => (nth === 0
        ? new Promise<string>((_, reject) => o.signal!.addEventListener("abort", () => reject(new Error("aborted"))))
        : reply(say("Here now.")));
      const { items } = await run(turn("hello"));
      expect(fake.of("board")).toHaveLength(2);
      expect(items.map((i) => i.sayId)).toEqual(["t1.1"]);
    } finally {
      timing.firstWordMs = 8_000;
    }
  });

  it("says with the error that the model is away, also when it only never answered, and nothing of it when the reply was no good", async () => {
    silent();
    const errorOf = async (t: BoardTurn) => (await run(t)).seen.find((e) => e.type === "error");
    fake.script.board = () => new ServiceError("model", "refused", 402, "402 the plan has ended", true);
    expect(await errorOf(turn("hello"))).toEqual({ type: "error", message: TURN_FAILED, away: "refused" });
    timing.firstWordMs = 30;
    try {
      fake.script.board = (o: CallOptions) => new Promise<string>((_, reject) => o.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
      expect(await errorOf(turn("and now?"))).toEqual({ type: "error", message: TURN_FAILED, away: "unreachable" });
    } finally {
      timing.firstWordMs = 8_000;
    }
    fake.script.board = () => "not json at all";
    expect(await errorOf(turn("again"))).toEqual({ type: "error", message: TURN_FAILED });
  });

  it("keeps what came of a reply that broke off", async () => {
    silent();
    fake.script.board = () => ({ text: reply(say("One."), say("Two.")).slice(0, -20), status: "truncated" });
    const { items, types } = await run(turn("go"));
    expect(items.map((i) => i.sayId)).toEqual(["t1.1"]);
    expect(types.at(-1)).toBe("done");
    expect(await readLog(boardId)).toMatch(/- \(Your reply to turn 1 broke off here\.\)\n$/);
  });

  it("is finished and saved when the page has gone", async () => {
    fake.script.board = () => reply(say("Still here."), write("f1", "kept"));
    await (await startTurn(boardId, turn("hi"), () => { throw new Error("closed"); })).finished;
    expect((await store.thingsOn(boardId)).map((t) => t.id)).toEqual(["f1"]);
  });
});

describe("the prompt", () => {
  it("is the session's, then the board's part, and from turn to turn it only grows at the end", async () => {
    fake.script.board = (_o, nth) => reply(say(`Turn ${nth + 1}.`), write(`f${nth + 1}`, `thing ${nth + 1}`));
    await run(turn(null, { source: "open", text: "Osmosis" }));
    await run(turn("why?", { source: "voice" }, [{ type: "placed", id: "f1", rect: { col: 1, row: 1, w: 6, h: 1 } }, { type: "heard", sayId: "t1.1", words: 1 }]));
    await run(turn("and then?"));
    const [one, two, three] = fake.of("board");
    const session = await lib.systemFor(await lib.getSession(sessionId));
    expect(one.system.startsWith(`${session}\n\n# Board\n\n`)).toBe(true);
    expect(one.system).toMatch(/## Widget kit\n\n\(kinds\)\n\n### image: a picture\n[^]*\n\n## On the board so far\n\n$/);
    expect(two.system.startsWith(one.system)).toBe(true);
    expect(three.system.startsWith(two.system)).toBe(true);
    expect(two.system.slice(one.system.length)).toBe([
      '- Turn 1. The board was opened for "Osmosis".',
      '- You said (t1.1): "Turn 1."',
      '- You wrote f1, a text, next, 6 wide: "thing 1"',
      "- f1 landed at columns 1–6, row 1.",
      '- They heard t1.1 only up to "Turn".', "",
    ].join("\n"));
    expect(three.system.slice(two.system.length)).toMatch(/^- Turn 2\. The student said out loud \(written down by a machine, so a word can be wrong\): "why\?"\.\n/);
    for (const c of [one, two, three]) {
      expect(c).toMatchObject({ role: "board", affinityKey: lib.affinityKey(await lib.getSession(sessionId)), schema: BOARD_SCHEMA });
      expect(c.user.split("\n")[0]).toBe("ROLE: board");
    }
  });

  it("asks for the shape of the items only, so the limits never cut a sentence", () => {
    const text = JSON.stringify(BOARD_SCHEMA);
    expect(text).toContain('"items"');
    expect(text).not.toMatch(/maxLength|minLength|pattern|oneOf|propertyNames|maximum/);
    expect(text).toContain('"enum":["next","below","right","cell"]');
  });

  it("tells him how they did in this course so far, after what's on the board", async () => {
    // A person of their own: what's recorded here is nobody else's.
    const own = await lib.createSession("bio", "v_boardlearner00");
    await lib.warmedUp(own.id);
    boardId = (await store.createBoard({ sessionId: own.id, nodeId: own.nodes[0].id, title: "How water crosses" })).id;
    fake.calls = [];
    fake.script.board = () => reply(say("One."));
    await run(turn("show me"));
    expect(fake.of("board")[0].user).not.toContain("How this student is doing");
    const options = [{ label: "To the salty side", right: true, reply: "Yes." }, { label: "To the sweet side", right: false, reply: "Look at the salt." }];
    await recordBoardAnswer(boardId, "q1", { question: { text: "Which way does the water go?", options }, picked: "To the sweet side", right: false, nth: 1, at: Date.now() });
    await run(turn("and now?"));
    const [first, second] = fake.of("board");
    expect(second.user).toMatch(/On the board now:\n[^]*\n\nHow this student is doing in this course[^]*To the sweet side[^]*\n\nSpeak and write in /);
    // What everybody's prompt has in common stays the same.
    expect(second.system.startsWith(first.system)).toBe(true);
    expect(second.system).not.toContain("To the sweet side");
  });

  it("tells him in a short user message what they did, what's selected and what's on the board", async () => {
    fake.script.board = () => reply(say("One."), write("f1", "the rule"), widget("w1", "Cards"));
    await run(turn("show me"));
    fake.script.board = () => reply(say("Two."));
    await run(turn("why this?", { cut: true }, [
      { type: "placed", id: "f1", rect: { col: 1, row: 1, w: 6, h: 2 } },
      { type: "selected", id: "f1", text: "the rule" },
    ]));
    const user = fake.of("board")[1].user;
    expect(user).toBe([
      "ROLE: board",
      'Board "How water crosses", opened from slide 1. Turn 2. Layout: full (the slide is out of view).',
      "",
      'The student typed: "why this?"',
      "They spoke while you were still talking, so they didn't hear the rest of what you were saying.",
      "",
      'Selected on the board: f1, the words "the rule"',
      "",
      "On the board now:",
      '- f1, text, columns 1–6, rows 1–2: "the rule"',
      '- w1, flashcards "Cards", next, 6 wide and 8 tall (not placed yet), still building. You can set card; call turn, forgot, hard, knew, stop, start_again',
      "",
      "Speak and write in the language of the student's words, also when the course is in another one.",
    ].join("\n"));
  });
});

describe("turns on one board", () => {
  it("wait for the one before, so the next prompt has everything it wrote", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    fake.script.board = async (_o: CallOptions, nth: number) => {
      if (nth === 0) await held;
      return reply(say(`Reply ${nth + 1}.`), write(`f${nth + 1}`, "x"));
    };
    const order: string[] = [];
    const first = await startTurn(boardId, turn("first"), (e) => order.push(`1:${e.type}`));
    await tick(5);
    const second = await startTurn(boardId, turn("second", { cut: true }), (e) => order.push(`2:${e.type}`));
    await tick(5);
    expect(fake.of("board")).toHaveLength(1);
    expect([first.turn, second.turn]).toEqual([1, 2]);
    expect(order).toContain("2:accepted");
    release();
    await Promise.all([first.finished, second.finished]);
    expect(order.indexOf("1:done")).toBeLessThan(order.indexOf("2:item"));
    expect(fake.of("board")[1].system).toContain('- You wrote f1, a text, next, 6 wide: "x"\n');
  });

  it("take what they didn't hear from the turn they talked over", async () => {
    fake.script.board = () => reply(say("One two three four."), say("Five six."), say("Seven."));
    await run(turn("first"));
    fake.script.board = () => reply(say("Answer."));
    await run(turn("stop, why?", { source: "voice", cut: true }, [
      { type: "heard", sayId: "t1.1", words: "all" },
      { type: "heard", sayId: "t1.2", words: 1 },
    ]));
    const added = fake.of("board")[1].system.slice(fake.of("board")[0].system.length);
    expect(added).toContain('- They heard t1.2 only up to "Five".\n');
    expect(added).toMatch(/- They didn't hear t1\.3 at all: "Seven\."\n$/);
    expect((await store.saidOn(boardId)).map((s) => s.heard)).toEqual(["all", 1, 0, null]);
  });

  it("close the board when he goes back to the slide", async () => {
    fake.script.board = () => reply(say("Back to the slide, then."), write("f1", "done"), { type: "return" });
    const { items } = await run(turn("I'm done"));
    expect(items.at(-1)).toMatchObject({ type: "return", seq: 3 });
    expect(await readLog(boardId)).toMatch(/- You went back to the slide\.\n- Closed after turn 1: back to the slide\.\n$/);
    expect((await lib.getSession(sessionId)).p2).toContain('the student worked on a board, "How water crosses" (turn 1). On it: "done"');
  });
});

describe("readItem", () => {
  it("passes a say that points at something that is there", async () => {
    fake.script.board = () => reply(say("x"), write("f1", "y"));
    await run(turn("x"));
    expect(await readItem(say("Here.", "f1"), boardId)).toEqual({ item: say("Here.", "f1"), changed: [] });
    expect(await readItem({ type: "dance" }, boardId)).toMatch(/^dance: /);
    expect(await readItem("just words", boardId)).toMatch(/^an item: /);
    const item = await readItem(widget("w2", "Cards"), boardId) as { item: WrittenItem };
    expect(item.item).toMatchObject({ type: "widget", widget: { kind: "flashcards", title: "Cards" } });
    // Step 2: a lab he hands to a job; it gets a height like any widget.
    const asked = await readItem(job("w3", "Chunks", "lab", "A slider.", next(6, null)), boardId) as { item: WrittenItem; changed: string[] };
    expect(asked.item).toMatchObject({ type: "job", kind: "lab", title: "Chunks", place: next(6, 8) });
    expect(asked.changed).toEqual(["w3: a widget needs a height, so it got 8 rows."]);
  });
});
