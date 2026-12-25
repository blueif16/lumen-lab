// A job thread with a scripted model: the job item and the thing it makes, the board_jobs row, progress as the widget is
// written, its system prompt (the board turn's, byte for byte), a retry on a failed check, a change and a repair in the
// thread that made it, three at once on a board, and the log lines he gets.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardTurn, JobStreamEvent, StreamItem } from "../../lib/board/types";
import { biology } from "../orchestrator/courses";
import { fake, tick } from "../orchestrator/fake-model";
import type { CallOptions } from "../../lib/fireworks";
import { cell, job, next, reply, say, write } from "../brain/items";
import { both, cards, fixed, gate, isJob, isRepair, jobOf, lab, quiz, spec, until } from "./helpers";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-jobs-"));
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
const { db, boardJobs } = await import("../../lib/db");
const { startTurn, timing, BOARD_SCHEMA } = await import("../../lib/agents/board");
const { forgetServices, modelAway } = await import("../../lib/service");
const { PARTS, finishing, finishWidget, startJob, jobSchema, jobTiming, writeRound, JOB_FAILED, NO_JOB, NOT_A_JOB, NOTHING_TO_REPAIR } = await import("../../lib/agents/board-job");
const { runsSettled } = await import("../../lib/jobs/run");
const { takeLease } = await import("../../lib/db/shared");
const { runImageJob } = await import("../../lib/images/job");
const { boardSystem, getBoardMd } = await import("../../lib/prompts/board");
const { BOARD_ITEMS, WIDGET_KINDS } = await import("../../lib/board/types");

let sessionId = "", boardId = "";
const turn = (text: string | null, over: Partial<BoardTurn["input"]> = {}, events: BoardTurn["events"] = []): BoardTurn =>
  ({ input: { source: "typed", text, ...over }, events });
async function runTurn(t: BoardTurn) {
  const items: StreamItem[] = [];
  const types: string[] = [];
  await (await startTurn(boardId, t, (e) => { types.push(e.type); if (e.type === "item") items.push(e.item); })).finished;
  return { items, types };
}
async function runJob(id: string, ask: { brief?: string; error?: string }) {
  const seen: JobStreamEvent[] = [];
  await (await startJob(boardId, id, ask))((e) => seen.push(e));
  return seen;
}
const briefOf = async (id: string) => (await store.jobOn(boardId, id))!.brief;
const jobCalls = (id?: string) => fake.of("board").filter((c) => isJob(c) && (!id || jobOf(c) === id));
const silent = () => vi.spyOn(console, "error").mockImplementation(() => {});

beforeAll(async () => {
  await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
  jobTiming.pollMs = 5;
});
beforeEach(async () => {
  vi.restoreAllMocks();
  fake.reset();
  const s = await lib.createSession("bio");
  await lib.warmedUp(s.id);
  sessionId = s.id;
  boardId = (await store.createBoard({ sessionId, nodeId: s.nodes[0].id, title: "How water crosses" })).id;
  fake.calls = [];
});

describe("the job item", () => {
  it("is his next to the widget he writes himself: which one is the instructions' to say, not the code's", () => {
    expect(BOARD_ITEMS).toContain("job");
    expect(BOARD_ITEMS).toContain("widget");
    const text = JSON.stringify(BOARD_SCHEMA);
    expect(text).toContain('"brief"');
    expect(text).toContain('"widget"');
  });

  it("reserves its place as a widget that is building, with an empty data until the job writes it", async () => {
    fake.script.board = () => reply(say("I'll put up a lab."), job("lab1", "Chunks", "lab", "A slider for the chunk length.", next(7, null)), say("Meanwhile, a question."));
    const { items } = await runTurn(turn("show me with a lab"));
    expect(items.map((i) => i.type)).toEqual(["say", "job", "say"]);
    expect(items[1]).toMatchObject({ type: "job", id: "lab1", place: next(7, 8), seq: 2 });
    expect(await store.thingOn(boardId, "lab1")).toEqual({
      id: "lab1", turn: 1, rect: null, status: "building", error: null,
      item: { type: "widget", id: "lab1", place: next(7, 8), widget: { kind: "lab", title: "Chunks", data: {} } },
      job: { state: "waiting", stage: null, attempts: 0 },
    });
    expect((await store.boardView(boardId)).things[0].job).toEqual({ state: "waiting", stage: null, attempts: 0 });
    expect(await readLog(boardId)).toContain('- You asked for lab1, a lab "Chunks", next, 7 wide and 8 tall: "A slider for the chunk length."\n');
    expect(await readLog(boardId)).toContain("- lab1: a widget needs a height, so it got 8 rows.\n");
    expect(await store.jobOn(boardId, "lab1")).toMatchObject({ kind: "lab", title: "Chunks", brief: "A slider for the chunk length.", turn: 1, state: "waiting", thread: [], written: null });
  });

  it("can't be saved before its job has written it", async () => {
    fake.script.board = () => reply(say("Here."), job("q1", "Check", "quiz"), { type: "save", id: "q1" });
    const { items } = await runTurn(turn("quiz me"));
    expect(items.map((i) => i.type)).toEqual(["say", "job"]);
    expect(await readLog(boardId)).toContain("- Not carried out: save q1: its job hasn't written it yet\n");
  });
});

describe("a job", () => {
  beforeEach(async () => {
    fake.script.board = both(() => reply(say("I'll put up a lab."), job("lab1", "Chunks", "lab", "A slider for the chunk length.", cell(1, 3, 7, 9))), () => lab());
    await runTurn(turn("show me with a lab"));
  });

  it("writes the widget in one call, with its progress as it comes: the title, the controls, then drawing", async () => {
    const seen = await runJob("lab1", { brief: await briefOf("lab1") });
    // The page follows the job's row, which says "waiting" until the run has its place.
    const progress = seen.flatMap((e) => (e.type === "progress" && e.job.state === "writing" ? [[e.job.state, e.job.stage, e.title ?? null, e.controls ?? null]] : []));
    expect(progress).toEqual([
      ["writing", null, null, null],
      ["writing", "title", "Chunks and the arm", null],
      ["writing", "controls", "Chunks and the arm", ["Chunk length"]],
      ["writing", "controls", "Chunks and the arm", ["Chunk length", "Run"]],
      ["writing", "drawing", "Chunks and the arm", ["Chunk length", "Run"]],
    ]);
    expect(seen.slice(-2)).toEqual([{ type: "widget", id: "lab1", widget: spec(lab()) }, { type: "done", id: "lab1" }]);
    expect(jobCalls()).toHaveLength(1);
    expect(await store.thingOn(boardId, "lab1")).toMatchObject({ status: "building", item: { widget: spec(lab()) }, job: { state: "ready", stage: null, attempts: 1 } });
    expect(await readLog(boardId)).toMatch(/- lab1 is done: a lab "Chunks and the arm"; controls: slider "Chunk length" \(h\) and button "Run" \(go\); it shows "Time waiting"\.\n$/);
  });

  it("that never gets a word tells the service so, like a turn: he is known to be away while nobody may ask again", async () => {
    silent();
    fake.script.board = (o: CallOptions) => new Promise<string>((_, reject) => o.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
    await takeLease("service:model:ask", 20_000, "somebody else");
    timing.firstWordMs = 30;
    try {
      expect(await modelAway()).toBeNull();
      expect((await runJob("lab1", { brief: await briefOf("lab1") })).at(-1)?.type).toBe("done");
      expect(await modelAway()).toBe("unreachable");
    } finally {
      timing.firstWordMs = 8_000;
      forgetServices();
    }
  });

  it("names the parts of every kind as they come, and gives away nothing they are to work out", async () => {
    const labels = (kind: keyof typeof PARTS, ...parts: unknown[]) => parts.map((p) => PARTS[kind]!.label(p as Record<string, unknown>));
    expect(labels("flashcards", { front: "The {{yeast}} makes bread rise." }, { front: "Why?" })).toEqual(["The ___ makes bread rise.", "Why?"]);
    expect(labels("timeline", { name: "Lift-off", at: "1969" })).toEqual(["Lift-off"]);
    expect(labels("concepts", { name: "Yeast" }, { name: "Gas", not: { Steam: "no" } })).toEqual(["Yeast", null]);
    expect(labels("steps", { line: "$2x = 6$" }, { do: "Halve it", line: "$x = [[3]]$" }, { do: "Halve it", line: "$x = 3$", wrong: [{ do: "Double it", why: "no" }] })).toEqual([null, "Halve it", null]);
    expect(Object.keys(PARTS).sort()).toEqual(WIDGET_KINDS.filter((k) => k !== "image").toSorted());
    fake.script.board = both(() => reply(say("A deck."), job("c1", "Words", "flashcards")), () => JSON.stringify({ kind: "flashcards", title: "Words", data: { cards: [{ front: "The {{yeast}} makes bread rise." }, { front: "chunk", back: "x" }] } }));
    await runTurn(turn("cards"));
    await runJob("c1", { brief: await briefOf("c1") });
    // As the job's row has them: the page may miss a step that comes and goes between two looks at it.
    const [row] = await db.select().from(boardJobs).where(and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, "c1")));
    expect(row.parts?.controls).toEqual(["The ___ makes bread rise.", "chunk"]);
  });

  it("is one call of the role board, on the session's cache key, with the board's prompt and its own message", async () => {
    await runJob("lab1", { brief: await briefOf("lab1") });
    const [call] = jobCalls();
    const session = await lib.getSession(sessionId);
    expect(call).toMatchObject({ role: "board", affinityKey: lib.affinityKey(session), schema: jobSchema("lab"), nodeKey: `${boardId}/lab1#1` });
    expect(JSON.stringify(call.schema)).toContain('"enum":["lab"]');
    expect(call.user.split("\n")[0]).toBe("ROLE: board");
    expect(call.user).toContain("write the widget lab1 now, the lab your brief below asks for");
    expect(call.user).toContain("It gets 7 columns by 9 rows of the board: about 700 by 360 board pixels");
    expect(call.user).toContain('Its title was "Chunks".');
    expect(call.user).toContain("The brief: A slider for the chunk length.");
    // A lab's job is told how to make it 3D, and which assets this student can use: the brief decides.
    expect(call.user).toContain("Make this lab 3D only if the brief asks for 3D.");
    expect(call.user).toContain("### lab, 3D");
    expect(call.user).toMatch(/Assets you can use \(a model by its name in `explore`, or any of them in `assets` for a script\)\..*\n- `\w/);
    expect(call.system).not.toContain("A slider for the chunk length.\n- Turn"); // nothing after the log
  });

  it("keeps its thread and what rebuilds its system prompt in board_jobs", async () => {
    await runJob("lab1", { brief: await briefOf("lab1") });
    const row = (await store.jobOn(boardId, "lab1"))!;
    const [call] = jobCalls();
    expect(row.thread).toEqual([{ role: "user", content: call.user }, { role: "assistant", content: lab() }]);
    expect(row).toMatchObject({ state: "ready", written: "A slider for the chunk length.", calls: 1, attempts: 1, repairs: 0, runner: null, error: null });
    const session = await lib.getSession(sessionId);
    expect(row.packVersion).toBe(session.packVersion);
    expect(boardSystem(await lib.systemFor({ ...session, p2: session.p2.slice(0, row.pathLength!) }), (await readLog(boardId)).slice(0, row.logLength!))).toBe(call.system);
  });

  it("asks once more with what the check found, and says so in the log when that fails too", async () => {
    silent();
    fake.script.board = (o) => (isJob(o) ? lab("Broken", { broken: true }) : reply(say("x")));
    const seen = await runJob("lab1", { brief: await briefOf("lab1") });
    const calls = jobCalls();
    expect(calls).toHaveLength(2);
    expect(calls[1].user.startsWith(calls[0].user)).toBe(true);
    expect(calls[1].user.slice(calls[0].user.length)).toBe(`\n\nYour reply was:\n${lab("Broken", { broken: true })}\n\nIt didn't pass the check: data.broken: no such field\n\nWrite the whole widget again with these fixed.`);
    expect(seen.filter((e) => e.type === "progress" && e.job.state === "writing" && e.job.stage === null).map((e) => (e as { job: { attempts: number } }).job.attempts)).toEqual([1, 2]);
    expect(seen.slice(-2)).toEqual([
      { type: "failed", id: "lab1", error: "it couldn't write the widget in two tries: data.broken: no such field" },
      { type: "done", id: "lab1" },
    ]);
    expect(await store.thingOn(boardId, "lab1")).toMatchObject({ status: "failed", job: { state: "failed" } });
    expect(await readLog(boardId)).toMatch(/- The job for lab1 failed: it couldn't write the widget in two tries: data\.broken: no such field\n$/);
  });

  it("passes on the second try when the first broke the check", async () => {
    fake.script.board = (o) => (isJob(o) ? (jobCalls().length === 1 ? lab("x", { broken: true }) : lab()) : reply(say("x")));
    const seen = await runJob("lab1", { brief: await briefOf("lab1") });
    expect(seen.at(-2)).toMatchObject({ type: "widget" });
    expect(await store.jobOn(boardId, "lab1")).toMatchObject({ state: "ready", attempts: 2, calls: 2, error: null });
    expect((await store.jobOn(boardId, "lab1"))!.thread.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });

  it("asks again after a reply that isn't whole JSON, without quoting it", async () => {
    silent();
    fake.script.board = (o) => (isJob(o) ? (jobCalls().length === 1 ? lab().slice(0, 50) : lab()) : reply(say("x")));
    await runJob("lab1", { brief: await briefOf("lab1") });
    const calls = jobCalls();
    expect(calls[1].user.slice(calls[0].user.length)).toMatch(/^\n\nYour reply broke off before its end: it isn't whole JSON\n\n/);
  });

  it("is finished and saved when the page has gone", async () => {
    await (await startJob(boardId, "lab1", { brief: await briefOf("lab1") }))(() => { throw new Error("closed"); });
    // The page stopped following at once; the run goes on without it.
    await runsSettled();
    expect(await store.thingOn(boardId, "lab1")).toMatchObject({ item: { widget: { title: "Chunks and the arm" } }, job: { state: "ready" } });
  });

  it("is refused for a thing that isn't a job's, and a repair before there is a widget", async () => {
    fake.script.board = () => reply(say("x"), write("f1", "text"));
    await runTurn(turn("go"));
    await expect(startJob(boardId, "f1", { brief: "x" })).rejects.toThrow(NO_JOB);
    await expect(startJob(boardId, "nothere", { brief: "x" })).rejects.toThrow(NO_JOB);
    await expect(startJob(boardId, "lab1", { error: "x is not defined" })).rejects.toThrow(NOTHING_TO_REPAIR);
  });

  it("drops what it wrote when the thing was taken off meanwhile", async () => {
    const held = gate();
    fake.script.board = both(() => reply(say("Off it goes."), { type: "remove", id: "lab1" }), async () => { await held.opened; return lab(); });
    const running = runJob("lab1", { brief: await briefOf("lab1") });
    await until(() => jobCalls().length === 1);
    await runTurn(turn("take it off"));
    held.open();
    const seen = await running;
    expect(seen.slice(-2)).toEqual([{ type: "failed", id: "lab1", error: "lab1 is no longer on the board" }, { type: "done", id: "lab1" }]);
    expect(await store.thingOn(boardId, "lab1")).toBeUndefined();
    expect(await readLog(boardId)).not.toContain("lab1 is done");
  });
});

describe("between the check and the page", () => {
  beforeEach(async () => {
    fake.script.board = both(() => reply(say("A lab."), job("lab1", "Chunks", "lab", "A slider.")), () => lab());
    await runTurn(turn("show me"));
  });

  it("is one step that may take time, says it's drawing, and gives the widget the page gets", async () => {
    finishing.widget = async (id, spec, ctx, drawing) => {
      expect([id, ctx]).toEqual(["lab1", { sessionId, boardId }]);
      drawing();
      await tick(5);
      return { ...spec, title: "Made" };
    };
    try {
      const seen = await runJob("lab1", { brief: "A slider." });
      expect(seen.slice(-3)).toMatchObject([
        { type: "progress", id: "lab1", job: { state: "writing", stage: "drawing", attempts: 1 } },
        { type: "widget", id: "lab1", widget: { ...spec(lab()), title: "Made" } },
        { type: "done", id: "lab1" },
      ]);
      expect((await store.thingOn(boardId, "lab1"))!.item).toMatchObject({ widget: { title: "Made" } });
      expect((await store.jobOn(boardId, "lab1"))!.thread.at(-1)).toEqual({ role: "assistant", content: lab() });
    } finally {
      finishing.widget = finishWidget;
    }
  });

  it("that fails is a widget that couldn't be made, and he hears why", async () => {
    finishing.widget = async () => { throw new Error("no picture found"); };
    try {
      const seen = await runJob("lab1", { brief: "A slider." });
      expect(seen.slice(-2)).toEqual([{ type: "failed", id: "lab1", error: "it couldn't be made: no picture found" }, { type: "done", id: "lab1" }]);
      expect(await readLog(boardId)).toMatch(/- The job for lab1 failed: it couldn't be made: no picture found\n$/);
    } finally {
      finishing.widget = finishWidget;
    }
  });
});

describe("{}: make what is there", () => {
  it("writes a job's widget from his latest brief, for a page that came back", async () => {
    fake.script.board = both(() => reply(say("A lab."), job("lab1", "Chunks", "lab", "A slider.")), () => lab());
    await runTurn(turn("show me"));
    const seen = await runJob("lab1", {});
    expect(seen.at(-2)).toMatchObject({ type: "widget" });
    expect(jobCalls()[0].user).toContain("The brief: A slider.\n\nMake this lab 3D only if the brief asks for 3D.");
    expect(await runJob("lab1", {})).toEqual([{ type: "widget", id: "lab1", widget: spec(lab()) }, { type: "done", id: "lab1" }]);
    expect(jobCalls()).toHaveLength(1);
  });

  it("gives a widget he wrote himself as it is, through the same step a picture will be made in, and no job", async () => {
    fake.script.board = () => reply(say("A quiz."), { type: "widget", id: "q1", place: next(6, 8), widget: JSON.parse(quiz()) });
    await runTurn(turn("quiz me"));
    expect(await store.thingOn(boardId, "q1")).not.toHaveProperty("job");
    expect(await runJob("q1", {})).toEqual([{ type: "widget", id: "q1", widget: spec(quiz()) }, { type: "done", id: "q1" }]);
    await expect(startJob(boardId, "q1", { brief: "Harder." })).rejects.toThrow(NOT_A_JOB);
    await expect(startJob(boardId, "q1", { error: "x" })).rejects.toThrow(NOT_A_JOB);

    finishing.widget = async (_id, spec, _ctx, drawing) => { drawing(); return { ...spec, title: "Made" }; };
    try {
      const seen = await runJob("q1", {});
      expect(seen.map((e) => e.type)).toEqual(["progress", "widget", "done"]);
      expect(seen[0]).toMatchObject({ job: { stage: "drawing" }, title: "Check yourself" });
      expect((await store.thingOn(boardId, "q1"))!.item).toMatchObject({ widget: { title: "Made" } });
      finishing.widget = async () => { throw new Error("nothing found"); };
      expect((await runJob("q1", {})).slice(-2)).toEqual([{ type: "failed", id: "q1", error: "nothing found" }, { type: "done", id: "q1" }]);
      expect(await readLog(boardId)).toMatch(/- q1 couldn't be made: nothing found\n$/);
      expect(await store.thingOn(boardId, "q1")).toMatchObject({ status: "failed", error: "nothing found" });
    } finally {
      finishing.widget = finishWidget;
    }
    expect(jobCalls()).toHaveLength(0);
  });
});

describe("a picture", () => {
  const web = { kind: "image", title: "Marie Curie", data: { source: "web", query: "Marie Curie portrait", alt: "Marie Curie at her desk in her laboratory." } };
  // A web picture is made once it has the address it's shown from (lib/images/schema: no copy of ours, no licence).
  const made = { ...web, data: { ...web.data, url: "https://upload.wikimedia.org/wikipedia/commons/Curie.jpg", link: "https://commons.wikimedia.org/wiki/File:Curie.jpg" } };
  const asked: string[] = [];
  beforeEach(async () => {
    asked.length = 0;
    fake.script.board = () => reply(say("Here she is."), { type: "widget", id: "img1", place: next(4, 14), widget: web });
    await runTurn(turn("who was she?"));
  });
  afterEach(() => { finishing.image = runImageJob; });

  it("he wrote himself is made through the route, with the image job's progress, and saved before the page gets it", async () => {
    finishing.image = async (id, spec, ctx, send) => {
      asked.push(id);
      expect(ctx).toEqual({ sessionId, boardId });
      send({ type: "progress", id, job: { state: "writing", stage: "drawing", attempts: 1 }, title: spec.title });
      send({ type: "widget", id, widget: made as never });
      send({ type: "done", id });
      return made as never;
    };
    const seen = await runJob("img1", {});
    expect(seen).toEqual([
      { type: "progress", id: "img1", job: { state: "writing", stage: "drawing", attempts: 1 }, title: "Marie Curie" },
      { type: "widget", id: "img1", widget: made },
      { type: "done", id: "img1" },
    ]);
    expect(await store.thingOn(boardId, "img1")).toMatchObject({ status: "building", item: { widget: made } });
    // Made once: asked again, it is what's there.
    expect(await runJob("img1", {})).toEqual([{ type: "widget", id: "img1", widget: made }, { type: "done", id: "img1" }]);
    expect(asked).toEqual(["img1"]);
    expect(jobCalls()).toHaveLength(0);
  });

  it("that can't be made says why, to the page and in his log", async () => {
    finishing.image = async (id, _spec, _ctx, send) => {
      send({ type: "progress", id, job: { state: "writing", stage: "drawing", attempts: 1 } });
      send({ type: "failed", id, error: "No picture on the web matched \"Marie Curie portrait\"." });
      send({ type: "done", id });
      return null;
    };
    const seen = await runJob("img1", {});
    expect(seen.slice(-2)).toEqual([{ type: "failed", id: "img1", error: 'No picture on the web matched "Marie Curie portrait".' }, { type: "done", id: "img1" }]);
    expect(await readLog(boardId)).toMatch(/- img1 couldn't be made: No picture on the web matched "Marie Curie portrait"\.\n$/);
    expect(await store.thingOn(boardId, "img1")).toMatchObject({ status: "failed" });
  });

  it("is made by one run: a page that asks while it's being made follows that run", async () => {
    const held = gate();
    finishing.image = async (id, _spec, _ctx, send) => {
      asked.push(id);
      await held.opened;
      send({ type: "widget", id, widget: made as never });
      return made as never;
    };
    const first = runJob("img1", {});
    await until(() => asked.length === 1);
    const second = runJob("img1", {});
    held.open();
    expect((await second).slice(-2)).toEqual([{ type: "widget", id: "img1", widget: made }, { type: "done", id: "img1" }]);
    expect((await first).slice(-2)).toEqual([{ type: "widget", id: "img1", widget: made }, { type: "done", id: "img1" }]);
    expect(asked).toEqual(["img1"]);
  });

  it("whose run is over without the picture fails as one that couldn't be made", async () => {
    silent();
    // Another run holds the picture, and stops renewing its lease before it is made.
    await takeLease(`picture:${boardId}/img1`, 30, "dead");
    const seen = await runJob("img1", {});
    expect(seen.slice(-2)).toEqual([{ type: "failed", id: "img1", error: JOB_FAILED }, { type: "done", id: "img1" }]);
    expect(asked).toEqual([]);
    expect(await store.thingOn(boardId, "img1")).toMatchObject({ status: "failed", error: JOB_FAILED });
    expect(await readLog(boardId)).toMatch(/- img1 couldn't be made: it stopped before it was done\n$/);
  });
});

describe("its system prompt", () => {
  it("is the board turn's at the moment it starts, byte for byte", async () => {
    const held = gate();
    fake.script.board = both(() => reply(say("Here."), job("lab1", "Chunks", "lab", "A slider.")), async () => { await held.opened; return lab(); });
    await runTurn(turn("show me with a lab"));
    const running = runJob("lab1", { brief: "A slider." });
    await until(() => jobCalls().length === 1);
    // A turn that starts now, while the job is writing, reads the same log.
    fake.script.board = both(() => reply(say("And on.")), () => lab());
    const next = runTurn(turn("go on"));
    await until(() => fake.of("board").filter((c) => !isJob(c)).length === 2);
    held.open();
    await Promise.all([running, next]);
    const [first, second] = fake.of("board").filter((c) => !isJob(c));
    const [jobCall] = jobCalls();
    expect(Buffer.from(jobCall.system).equals(Buffer.from(second.system))).toBe(true);
    // And the turn that asked for it is its prefix: everything the job adds to it is that turn's own lines.
    expect(jobCall.system.startsWith(first.system)).toBe(true);
    expect(jobCall.system.slice(first.system.length)).toBe([
      '- Turn 1. The student typed: "show me with a lab".',
      '- You said (t1.1): "Here."',
      '- You asked for lab1, a lab "Chunks", next, 6 wide and 8 tall: "A slider."', "",
    ].join("\n"));
    expect(jobCall.system.startsWith(`${await lib.systemFor(await lib.getSession(sessionId))}\n\n# Board\n\n${getBoardMd()}`)).toBe(true);
  });
});

describe("a change", () => {
  it("goes on in the thread that made it, from the same system prompt, while the widget stays until the new one is in", async () => {
    fake.script.board = both(
      (_o, nth) => (nth === 0 ? reply(say("A quiz."), job("q1", "Check", "quiz", "Two questions on chunks."))
        : nth === 1 ? reply(say("And more."), write("f1", "a line"))
        : reply(say("Harder now."), job("q1", "Check", "quiz", "Make them harder."))),
      (_o, nth) => quiz(nth === 0 ? "Check" : "Harder"),
    );
    await runTurn(turn("quiz me"));
    await runJob("q1", { brief: await briefOf("q1") });
    await runTurn(turn("go on"));
    await runTurn(turn("make it harder"));
    expect(await store.thingOn(boardId, "q1")).toMatchObject({ status: "building", item: { widget: { title: "Check" } }, job: { state: "waiting" } });
    expect(await briefOf("q1")).toBe("Make them harder.");
    const seen = await runJob("q1", { brief: await briefOf("q1") });
    expect(seen.at(-2)).toMatchObject({ type: "widget", widget: { title: "Harder" } });
    const [one, two] = jobCalls("q1");
    expect(two.system).toBe(one.system);
    expect(two.system).not.toContain('- You wrote f1, a text, next, 6 wide: "a line"');
    expect(two.user).toBe(`${one.user}\n\nYour reply was:\n${quiz("Check")}\n\nChange q1: Make them harder.\n\nWrite the whole widget again, changed as asked, and keep what still fits.`);
    expect((await readLog(boardId)).match(/- q1 is done: /g)).toHaveLength(2);
  });

  it("of another kind, or over text, starts a thread of its own", async () => {
    fake.script.board = both(
      (_o, nth) => reply(say("x"), nth === 0 ? job("w1", "Check", "quiz") : job("w1", "Terms", "flashcards")),
      (_o, nth) => (nth === 0 ? quiz() : cards()),
    );
    await runTurn(turn("quiz me"));
    await runJob("w1", { brief: await briefOf("w1") });
    await runTurn(turn("cards instead"));
    expect(await store.thingOn(boardId, "w1")).toMatchObject({ item: { widget: { kind: "flashcards", data: {} } }, job: { state: "waiting" } });
    await runJob("w1", { brief: await briefOf("w1") });
    expect(jobCalls("w1")[1].user).not.toContain("Your reply was");

    fake.script.board = () => reply(say("Text now."), write("w1", "just words"));
    await runTurn(turn("words"));
    expect(await store.jobOn(boardId, "w1")).toBeUndefined();
    expect(await store.thingOn(boardId, "w1")).not.toHaveProperty("job");
  });

  it("with the brief the widget already came from writes nothing", async () => {
    fake.script.board = both(() => reply(say("x"), job("c1", "Terms", "flashcards", "The terms.")), () => cards());
    await runTurn(turn("cards"));
    await runJob("c1", { brief: "The terms." });
    const again = await runJob("c1", { brief: "The terms." });
    expect(again).toEqual([{ type: "widget", id: "c1", widget: spec(cards()) }, { type: "done", id: "c1" }]);
    expect(jobCalls()).toHaveLength(1);
  });
});

describe("a repair", () => {
  beforeEach(async () => {
    fake.script.board = both(() => reply(say("A lab."), job("lab1", "Chunks", "lab", "A slider.")), (o) => (isRepair(o) ? fixed(lab("Fixed")) : lab("First")));
    await runTurn(turn("show me"));
    await runJob("lab1", { brief: "A slider." });
  });

  it("rewrites the widget once in its thread, and he isn't told when it works", async () => {
    const before = await readLog(boardId);
    await store.applyEvents(boardId, [{ type: "widget", id: "lab1", state: "failed", error: "v.speed is undefined" }]);
    expect(await readLog(boardId)).toBe(before); // a job's widget that failed goes back to its job first
    const seen = await runJob("lab1", { error: "v.speed is undefined" });
    expect(seen.at(-2)).toMatchObject({ type: "widget", widget: { title: "Fixed" } });
    const [one, two] = jobCalls();
    expect(two.system).toBe(one.system);
    expect(two.user).toBe(`${one.user}\n\nYour reply was:\n${lab("First")}\n\nOn the page, lab1 failed: v.speed is undefined\n\nReply with \`cause\`, then \`widget\`. In \`cause\`, say what in what you wrote makes it fail: the error says where it broke, which is often not where the mistake is, so follow it back. In \`widget\`, write the whole widget again with that fixed, and keep everything else as it was.`);
    expect(two.schema).toEqual(jobSchema("lab", true));
    expect((await store.jobOn(boardId, "lab1"))!.thread.at(-1)).toEqual({ role: "assistant", content: fixed(lab("Fixed")) });
    expect(await store.jobOn(boardId, "lab1")).toMatchObject({ repairs: 1, state: "ready" });
    expect(await store.thingOn(boardId, "lab1")).toMatchObject({ status: "building", error: null });
    expect(await readLog(boardId)).toBe(before);
    await store.applyEvents(boardId, [{ type: "widget", id: "lab1", state: "ready", error: null }]);
    // The ready line, and what it offers him (lane interface).
    expect((await readLog(boardId)).slice(before.length)).toBe("- lab1 is ready to use.\n- In lab1 you can read h, go, wait; set h; call go.\n");
  });

  it("that fails too ends in a line for him, and there is no second one", async () => {
    await runJob("lab1", { error: "v.speed is undefined" });
    const before = await readLog(boardId);
    const seen = await runJob("lab1", { error: "t is not defined" });
    expect(jobCalls()).toHaveLength(2);
    expect(seen).toEqual([{ type: "failed", id: "lab1", error: "t is not defined" }, { type: "done", id: "lab1" }]);
    expect((await readLog(boardId)).slice(before.length)).toBe("- lab1 failed on the page (t is not defined), and so did its rewrite.\n");
    expect(await store.thingOn(boardId, "lab1")).toMatchObject({ status: "failed", error: "t is not defined (and again after a rewrite)", job: { state: "failed" } });
  });

  it("whose rewrite doesn't pass the check says so", async () => {
    silent();
    fake.script.board = (o) => (isJob(o) ? fixed(lab("Still broken", { broken: true })) : reply(say("x")));
    await runJob("lab1", { error: "v.speed is undefined" });
    expect(await readLog(boardId)).toMatch(/- lab1 failed on the page \(v\.speed is undefined\), and its rewrite didn't work either: widget\.data\.broken: no such field\.\n$/);
  });

  it("asks once more when it gives no cause", async () => {
    let n = 0;
    fake.script.board = (o) => (isJob(o) ? (n++ === 0 ? JSON.stringify({ cause: " ", widget: JSON.parse(lab("Fixed")) }) : fixed(lab("Fixed"))) : reply(say("x")));
    const seen = await runJob("lab1", { error: "v.speed is undefined" });
    expect(seen.at(-2)).toMatchObject({ type: "widget", widget: { title: "Fixed" } });
    expect(jobCalls().at(-1)!.user).toContain("It didn't pass the check: cause: say what in what you wrote made it fail");
  });

  it("starts again from a new brief, which may be repaired once more", async () => {
    await runJob("lab1", { error: "v.speed is undefined" });
    fake.script.board = both(() => reply(say("Again."), job("lab1", "Chunks", "lab", "Two sliders.")), (o) => (isRepair(o) ? fixed(lab("New, fixed")) : lab("New")));
    await runTurn(turn("change it"));
    await runJob("lab1", { brief: "Two sliders." });
    expect(await store.jobOn(boardId, "lab1")).toMatchObject({ repairs: 0, written: "Two sliders." });
    await runJob("lab1", { error: "oops" });
    expect(await store.jobOn(boardId, "lab1")).toMatchObject({ repairs: 1, state: "ready" });
  });
});

describe("jobs on one board", () => {
  const four = () => reply(say("Four at once."), ...["a", "b", "c", "d"].map((id) => job(id, `Cards ${id}`, "flashcards", `Cards ${id}.`)));

  it("write three at once, and a fourth waits until one is done, counted in the database", async () => {
    const gates = new Map(["a", "b", "c", "d"].map((id) => [id, gate()]));
    fake.script.board = both(four, async (o) => { await gates.get(jobOf(o))!.opened; return cards(`Cards ${jobOf(o)}`); });
    await runTurn(turn("lots"));
    fake.peak = 0; // the session's warm-up tries several keys at once
    const seen = new Map<string, JobStreamEvent[]>();
    const runs = ["a", "b", "c", "d"].map(async (id) => {
      seen.set(id, []);
      return (await startJob(boardId, id, { brief: `Cards ${id}.` }))((e) => seen.get(id)!.push(e));
    });
    await until(() => jobCalls().length === 3 && seen.get("d")!.length > 0);
    await tick(30); // and the fourth stays waiting
    expect(jobCalls().map(jobOf).sort()).toEqual(["a", "b", "c"]);
    expect(fake.peak).toBe(3);
    expect(seen.get("d")).toEqual([{ type: "progress", id: "d", job: { state: "waiting", stage: null, attempts: 0 } }]);
    expect((await store.thingOn(boardId, "d"))!.job).toEqual({ state: "waiting", stage: null, attempts: 0 });
    expect((await db.select().from(boardJobs)).filter((r) => r.boardId === boardId && r.state === "writing")).toHaveLength(3);
    gates.get("b")!.open();
    await until(() => jobCalls().length === 4);
    expect(jobCalls().map(jobOf)).toContain("d");
    await until(() => (seen.get("d")!.at(-1) as { job?: { state: string } }).job?.state === "writing");
    for (const g of gates.values()) g.open();
    await Promise.all(runs);
    expect([...seen.values()].map((s) => s.at(-1))).toEqual(["a", "b", "c", "d"].map((id) => ({ type: "done", id })));
    expect(fake.peak).toBe(3);
  });

  it("don't count one whose run has stopped touching it", async () => {
    fake.script.board = both(four, () => cards());
    await runTurn(turn("lots"));
    // Three runs that died while writing, long ago.
    for (const id of ["a", "b", "c"]) await db.update(boardJobs).set({ state: "writing", runner: "gone", updatedAt: 1 }).where(and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, id)));
    const seen = await runJob("d", { brief: "Cards d." });
    expect(seen.at(-2)).toMatchObject({ type: "widget" });
  });

  it("answer a second request for the same brief with what the first writes, without a call of its own", async () => {
    const held = gate();
    fake.script.board = both(() => reply(say("x"), job("c1", "Terms", "flashcards", "The terms.")), async () => { await held.opened; return cards(); });
    await runTurn(turn("cards"));
    const first = runJob("c1", { brief: "The terms." });
    await until(() => jobCalls().length === 1);
    const second = runJob("c1", { brief: "The terms." });
    held.open();
    const [a, b] = await Promise.all([first, second]);
    expect(jobCalls()).toHaveLength(1);
    expect(b.slice(-2)).toEqual(a.slice(-2));
  });
});

describe("its run", () => {
  const brief = "A slider for the chunk length.";
  const at = () => and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, "lab1"));
  beforeEach(async () => {
    fake.script.board = both(() => reply(say("A lab."), job("lab1", "Chunks", "lab", brief)), () => lab());
    await runTurn(turn("show me"));
  });

  it("is a round tried again after a crash with the same thread, not the run's message twice", async () => {
    silent();
    await db.update(boardJobs).set({ runner: "r1", state: "waiting", written: brief, queuedAt: Date.now(), updatedAt: Date.now() }).where(at());
    const r = { boardId, id: "lab1", runner: "r1" };
    // The model is busy after the run's message was saved: the step throws, for the World to try it again.
    fake.script.board = () => Object.assign(new Error("busy"), { status: 503 });
    await expect(writeRound(r, { brief }, 1, 0)).rejects.toThrow("the model answered 503");
    expect((await store.jobOn(boardId, "lab1"))!.thread).toHaveLength(1);
    fake.script.board = () => lab();
    expect(await writeRound(r, { brief }, 1, 0)).toEqual({ next: "end" });
    const [first, again] = jobCalls();
    expect(again.user).toBe(first.user);
    expect((await store.jobOn(boardId, "lab1"))!.thread.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(await store.jobOn(boardId, "lab1")).toMatchObject({ state: "ready", runner: null, calls: 2 });
  });

  it("that breaks down for good leaves the job failed, and he hears it stopped", async () => {
    silent();
    fake.script.board = (o) => (isJob(o) ? Object.assign(new Error("busy"), { status: 503 }) : reply(say("x")));
    const seen = await runJob("lab1", { brief });
    expect(seen.slice(-2)).toEqual([{ type: "failed", id: "lab1", error: JOB_FAILED }, { type: "done", id: "lab1" }]);
    expect(await store.jobOn(boardId, "lab1")).toMatchObject({ state: "failed", runner: null, error: JOB_FAILED });
    expect(await readLog(boardId)).toMatch(/- The job for lab1 failed: it stopped before it was done\n$/);
  });

  it("that is over without touching the job again is found by the page that follows it, which marks the job failed", async () => {
    silent();
    // A run that holds the job and is gone: the World knows no such run any more.
    await db.update(boardJobs).set({ runner: "dead", runId: "inline_dead", state: "writing", written: brief, updatedAt: Date.now() }).where(at());
    const before = { ...store.jobLeases }, checkMs = jobTiming.checkMs;
    store.jobLeases.writingMs = 50;
    jobTiming.checkMs = 0;
    try {
      const seen = await runJob("lab1", { brief });
      expect(seen.slice(-2)).toEqual([{ type: "failed", id: "lab1", error: JOB_FAILED }, { type: "done", id: "lab1" }]);
      expect(jobCalls()).toHaveLength(0);
      expect(await store.jobOn(boardId, "lab1")).toMatchObject({ state: "failed", runner: null });
      expect(await readLog(boardId)).toMatch(/- The job for lab1 failed: it stopped before it was done\n$/);
      // Asked again, a new run writes it.
      expect((await runJob("lab1", { brief })).at(-2)).toMatchObject({ type: "widget" });
    } finally {
      Object.assign(store.jobLeases, before);
      jobTiming.checkMs = checkMs;
    }
  });

  it("is followed for followMs at most, and then the stream ends without done, for the page to ask again", async () => {
    const held = gate();
    fake.script.board = both(() => reply(say("x")), async () => { await held.opened; return lab(); });
    const followMs = jobTiming.followMs;
    jobTiming.followMs = 50;
    try {
      const first = await runJob("lab1", { brief });
      expect(first.map((e) => e.type)).not.toContain("done");
      jobTiming.followMs = followMs;
      const again = runJob("lab1", {});
      held.open();
      expect((await again).slice(-2)).toEqual([{ type: "widget", id: "lab1", widget: spec(lab()) }, { type: "done", id: "lab1" }]);
      expect(jobCalls()).toHaveLength(1);
    } finally {
      jobTiming.followMs = followMs;
      held.open();
    }
  });
});

describe("turns a job or a mark starts", () => {
  it("say what started them", async () => {
    fake.script.board = () => reply(say("Here it is."));
    await runTurn(turn("lab1", { source: "job" }));
    expect(await readLog(boardId)).toContain("- Turn 1. A widget you asked for is done: lab1.\n");
    expect(fake.of("board")[0].user).toContain('A widget you asked for is done: "lab1"');
  });

  it("may stay quiet for a mark, but not for anything else", async () => {
    silent();
    fake.script.board = () => reply();
    const mark = await runTurn(turn("the ball landed 12 m away", { source: "mark" }));
    expect(mark.types).toEqual(["accepted", "done"]);
    expect(fake.of("board")).toHaveLength(1);
    const typed = await runTurn(turn("hello"));
    expect(typed.types).toEqual(["accepted", "error", "done"]);
    expect(fake.of("board")).toHaveLength(3);
  });
});
