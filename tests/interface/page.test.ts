// The page's side of the two-way widget (lib/widgets/live.ts, lib/client/board-store.ts): the latest state of each widget,
// cut small for every turn; his set and call reaching the frame when his voice does; and a fired mark starting a turn of its
// own, which waits while he is speaking, folds several marks into one, and gives way to the student's own turn.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBoardStore, type BoardStore } from "../../lib/client/board-store";
import type { Line, PlayerVoice } from "../../lib/client/board-player";
import type { BoardStreamEvent, BoardTurn, BoardView, Place, StreamItem } from "../../lib/board/types";
import { createMarkTurns, createWidgetHub, markText, SNAPSHOT_LIMITS, type FiredMark, type FrameCommand } from "../../lib/widgets/live";

describe("the widget hub", () => {
  it("keeps the latest state of each widget, and gives it for the widgets on the board only, newest change first", () => {
    let t = 0;
    const hub = createWidgetHub(() => ++t);
    for (const id of ["a", "b", "gone"]) {
      hub.attach(id, { send: () => {} });
      hub.event(id, { type: "ready", offers: { state: ["x", "y"], actions: [], marks: [] } });
    }
    hub.event("a", { type: "state", values: { x: 1, y: 2 } });
    hub.event("b", { type: "state", values: { y: true, x: "on" } });
    hub.event("gone", { type: "state", values: { x: 9 } });
    hub.event("a", { type: "state", values: { x: 3 } });
    const snap = hub.snapshot(["a", "b"])!;
    expect(Object.keys(snap)).toEqual(["a", "b"]);
    // In the order the widget offered them.
    expect(snap).toEqual({ a: { x: 3, y: 2 }, b: { x: "on", y: true } });
    expect(hub.snapshot([])).toBeUndefined();
  });

  it("keeps the snapshot small: so many widgets, values each, short texts and rounded numbers", () => {
    const hub = createWidgetHub();
    const ids = Array.from({ length: 10 }, (_, i) => `w${i}`);
    for (const id of ids) {
      hub.attach(id, { send: () => {} });
      hub.event(id, { type: "ready", offers: { state: [], actions: [], marks: [] } });
      hub.event(id, { type: "state", values: Object.fromEntries(Array.from({ length: 30 }, (_, k) => [`s${k}`, k + 1 / 3])) });
    }
    hub.event("w0", { type: "state", values: { s0: "a".repeat(150) } });
    const snap = hub.snapshot(ids)!;
    expect(Object.keys(snap)).toHaveLength(SNAPSHOT_LIMITS.widgets);
    for (const values of Object.values(snap)) expect(Object.keys(values)).toHaveLength(SNAPSHOT_LIMITS.values);
    expect(snap.w0.s0).toHaveLength(SNAPSHOT_LIMITS.text);
    expect(snap.w0.s1).toBe(1.333);
    expect(JSON.stringify(snap).length).toBeLessThan(2500);
  });

  it("passes his set and call to the frame once it's ready, and starts from nothing when the frame is new", () => {
    const hub = createWidgetHub();
    const got: FrameCommand[] = [];
    hub.attach("lab1", { send: (c) => got.push(c) });
    hub.command({ type: "set", id: "lab1", values: { angle: 45 } });
    hub.command({ type: "call", id: "lab1", action: "fire" });
    expect(got).toEqual([]);
    hub.event("lab1", { type: "ready", offers: { state: ["angle"], actions: ["fire"], marks: [] } });
    expect(got).toEqual([{ type: "set", values: { angle: 45 } }, { type: "call", action: "fire" }]);
    hub.command({ type: "call", id: "lab1", action: "fire" });
    expect(got).toHaveLength(3);
    hub.event("lab1", { type: "state", values: { angle: 45 } });
    // Written again: a new frame, and the old state is gone.
    hub.attach("lab1", { send: (c) => got.push(c) });
    expect(hub.get("lab1")?.values).toEqual({});
  });

  it("hands on the marks its frames fire", () => {
    const hub = createWidgetHub();
    const fired: FiredMark[] = [];
    hub.onMark((m) => fired.push(m));
    hub.event("lab1", { type: "mark", mark: "landed", note: "The ball landed 40.8 m away." });
    expect(fired).toEqual([{ id: "lab1", mark: "landed", note: "The ball landed 40.8 m away." }]);
    expect(markText(fired)).toBe("lab1: The ball landed 40.8 m away.");
  });
});

describe("mark turns", () => {
  beforeEach(() => vi.useFakeTimers());

  it("several marks close together become one turn", async () => {
    const started: FiredMark[][] = [];
    const turns = createMarkTurns({ busy: () => false, start: (m) => started.push(m) });
    turns.push({ id: "q1", mark: "done", note: "All answered." });
    turns.push({ id: "lab1", mark: "full", note: "Full." });
    turns.push({ id: "lab1", mark: "full", note: "Full again." });
    expect(started).toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(started).toEqual([[{ id: "q1", mark: "done", note: "All answered." }, { id: "lab1", mark: "full", note: "Full again." }]]);
  });

  it("waits while he is in the middle of a turn, and goes when it ends", async () => {
    let busy = true;
    const started: FiredMark[][] = [];
    const turns = createMarkTurns({ busy: () => busy, start: (m) => started.push(m) });
    turns.push({ id: "lab1", mark: "full", note: "Full." });
    await vi.advanceTimersByTimeAsync(2000);
    turns.poke();
    expect(started).toEqual([]);
    busy = false;
    turns.poke();
    expect(started).toHaveLength(1);
  });

  it("gives way to the student's own turn, which takes the waiting marks along", async () => {
    const started: FiredMark[][] = [];
    const turns = createMarkTurns({ busy: () => false, start: (m) => started.push(m) });
    turns.push({ id: "lab1", mark: "full", note: "Full." });
    expect(turns.take()).toEqual([{ id: "lab1", mark: "full", note: "Full." }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(started).toEqual([]);
  });
});

/* ---------- the store, with a pretend server and a voice driven by hand ---------- */

const place: Place = { where: "next", of: null, col: null, row: null, w: 6, h: 8 };

function fakeServer(view: BoardView) {
  const calls: { url: string; body: unknown }[] = [];
  const turns: { body: BoardTurn; send: (e: BoardStreamEvent) => void; end: () => void }[] = [];
  const encoder = new TextEncoder();
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ url, body });
    if (url.endsWith("/turn")) {
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
      turns.push({
        body,
        send: (e) => controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)),
        end: () => controller.close(),
      });
      return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    if (url.endsWith("/events")) return new Response(null, { status: 204 });
    return Response.json(view);
  });
  return { fetch, calls, turns };
}

function handVoice() {
  let playing: { line: Line; on: { word: (n: number, left: number | null) => void; end: () => void } } | null = null;
  const voice: PlayerVoice = { want: () => {}, say: (line, _from, on) => { playing = { line, on }; }, stop: () => { playing = null; } };
  return {
    voice,
    get playing() { return playing?.line.key ?? null; },
    finish: () => { const p = playing!; playing = null; p.on.end(); },
  };
}

const flushAll = () => vi.advanceTimersByTimeAsync(0);
const view: BoardView = { board: { id: "b1", sessionId: "s1", nodeId: "n1", title: "Throws", layout: "full", turns: 0, createdAt: 0, updatedAt: 0 }, things: [], said: [], done: 0 };
const say = (text: string, turn: number, seq: number): StreamItem => ({ type: "say", text, at: null, face: "attentive", turn, seq, sayId: `t${turn}.${seq}` });
const lab: StreamItem = { type: "widget", id: "lab1", place, widget: { kind: "lab", title: "Throw", data: {} }, turn: 1, seq: 2 };

describe("the board store", () => {
  let server: ReturnType<typeof fakeServer>;
  let v: ReturnType<typeof handVoice>;
  let store: BoardStore;
  let frame: FrameCommand[];

  beforeEach(async () => {
    vi.useFakeTimers();
    v = handVoice();
    server = fakeServer(view);
    store = createBoardStore("b1", { voice: v.voice, fetch: server.fetch as unknown as typeof fetch });
    frame = [];
    store.open("Throwing a ball");
    await flushAll();
    const t = server.turns[0];
    t.send({ type: "accepted", turn: 1 });
    t.send({ type: "item", item: say("Here's a ball to throw.", 1, 1) });
    t.send({ type: "item", item: lab });
    await flushAll();
    v.finish();
    // The board puts it up, its frame attaches and says ready.
    store.widgets.attach("lab1", { send: (c) => frame.push(c) });
    store.widgets.event("lab1", { type: "ready", offers: { state: ["angle", "speed", "range"], actions: ["fire"], marks: ["landed"] } });
    store.event({ type: "widget", id: "lab1", state: "ready", error: null });
    store.widgets.event("lab1", { type: "state", values: { angle: 30, speed: 15 } });
    t.end();
    await flushAll();
  });

  it("sends what's happening inside the widgets with every turn", async () => {
    store.widgets.event("lab1", { type: "state", values: { angle: 52, range: 21.5 } });
    store.send({ source: "typed", text: "What's happening in it now?" });
    await flushAll();
    expect(server.turns[1].body.state).toEqual({ lab1: { angle: 52, speed: 15, range: 21.5 } });
  });

  it("carries his set and call into the frame when his voice reaches them", async () => {
    store.send({ source: "typed", text: "Show me 45 degrees" });
    await flushAll();
    const t = server.turns[1];
    t.send({ type: "accepted", turn: 2 });
    t.send({ type: "item", item: say("Watch what happens at forty-five degrees.", 2, 1) });
    t.send({ type: "item", item: { type: "set", id: "lab1", values: { angle: 45 }, turn: 2, seq: 2 } });
    t.send({ type: "item", item: { type: "call", id: "lab1", action: "fire", turn: 2, seq: 3 } });
    await flushAll();
    expect(frame).toEqual([]);
    v.finish();
    expect(frame).toEqual([{ type: "set", values: { angle: 45 } }, { type: "call", action: "fire" }]);
  });

  it("a mark starts a turn of its own, but only once he has finished the turn he's in", async () => {
    store.send({ source: "typed", text: "Tell me more" });
    await flushAll();
    const t = server.turns[1];
    t.send({ type: "accepted", turn: 2 });
    t.send({ type: "item", item: say("The angle decides how far it goes.", 2, 1) });
    t.send({ type: "item", item: say("Try a few.", 2, 2) });
    await flushAll();
    expect(v.playing).toBe("board t2.1");
    // The student throws while he talks, and the ball lands.
    store.widgets.event("lab1", { type: "mark", mark: "landed", note: "The ball landed 21.5 m away." });
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.turns).toHaveLength(2);
    v.finish();
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.turns).toHaveLength(2);
    v.finish();
    t.end();
    await flushAll();
    expect(server.turns).toHaveLength(3);
    expect(server.turns[2].body.input).toEqual({ source: "mark", text: "lab1: The ball landed 21.5 m away." });
    expect(server.turns[2].body.state?.lab1).toMatchObject({ angle: 30 });
    // Nothing the student said is shown as theirs.
    expect(store.getState().asked).toBe("Tell me more");
  });

  it("several marks become one turn, and the student's own words take a waiting mark along", async () => {
    store.widgets.event("lab1", { type: "mark", mark: "landed", note: "Landed at 21.5 m." });
    store.widgets.event("lab1", { type: "mark", mark: "far", note: "Past 20 m." });
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.turns).toHaveLength(2);
    expect(server.turns[1].body.input.text).toBe("lab1: Landed at 21.5 m.\nlab1: Past 20 m.");
    // While that turn is written, another fires, and then the student speaks.
    store.widgets.event("lab1", { type: "mark", mark: "landed", note: "Landed at 30 m." });
    store.send({ source: "typed", text: "Why so far?" });
    await flushAll();
    expect(server.turns[2].body.input).toMatchObject({ source: "typed", text: "Why so far?" });
    expect(server.turns[2].body.events).toContainEqual({ type: "mark", id: "lab1", mark: "landed", note: "Landed at 30 m." });
    server.turns[1].end();
    server.turns[2].end();
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.turns).toHaveLength(3);
  });

  it("starts nothing once the board is closed", async () => {
    store.close();
    store.widgets.event("lab1", { type: "mark", mark: "landed", note: "Landed." });
    await vi.advanceTimersByTimeAsync(2000);
    expect(server.turns).toHaveLength(1);
  });
});
