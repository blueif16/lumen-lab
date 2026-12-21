// The board store with a pretend server: events wait for the next turn or go on their own, a turn that talks over him is
// `cut`, his items change the board only when the voice reaches them, and what the board had before shows at once.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBoardStore, FLUSH_MS, type BoardStore } from "../../lib/client/board-store";
import type { Line, PlayerVoice } from "../../lib/client/board-player";
import type { BoardStreamEvent, BoardTurn, BoardView, Place, StreamItem } from "../../lib/board/types";

const place: Place = { where: "next", of: null, col: null, row: null, w: 6, h: null };
const rect = { col: 1, row: 1, w: 6, h: 1 };

/** A server whose turns are answered by hand. */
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
    // Plenty of the line left unless the test says otherwise: nothing is put up before the line's end.
    reach: (n: number, left: number | null = 99) => playing!.on.word(n, left),
    finish: () => { const p = playing!; playing = null; p.on.end(); },
  };
}

const flushAll = () => vi.advanceTimersByTimeAsync(0);
const view = (things: BoardView["things"] = []): BoardView => ({
  board: { id: "b1", sessionId: "s1", nodeId: "n1", title: "Water", layout: "half", turns: 1, createdAt: 0, updatedAt: 0 }, things, said: [],
});

let server: ReturnType<typeof fakeServer>;
let v: ReturnType<typeof handVoice>;
let store: BoardStore;

beforeEach(() => {
  vi.useFakeTimers();
  v = handVoice();
});
const make = (initial = view()) => {
  server = fakeServer(initial);
  store = createBoardStore("b1", { voice: v.voice, fetch: server.fetch as unknown as typeof fetch });
};

describe("opening", () => {
  it("sends the first turn with the topic at once, and shows what the board had before it", async () => {
    const old = { id: "h0", item: { type: "write" as const, id: "h0", place, kind: "heading" as const, text: "From before" }, rect, status: "ready" as const, error: null, turn: 1 };
    const new_ = { ...old, id: "h2", turn: 2 };
    make(view([old, new_]));
    store.open("How much water a roof collects");
    await flushAll();
    expect(server.turns[0].body.input).toEqual({ source: "open", text: "How much water a roof collects" });
    // The board is loaded, but what this turn has written already waits for the voice.
    expect(store.getState().things).toEqual([]);
    server.turns[0].send({ type: "accepted", turn: 2 });
    await flushAll();
    expect(store.getState().things.map((t) => t.id)).toEqual(["h0"]);
    expect(store.getState().layout).toBe("half");
  });
});

describe("his items", () => {
  it("change the board only when the voice gets to them", async () => {
    make();
    store.open("Water");
    await flushAll();
    const t = server.turns[0];
    const items: StreamItem[] = [
      { type: "say", text: "Two numbers.", at: null, face: "attentive", turn: 1, seq: 1, sayId: "t1.1" },
      { type: "write", id: "f1", place, kind: "formula", text: "a \\times r", turn: 1, seq: 2 },
      { type: "widget", id: "lab1", place: { ...place, h: 8 }, widget: { kind: "lab", title: "Tank", data: {} }, turn: 1, seq: 3 },
    ];
    t.send({ type: "accepted", turn: 1 });
    for (const item of items) t.send({ type: "item", item });
    await flushAll();
    expect(v.playing).toBe("board t1.1");
    // The widget is being built already, unplaced and unseen; nothing is shown yet.
    expect(store.getState().things.map((x) => [x.id, x.status, x.rect])).toEqual([["lab1", "building", null]]);
    expect(store.getState().early).toEqual(["lab1"]);
    store.event({ type: "widget", id: "lab1", state: "ready", error: null });
    v.finish();
    const things = store.getState().things;
    expect(things.map((x) => [x.id, x.status, x.rect])).toEqual([["lab1", "ready", null], ["f1", "ready", null]]);
    expect(store.getState().early).toEqual([]);
    // The board places it now, ready the moment it shows.
    store.event({ type: "placed", id: "lab1", rect: { col: 7, row: 1, w: 6, h: 8 } });
    expect(store.getState().things[0]).toMatchObject({ status: "ready", rect: { col: 7, row: 1, w: 6, h: 8 } });
  });

  it("builds a widget written again under an id on the board only when his voice gets to it, so the old one stays till then", async () => {
    const old = { id: "q1", item: { type: "widget" as const, id: "q1", place, widget: { kind: "quiz" as const, title: "Old", data: {} } }, rect, status: "ready" as const, error: null, turn: 1 };
    make(view([old]));
    store.open("Water");
    await flushAll();
    const t = server.turns[0];
    t.send({ type: "accepted", turn: 2 });
    t.send({ type: "item", item: { type: "say", text: "A new one.", at: null, face: "attentive", turn: 2, seq: 1, sayId: "t2.1" } });
    t.send({ type: "item", item: { type: "widget", id: "q1", place, widget: { kind: "quiz", title: "New", data: {} }, turn: 2, seq: 2 } });
    await flushAll();
    expect(store.getState().early).toEqual([]);
    expect(store.getState().things[0]).toMatchObject({ status: "ready", rect });
    v.finish();
    expect(store.getState().things[0]).toMatchObject({ status: "building", rect: null });
  });

  it("closes the board at his return, and sends what hasn't gone yet at once", async () => {
    make();
    store.open("Water");
    await flushAll();
    const t = server.turns[0];
    t.send({ type: "accepted", turn: 1 });
    t.send({ type: "item", item: { type: "say", text: "Back to the slide.", at: null, face: "pleased", turn: 1, seq: 1, sayId: "t1.1" } });
    t.send({ type: "item", item: { type: "return", turn: 1, seq: 2 } });
    await flushAll();
    expect(store.getState().closed).toBe(false);
    v.finish();
    expect(store.getState().closed).toBe(true);
    const sent = server.calls.filter((c) => c.url.endsWith("/events")).flatMap((c) => (c.body as { events: unknown[] }).events);
    expect(sent).toEqual([{ type: "heard", sayId: "t1.1", words: "all" }]);
  });
});

describe("the student's events", () => {
  it("go with the next turn, the newest place of each thing only", async () => {
    make();
    store.open("Water");
    await flushAll();
    store.event({ type: "placed", id: "f1", rect });
    store.event({ type: "moved", id: "f1", rect: { ...rect, row: 3 } });
    store.event({ type: "moved", id: "f1", rect: { ...rect, row: 5 } });
    store.event({ type: "selected", id: "f1", text: null });
    store.event({ type: "selected", id: "f1", text: "rain" });
    store.send({ source: "typed", text: "why rain?" });
    await flushAll();
    expect(server.turns[1].body.events).toEqual([
      { type: "placed", id: "f1", rect },
      { type: "moved", id: "f1", rect: { ...rect, row: 5 } },
      { type: "selected", id: "f1", text: "rain" },
    ]);
    // Nothing is left to go on its own.
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(server.calls.some((c) => c.url.endsWith("/events"))).toBe(false);
  });

  it("go on their own once nothing has happened for a moment", async () => {
    make();
    store.open("Water");
    await flushAll();
    store.event({ type: "selected", id: "f1", text: null });
    await vi.advanceTimersByTimeAsync(FLUSH_MS - 10);
    store.event({ type: "pressed", button: "half", id: null });
    await vi.advanceTimersByTimeAsync(FLUSH_MS - 10);
    expect(server.calls.filter((c) => c.url.endsWith("/events"))).toEqual([]);
    await vi.advanceTimersByTimeAsync(10);
    expect(server.calls.filter((c) => c.url.endsWith("/events")).map((c) => c.body)).toEqual([
      { events: [{ type: "selected", id: "f1", text: null }, { type: "pressed", button: "half", id: null }] },
    ]);
  });
});

describe("talking over him", () => {
  it("marks the next turn cut and says how much of the line they heard", async () => {
    make();
    store.open("Water");
    await flushAll();
    const t = server.turns[0];
    t.send({ type: "accepted", turn: 1 });
    t.send({ type: "item", item: { type: "say", text: "One two three four five.", at: null, face: "attentive", turn: 1, seq: 1, sayId: "t1.1" } });
    t.send({ type: "item", item: { type: "write", id: "f1", place, kind: "text", text: "x", turn: 1, seq: 2 } });
    t.send({ type: "item", item: { type: "say", text: "Never heard.", at: null, face: "attentive", turn: 1, seq: 3, sayId: "t1.2" } });
    await flushAll();
    v.reach(0);
    v.reach(1);
    store.player.hold();
    store.send({ source: "voice", text: "wait, why?" });
    await flushAll();
    expect(server.turns[1].body.input).toEqual({ source: "voice", text: "wait, why?", cut: true });
    expect(server.turns[1].body.events).toEqual([{ type: "heard", sayId: "t1.1", words: 2 }, { type: "heard", sayId: "t1.2", words: 0 }]);
    // What he wrote lands at once.
    expect(store.getState().things.map((x) => x.id)).toEqual(["f1"]);
    expect(store.getState().asked).toBe("wait, why?");
  });

  it("isn't a cut once he has finished his turn", async () => {
    make();
    store.open("Water");
    await flushAll();
    const t = server.turns[0];
    t.send({ type: "accepted", turn: 1 });
    t.send({ type: "item", item: { type: "say", text: "Your turn.", at: null, face: "curious", turn: 1, seq: 1, sayId: "t1.1" } });
    t.send({ type: "done", turn: 1 });
    t.end();
    await flushAll();
    v.finish();
    store.send({ source: "typed", text: "ok" });
    await flushAll();
    expect(server.turns[1].body.input).toEqual({ source: "typed", text: "ok" });
  });
});
