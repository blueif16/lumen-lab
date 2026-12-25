// The store with a scripted server: batching, polling, the render check, and how many connections it holds.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSessionStore, exchanges } from "../../lib/client/session-store";
import type { AskStreamEvent, SessionView, TreeNode } from "../../lib/types";
import { answer, askOn, branch, node, view } from "./fixtures";

interface OpenAsk { send: (e: AskStreamEvent) => void; end: () => void; aborted: boolean }

let tree: SessionView;
let asks: OpenAsk[];
let calls: { path: string; body: unknown }[];
let repaired: (n: TreeNode) => TreeNode;

beforeEach(() => {
  vi.useFakeTimers();
  tree = view([node("n4", "4"), node("n5", "5")]);
  asks = [];
  calls = [];
  repaired = (n) => ({ ...n, html: "<p>fixed</p>", repairs: 1 });
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path.endsWith("/tree")) return Response.json(tree);
    if (path.startsWith("/api/health")) return Response.json({ services: { model: { state: "working" } } });
    if (path.endsWith("/shown")) return Response.json({ ok: true });
    if (path.endsWith("/repair")) {
      const id = path.split("/")[3];
      return Response.json(repaired(store.getState().nodes.find((n) => n.id === id)!));
    }
    const entry: OpenAsk = { send: () => {}, end: () => {}, aborted: false };
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        entry.send = (e) => c.enqueue(new TextEncoder().encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
        entry.end = () => c.close();
        init!.signal!.addEventListener("abort", () => { entry.aborted = true; c.error(new DOMException("aborted", "AbortError")); });
      },
    });
    asks.push(entry);
    return new Response(body);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

let store: ReturnType<typeof createSessionStore>;
async function open() {
  store = createSessionStore("s");
  store.start();
  await settle();
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const polls = () => calls.filter((c) => c.path.endsWith("/tree")).length;

describe("streams", () => {
  it("collects words for a moment, and lets them out before the next event", async () => {
    await open();
    store.ask(askOn("n4"));
    await settle();
    let redraws = 0;
    asks[0].send({ type: "accepted", eventId: "e1" });
    asks[0].send({ type: "answer.started", answer: answer("x", "n4", "e1") });
    await settle();
    store.subscribe(() => redraws++);
    for (const word of "a slope is how steep it is".split(/(?<= )/)) asks[0].send({ type: "answer.delta", answerId: "x", text: word });
    await settle();
    expect(redraws).toBe(0);
    await vi.advanceTimersByTimeAsync(60);
    expect(redraws).toBe(1);
    expect(store.getState().live.x).toBe("a slope is how steep it is");
    asks[0].send({ type: "answer.delta", answerId: "x", text: "!" });
    asks[0].send({ type: "done", eventId: "e1" });
    await settle();
    expect(store.getState().live.x).toBe("a slope is how steep it is!");
  });

  it("never holds more than four connections, and still finishes every question", async () => {
    await open();
    for (let i = 0; i < 6; i++) {
      store.ask(askOn("n4"));
      await settle();
      asks[i].send({ type: "accepted", eventId: `e${i}` });
      asks[i].send({ type: "answer.started", answer: answer(`x${i}`, "n4", `e${i}`, { createdAt: i }) });
      await settle();
    }
    expect(asks.map((a) => a.aborted)).toEqual([true, true, false, false, false, false]);
    expect(store.getState().asks.map((r) => r.phase)).toEqual(["recovering", "recovering", "working", "working", "working", "working"]);
    tree = view([
      node("n4", "4", { answers: [0, 1, 2, 3, 4, 5].map((i) => answer(`x${i}`, "n4", `e${i}`, { status: i < 2 ? "ready" : "streaming", text: i < 2 ? "Done" : "" })) }),
      node("n5", "5"),
    ]);
    await vi.advanceTimersByTimeAsync(1500);
    expect(store.getState().asks.map((r) => r.phase)).toEqual(["done", "done", "working", "working", "working", "working"]);
    expect(exchanges(store.getState())[0].answer?.text).toBe("Done");
  });
});

describe("polling", () => {
  it("asks for the tree only while something is unfinished", async () => {
    tree = view([node("n4", "4"), branch("na", "n4", "4.a", 1, { eventId: "e1" })]);
    await open();
    expect(polls()).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(polls()).toBeGreaterThan(2);
    tree = view([node("n4", "4"), branch("na", "n4", "4.a", 1, { eventId: "e1", status: "ready", html: "<p>a</p>" })]);
    await vi.advanceTimersByTimeAsync(4000);
    const before = polls();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(polls()).toBe(before);
  });

  it("gives up on a lost question that never shows up", async () => {
    await open();
    store.ask(askOn("n4"));
    await settle();
    asks[0].send({ type: "accepted", eventId: "e1" });
    await settle();
    asks[0].end();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(store.getState().asks[0].phase).toBe("recovering");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(store.getState().asks[0]).toMatchObject({ phase: "failed", error: "failed" });
  });
});

describe("the render check", () => {
  const bad = { ok: false, issues: [{ kind: "error" as const, message: "boom" }], ms: 40 };
  const good = { ok: true, issues: [], ms: 40 };
  const repairs = () => calls.filter((c) => c.path.endsWith("/repair"));
  async function slideReady() {
    await open();
    store.ask(askOn("n4"));
    await settle();
    asks[0].send({ type: "accepted", eventId: "e1" });
    asks[0].send({ type: "slide.ready", node: branch("na", "n4", "4.a", 1, { eventId: "e1", status: "ready", html: "<p>a</p>" }) });
    await settle();
  }

  it("sends the problem to be repaired and shows what comes back once that passes", async () => {
    await slideReady();
    store.report("na", "<p>a</p>", bad);
    store.report("na", "<p>a</p>", bad);
    await settle();
    expect(repairs()).toEqual([{ path: "/api/nodes/na/repair", body: { reason: "check", issues: bad.issues } }]);
    expect(store.getState().checking).toEqual(["na"]);
    store.report("na", "<p>a</p>", good); // a late word from the old version
    expect(store.getState().checking).toEqual(["na"]);
    store.report("na", "<p>fixed</p>", good);
    expect(store.getState().checking).toEqual([]);
    expect(store.getState().currentId).toBe("n4");
  });

  it("asks once more when the repaired slide still breaks, and takes the plain version as it is", async () => {
    await slideReady();
    store.report("na", "<p>a</p>", bad);
    await settle();
    repaired = (n) => ({ ...n, html: "<p>plain</p>", fallback: true });
    store.report("na", "<p>fixed</p>", bad);
    await settle();
    store.report("na", "<p>plain</p>", bad);
    await settle();
    expect(repairs()).toHaveLength(2);
    expect(store.getState().checking).toEqual([]);
  });

  it("leaves slides from an earlier visit alone when they are only slow, but not when they break", async () => {
    tree = view([node("n4", "4"), branch("na", "n4", "4.a", 1, { status: "ready", html: "<p>a</p>" })]);
    await open();
    store.report("na", "<p>a</p>", { ...bad, ms: 1500 });
    await settle();
    expect(repairs()).toHaveLength(0);
    store.report("na", "<p>a</p>", bad);
    await settle();
    expect(repairs()).toHaveLength(1);
  });

  it("tells the server how long it took until the slide could be opened, counted from the question", async () => {
    const told = () => calls.filter((c) => c.path.endsWith("/shown"));
    await slideReady();
    await vi.advanceTimersByTimeAsync(700);
    store.report("na", "<p>a</p>", bad);
    await vi.advanceTimersByTimeAsync(500);
    expect(told()).toEqual([]); // still being repaired
    store.report("na", "<p>fixed</p>", good);
    await settle();
    expect(told()).toEqual([{ path: "/api/nodes/na/shown", body: { ms: 1200 } }]);
  });

  it("says nothing about a slide from an earlier visit, or one the student had made again", async () => {
    tree = view([node("n4", "4"), branch("na", "n4", "4.a", 1, { status: "ready", html: "<p>a</p>" })]);
    await open();
    store.report("na", "<p>a</p>", good);
    await slideReady();
    store.retry("na");
    await settle();
    store.report("na", "<p>fixed</p>", good);
    await settle();
    expect(store.getState().checking).toEqual([]);
    expect(calls.filter((c) => c.path.endsWith("/shown"))).toEqual([]);
  });

  it("shows the slide anyway if no report ever comes", async () => {
    await slideReady();
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.getState().checking).toEqual([]);
  });
});
