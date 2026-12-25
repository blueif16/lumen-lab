// The board store with a pretend server: events wait for the next turn or go on their own, a turn that talks over him is
// `cut`, his items change the board only when the voice reaches them, and what the board had before shows at once.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBoardStore, FLUSH_MS, type BoardStore } from "../../lib/client/board-store";
import type { JobStreamEvent, WidgetSpec } from "../../lib/board/types";
import type { Line, PlayerVoice } from "../../lib/client/board-player";
import type { BoardStreamEvent, BoardTurn, BoardView, Place, StreamItem } from "../../lib/board/types";

const place: Place = { where: "next", of: null, col: null, row: null, w: 6, h: null };
const rect = { col: 1, row: 1, w: 6, h: 1 };

/** A server whose turns are answered by hand. */
function fakeServer(view: BoardView) {
  const calls: { url: string; body: unknown }[] = [];
  const turns: { body: BoardTurn; send: (e: BoardStreamEvent) => void; end: () => void }[] = [];
  const jobs: { id: string; body: Record<string, string>; send: (e: JobStreamEvent) => void; end: () => void }[] = [];
  const encoder = new TextEncoder();
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ url, body });
    const job = /\/jobs\/([^/]+)$/.exec(url);
    if (job) {
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
      jobs.push({
        id: decodeURIComponent(job[1]), body,
        send: (e) => controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)),
        end: () => controller.close(),
      });
      return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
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
  return { fetch, calls, turns, jobs };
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

  describe("that answer a widget's question", () => {
    const answered = (at: number, right: boolean) => ({ type: "answered" as const, id: "q1", at, answer: { q: "q2", picked: "Spring", right, nth: 1 } });
    const sent = () => server.calls.filter((c) => c.url.endsWith("/events")).map((c) => (c.body as { events: { at?: number }[] }).events.map((e) => e.at));

    it("go at once, by themselves", async () => {
      make();
      store.event({ type: "selected", id: "q1", text: null });
      store.event(answered(1, false));
      await flushAll();
      expect(sent()).toEqual([[1]]);
      store.event(answered(2, true));
      await flushAll();
      expect(sent()).toEqual([[1], [2]]);
    });
    it("are sent again when they didn't get there, the first one first", async () => {
      make();
      const works = server.fetch.getMockImplementation()!;
      server.fetch.mockImplementationOnce(async (url, init) => { await works(url, init); throw new TypeError("offline"); });
      server.fetch.mockImplementationOnce(async (url, init) => { await works(url, init); return new Response(null, { status: 503 }); });
      store.event(answered(1, false));
      await flushAll();
      store.event(answered(2, true));
      await flushAll();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sent().slice(0, 3)).toEqual([[1], [1, 2], [1, 2]]);
      const n = sent().length;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sent()).toHaveLength(n); // they got there
    });
    it("wait as long as it takes, and go the moment the page is online again", async () => {
      const page = new EventTarget();
      vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
      try {
        make();
        const works = server.fetch.getMockImplementation()!;
        server.fetch.mockImplementation(async () => { throw new TypeError("offline"); });
        store.event(answered(1, false));
        await vi.advanceTimersByTimeAsync(20 * 60_000);
        const asked = () => server.fetch.mock.calls.filter(([url]) => url.endsWith("/events")).length;
        const before = asked();
        expect(before).toBeLessThan(25); // once a minute, no more
        await vi.advanceTimersByTimeAsync(60_000);
        expect(asked()).toBe(before + 1);
        server.fetch.mockImplementation(works);
        page.dispatchEvent(new Event("online"));
        await flushAll();
        expect(sent()).toEqual([[1]]);
        await vi.advanceTimersByTimeAsync(300_000);
        expect(sent()).toEqual([[1]]);
      } finally {
        vi.unstubAllGlobals();
      }
    });
    it("all go, however many there are, and only as many at a time as a closing page may send", async () => {
      make();
      const works = server.fetch.getMockImplementation()!;
      server.fetch.mockImplementationOnce(async () => { throw new TypeError("offline"); });
      for (let at = 1; at <= 120; at++) store.event({ ...answered(at, false), answer: { q: "q2", picked: "地".repeat(200), right: false, nth: 1, missed: ["球".repeat(200), "月".repeat(200), "日".repeat(200)] } });
      server.fetch.mockImplementation(works);
      await vi.advanceTimersByTimeAsync(300_000);
      expect(new Set(sent().flat())).toEqual(new Set(Array.from({ length: 120 }, (_, i) => i + 1)));
      for (const [url, init] of server.fetch.mock.calls) if (url.endsWith("/events") && init?.keepalive) expect(Buffer.byteLength(init.body as string)).toBeLessThan(64 * 1024);
    });
    it("aren't sent for ever when the server won't have them", async () => {
      make();
      const works = server.fetch.getMockImplementation()!;
      server.fetch.mockImplementation(async (url, init) => { await works(url, init); return url.endsWith("/events") ? new Response(null, { status: 404 }) : new Response(null, { status: 204 }); });
      store.event(answered(1, false));
      await vi.advanceTimersByTimeAsync(300_000);
      expect(sent()).toEqual([[1]]);
    });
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

describe("jobs", () => {
  const lab: WidgetSpec = { kind: "lab", title: "Tank level", data: { controls: [{ id: "rain", type: "slider", label: "Rain" }] } };
  const jobItem = (id: string, turn = 1, seq = 2): StreamItem => ({ type: "job", id, place: { ...place, h: 8 }, kind: "lab", title: "Tank", brief: "A tank that fills with rain.", turn, seq });
  const say = (n: number, turn = 1, seq = n): StreamItem => ({ type: "say", text: `Line ${n}.`, at: null, face: "attentive", turn, seq, sayId: `t${turn}.${n}` });
  const thing = (id: string) => store.getState().things.find((t) => t.id === id);

  /** Opens the board and sends one turn of his: `items`, then its end. */
  async function opened(items: StreamItem[]) {
    make();
    store.open("Water");
    await flushAll();
    const t = server.turns[0];
    t.send({ type: "accepted", turn: 1 });
    for (const item of items) t.send({ type: "item", item });
    await flushAll();
    return t;
  }
  const endTurn = async (t: (typeof server.turns)[number]) => {
    t.send({ type: "done", turn: 1 });
    t.end();
    await flushAll();
  };

  it("asks for the widget the moment its item comes, shows the card as it's written, and puts the widget there", async () => {
    await opened([say(1), jobItem("lab1"), say(3, 1, 3)]);
    expect(server.jobs.map((j) => [j.id, j.body])).toEqual([["lab1", { brief: "A tank that fills with rain." }]]);
    // On the board already, unplaced and unseen, and a card only.
    expect(thing("lab1")).toMatchObject({ status: "building", rect: null, job: { state: "waiting" } });
    expect(store.getState()).toMatchObject({ early: ["lab1"], making: ["lab1"] });
    const job = server.jobs[0];
    job.send({ type: "progress", id: "lab1", job: { state: "writing", stage: "title", attempts: 1 }, title: "Tank level" });
    job.send({ type: "progress", id: "lab1", job: { state: "writing", stage: "controls", attempts: 1 }, title: "Tank level", controls: ["Rain"] });
    await flushAll();
    expect(thing("lab1")).toMatchObject({ job: { state: "writing", stage: "controls" } });
    expect(thing("lab1")!.item).toMatchObject({ widget: { title: "Tank level", data: {} } });
    expect(store.getState().parts).toEqual({ lab1: ["Rain"] });
    // His voice reaches it: placed, still the card.
    v.finish();
    expect(store.getState()).toMatchObject({ early: [], making: ["lab1"] });
    job.send({ type: "widget", id: "lab1", widget: lab });
    job.send({ type: "done", id: "lab1" });
    await flushAll();
    expect(thing("lab1")).toMatchObject({ status: "building", item: { widget: lab }, job: { state: "ready" } });
    expect(store.getState()).toMatchObject({ making: [], parts: {} });
  });

  it("tells him once its frame says ready and he has finished what he was saying, in a turn of his own", async () => {
    const t = await opened([say(1), jobItem("lab1"), say(3, 1, 3)]);
    server.jobs[0].send({ type: "widget", id: "lab1", widget: lab });
    await flushAll();
    store.event({ type: "widget", id: "lab1", state: "ready", error: null });
    await flushAll();
    v.finish();
    expect(server.turns).toHaveLength(1);
    await endTurn(t);
    expect(server.turns).toHaveLength(1);
    v.finish();
    await flushAll();
    expect(server.turns).toHaveLength(2);
    expect(server.turns[1].body.input).toEqual({ source: "job", text: "lab1" });
    expect(server.turns[1].body.events).toContainEqual({ type: "widget", id: "lab1", state: "ready", error: null });
  });

  it("sends a widget that fails in its frame back to its job once, shows the card meanwhile, and the rewrite takes its place", async () => {
    await opened([say(1), jobItem("lab1")]);
    v.finish();
    server.jobs[0].send({ type: "widget", id: "lab1", widget: lab });
    await flushAll();
    store.event({ type: "widget", id: "lab1", state: "failed", error: "rain is not defined" });
    await flushAll();
    expect(server.jobs[1]).toMatchObject({ id: "lab1", body: { error: "rain is not defined" } });
    expect(thing("lab1")).toMatchObject({ status: "building", job: { state: "writing" } });
    expect(store.getState().making).toEqual(["lab1"]);
    const fixed = { ...lab, title: "Tank level, fixed" };
    server.jobs[1].send({ type: "widget", id: "lab1", widget: fixed });
    await flushAll();
    expect(thing("lab1")).toMatchObject({ status: "building", item: { widget: fixed } });
    expect(store.getState().making).toEqual([]);
  });

  it("asks for a picture he put up himself at once, and puts it in place when it's made", async () => {
    const written: WidgetSpec = { kind: "image", title: "A roof", data: { source: "web", query: "roof gutter", alt: "A roof with a gutter" } };
    const madeOne: WidgetSpec = { ...written, data: { ...written.data, asset: "img_000000000001", width: 800, height: 600, credit: { author: "A", licence: "CC0", licenceUrl: null, page: "https://commons.wikimedia.org/wiki/File:Roof.jpg", file: "Roof.jpg" } } };
    await opened([say(1), { type: "widget", id: "img1", place, widget: written, turn: 1, seq: 2 }]);
    expect(server.jobs.map((j) => [j.id, j.body])).toEqual([["img1", {}]]);
    server.jobs[0].send({ type: "widget", id: "img1", widget: madeOne });
    await flushAll();
    expect(thing("img1")).toMatchObject({ status: "building", item: { widget: madeOne } });
    // Ready in its frame: no turn of his own for a picture.
    store.event({ type: "widget", id: "img1", state: "ready", error: null });
    v.finish();
    await flushAll();
    expect(server.turns).toHaveLength(1);
  });

  it("gives him one turn for everything that couldn't be made, once his turn is over", async () => {
    const written: WidgetSpec = { kind: "image", title: "A roof", data: { source: "generated", prompt: "A tiled roof with a gutter in the rain", alt: "A roof in the rain", aspect: "landscape" } };
    const t = await opened([say(1), jobItem("lab1"), { type: "widget", id: "img1", place, widget: written, turn: 1, seq: 3 }]);
    server.jobs[0].send({ type: "failed", id: "lab1", error: "it couldn't write the widget in two tries" });
    server.jobs[1].send({ type: "failed", id: "img1", error: "The picture couldn't be made." });
    await flushAll();
    expect(thing("lab1")).toMatchObject({ status: "failed", job: { state: "failed" } });
    expect(thing("img1")).toMatchObject({ status: "failed", error: "The picture couldn't be made." });
    v.finish();
    await endTurn(t);
    expect(server.turns[1].body.input).toEqual({ source: "job", text: "lab1 couldn't be made, img1 couldn't be made" });
  });

  it("lets what he was to hear go with the student's own turn instead", async () => {
    const t = await opened([say(1), jobItem("lab1")]);
    server.jobs[0].send({ type: "failed", id: "lab1", error: "no" });
    await flushAll();
    store.send({ source: "typed", text: "And then?" });
    await flushAll();
    await endTurn(t);
    expect(server.turns.map((x) => x.body.input.source)).toEqual(["open", "typed"]);
  });

  it("asks again with {} for what a stream that broke off was making, and for what was still being made before this page", async () => {
    const writing = { id: "lab0", item: { type: "widget" as const, id: "lab0", place, widget: { kind: "lab" as const, title: "Old", data: {} } }, rect, status: "building" as const, error: null, turn: 0, job: { state: "writing" as const, stage: null, attempts: 1 } };
    const picture = { id: "img0", item: { type: "widget" as const, id: "img0", place, widget: { kind: "image" as const, title: "P", data: { source: "web", query: "roof", alt: "A roof here" } } }, rect, status: "building" as const, error: null, turn: 0 };
    make(view([writing, picture]));
    store.open("Water");
    await flushAll();
    server.turns[0].send({ type: "accepted", turn: 1 });
    await flushAll();
    expect(server.jobs.map((j) => [j.id, j.body])).toEqual([["lab0", {}], ["img0", {}]]);
    expect(store.getState().making).toEqual(["lab0"]);
    server.jobs[0].end();
    await flushAll();
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.jobs.map((j) => [j.id, j.body])).toEqual([["lab0", {}], ["img0", {}], ["lab0", {}]]);
  });
});
