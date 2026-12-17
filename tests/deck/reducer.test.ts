import { describe, expect, it } from "vitest";
import {
  exchanges, initialState, judge, needsPolling, reduce, shownNodes, type Action, type SessionState,
} from "../../lib/client/session-store";
import type { AskStreamEvent, Plan } from "../../lib/types";
import { answer, askOn, branch, node, savedAsk, view } from "./fixtures";

const run = (s: SessionState, ...actions: Action[]) => actions.reduce(reduce, s);
const start = () => run(initialState, { type: "loaded", now: 0, view: view([node("n3", "3"), node("n4", "4"), node("n5", "5")]), at: "n4" });
const ask = (s: SessionState, key = "k1", nodeId = "n4") => run(s, { type: "asked", key, event: askOn(nodeId), at: 1 });
const stream = (s: SessionState, key: string, ...events: AskStreamEvent[]) =>
  events.reduce((acc, event) => reduce(acc, { type: "stream", key, event }), s);
const pass = (s: SessionState, id: string) => run(s, { type: "checked", nodeId: id, html: s.nodes.find((n) => n.id === id)!.html });
const at = (s: SessionState) => s.nodes.find((n) => n.id === s.currentId)?.label;

const plan = (...titles: string[]): Plan => ({
  statusLine: "Answering + building slides",
  actions: [
    { type: "answer", brief: "", maxWords: 80 },
    { type: "slides", slides: titles.map((title, i) => ({ key: "ab"[i], title, template: "concept_bullets", brief: "", dependsOn: null })) },
  ],
});

const a = branch("na", "n4", "4.a", 1, { eventId: "e1", title: "First" });
const b = branch("nb", "n4", "4.b", 2, { eventId: "e1", title: "Second" });
const ready = (n: typeof a) => ({ ...n, status: "ready" as const, html: `<section>${n.id}</section>` });
const failed = (n: typeof a) => ({ ...n, status: "failed" as const, error: "x" });

/** Every order of the lists in which each list keeps its own order. */
function interleavings<T>(lists: T[][]): T[][] {
  const open = lists.filter((l) => l.length);
  if (!open.length) return [[]];
  return open.flatMap((l) => interleavings(open.map((m) => (m === l ? m.slice(1) : m))).map((rest) => [l[0], ...rest]));
}

describe("one question, events in every legal order", () => {
  const streams: AskStreamEvent[][] = [
    [
      { type: "answer.started", answer: answer("x1", "n4", "e1") },
      { type: "answer.delta", answerId: "x1", text: "Be" },
      { type: "answer.delta", answerId: "x1", text: "cause" },
      { type: "answer.done", answer: answer("x1", "n4", "e1", { text: "Because", status: "ready" }) },
    ],
    [{ type: "slide.started", node: a }, { type: "slide.ready", node: ready(a) }],
    [{ type: "slide.started", node: b }, { type: "slide.ready", node: ready(b) }],
    [{ type: "plan", plan: plan("First", "Second") }],
  ];
  const orders = interleavings(streams);

  it("covers the orders where a slide or the answer starts before the plan", () => {
    expect(orders.length).toBe(3780); // 9! / (4! · 2! · 2! · 1!)
    expect(orders.some((o) => o[0].type === "slide.started")).toBe(true);
    expect(orders.some((o) => o[0].type === "answer.started")).toBe(true);
  });

  it("always ends in the same place", () => {
    for (const order of orders) {
      let s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "status", statusLine: "Answering" });
      for (const e of order) {
        s = stream(s, "k1", e);
        const cards = exchanges(s)[0].cards;
        if (s.asks[0].plan) expect(cards.map((c) => c.title)).toEqual(["First", "Second"]);
        expect(new Set(cards.map((c) => c.key)).size).toBe(cards.length);
      }
      s = stream(s, "k1", { type: "done", eventId: "e1" });
      const [x] = exchanges(s);
      expect(x.answer).toMatchObject({ text: "Because", status: "ready" });
      expect(x.cards.map((c) => [c.label, c.status])).toEqual([["4.a", "pending"], ["4.b", "pending"]]);
      expect(s.live).toEqual({});
      expect(s.asks[0].phase).toBe("done");
      s = pass(pass(s, "nb"), "na");
      expect(exchanges(s)[0].cards.map((c) => c.status)).toEqual(["ready", "ready"]);
      expect(at(s)).toBe("4");
    }
  });

  it("shows words as they arrive without touching the nodes", () => {
    const s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, streams[0][0]);
    const next = stream(s, "k1", streams[0][1], streams[0][2]);
    expect(next.live.x1).toBe("Because");
    expect(next.nodes).toBe(s.nodes);
  });
});

describe("two questions at once", () => {
  const c = branch("nc", "n4", "4.c", 3, { eventId: "e2", title: "Other" });
  const one: AskStreamEvent[] = [
    { type: "accepted", eventId: "e1" }, { type: "slide.started", node: a },
    { type: "answer.started", answer: answer("x1", "n4", "e1") }, { type: "answer.delta", answerId: "x1", text: "one" },
    { type: "slide.ready", node: ready(a) },
  ];
  const two: AskStreamEvent[] = [
    { type: "accepted", eventId: "e2" }, { type: "answer.started", answer: answer("x2", "n4", "e2") },
    { type: "answer.delta", answerId: "x2", text: "two" }, { type: "slide.started", node: c }, { type: "slide.ready", node: ready(c) },
  ];

  it("keeps them apart however they interleave", () => {
    const tagged = interleavings<[string, AskStreamEvent]>([one.map((e) => ["k1", e]), two.map((e) => ["k2", e])]);
    for (const order of tagged) {
      let s = ask(start(), "k1");
      s = run(s, { type: "select", selection: { kind: "slide", bbox: null, text: "" } });
      s = ask(s, "k2");
      for (const [key, e] of order) s = stream(s, key, e);
      const [x, y] = exchanges(s);
      expect([x.answer?.id, y.answer?.id]).toEqual(["x1", "x2"]);
      expect(s.live).toEqual({ x1: "one", x2: "two" });
      expect([x.cards.map((k) => k.label), y.cards.map((k) => k.label)]).toEqual([["4.a"], ["4.c"]]);
      // The second question's card is open, so only the first one needs telling.
      s = run(pass(pass(s, "na"), "nc"), { type: "stream", key: "k1", event: { type: "done", eventId: "e1" } });
      expect(at(s)).toBe("4");
      expect(s.news.map((n) => [n.key, n.kind, n.slides])).toEqual([["k1", "slides", ["na"]]]);
    }
  });
});

describe("the render check", () => {
  const issue = { kind: "layout" as const, message: "runs off" };
  const error = { kind: "error" as const, message: "boom" };
  const bad = (...issues: (typeof issue | typeof error)[]) => ({ ok: false, issues, ms: 5 });

  it("repairs once, then accepts layout problems but not errors", () => {
    expect(judge(ready(a), { ok: true, issues: [], ms: 5 })).toBe("accept");
    expect(judge(ready(a), bad(issue))).toBe("repair");
    expect(judge({ ...ready(a), repairs: 1 }, bad(issue))).toBe("accept");
    expect(judge({ ...ready(a), repairs: 1 }, bad(issue, error))).toBe("repair");
    expect(judge({ ...ready(a), repairs: 1, fallback: true }, bad(error))).toBe("accept");
  });

  it("keeps a slide in its placeholder until the repaired version has passed too", () => {
    let s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "slide.ready", node: ready(a) });
    const status = () => shownNodes(s).find((n) => n.id === "na")!.status;
    expect(status()).toBe("pending");
    s = run(s, { type: "nodeBusy", nodeId: "na", retry: false }, { type: "nodeArrived", node: { ...ready(a), html: "v2", repairs: 1 } });
    expect(status()).toBe("pending");
    s = pass(s, "na");
    expect(status()).toBe("ready");
  });

  it("swaps a slide in place when it's repaired while the student looks at it", () => {
    const s = run(initialState, { type: "loaded", now: 0, view: view([node("n4", "4"), ready(a)]), at: "na" });
    const next = run(s, { type: "nodeBusy", nodeId: "na", retry: false }, { type: "nodeArrived", node: { ...ready(a), html: "v2", repairs: 1 } });
    expect(shownNodes(next).find((n) => n.id === "na")).toMatchObject({ status: "ready", html: "v2" });
  });

  it("doesn't hold the same slide back twice", () => {
    let s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "slide.ready", node: ready(a) });
    s = pass(s, "na");
    s = stream(s, "k1", { type: "slide.ready", node: ready(a) });
    expect(s.checking).toEqual([]);
  });
});

describe("reloads and lost connections", () => {
  it("goes back to the slide the student was on, or to the first one", () => {
    expect(at(start())).toBe("4");
    expect(at(run(initialState, { type: "loaded", now: 0, view: view([node("n2", "2"), node("n1", "1")]), at: "gone" }))).toBe("1");
  });

  it("polls the slides that were still being built, checks them, and tells once per question", () => {
    const asks = [savedAsk("e1", "n4")];
    let s = run(initialState, { type: "loaded", now: 0, view: view([node("n4", "4"), a, b], { asks }), at: "n4" });
    expect(needsPolling(s)).toBe(true);
    s = pass(run(s, { type: "synced", now: 0, view: view([node("n4", "4"), ready(a), b], { asks }) }), "na");
    expect(s.news).toEqual([]);
    s = run(s, { type: "synced", now: 0, view: view([node("n4", "4"), ready(a), ready(b)], { asks }) });
    expect(needsPolling(s)).toBe(false);
    s = pass(s, "nb");
    expect(at(s)).toBe("4");
    expect(s.news).toMatchObject([{ key: "e1", kind: "slides", slides: ["na", "nb"], state: "new" }]);
  });

  it("leaves everything to the stream while one is open", () => {
    const s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "slide.started", node: a },
      { type: "answer.started", answer: answer("x1", "n4", "e1") });
    expect(needsPolling(s)).toBe(false);
    const snapshot = view([node("n3", "3"), node("n4", "4", { answers: [answer("x1", "n4", "e1", { text: "old" })] }), node("n5", "5"), ready(a)]);
    const next = run(s, { type: "synced", now: 0, view: snapshot });
    expect(next.nodes.find((n) => n.id === "na")!.status).toBe("pending");
    expect(next.nodes.find((n) => n.id === "n4")!.answers[0].text).toBe("");
  });

  it("finishes a question from the session after the connection broke", () => {
    let s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "answer.started", answer: answer("x1", "n4", "e1") },
      { type: "answer.delta", answerId: "x1", text: "Half an" });
    s = run(s, { type: "askLost", key: "k1" });
    expect(needsPolling(s)).toBe(true);
    const tree = (x: ReturnType<typeof answer>, slide: typeof a) => view([node("n3", "3"), node("n4", "4", { answers: [x] }), node("n5", "5"), slide]);
    s = run(s, { type: "synced", now: 0, view: tree(answer("x1", "n4", "e1"), a) });
    expect(s.live.x1).toBe("Half an");
    expect(s.asks[0].phase).toBe("recovering");
    s = run(s, { type: "synced", now: 0, view: tree(answer("x1", "n4", "e1", { text: "Half an hour", status: "ready" }), ready(a)) });
    expect(s.asks[0].phase).toBe("done");
    expect(s.live).toEqual({});
    expect(exchanges(s)[0]).toMatchObject({ answer: { text: "Half an hour" }, cards: [{ label: "4.a" }] });
    expect(at(pass(s, "na"))).toBe("4");
  });

  it("ignores a snapshot that is older than what the page already has", () => {
    let s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "slide.ready", node: ready(a) }, { type: "done", eventId: "e1" });
    s = run(s, { type: "synced", now: 0, view: view([node("n4", "4"), a]) });
    expect(s.nodes.find((n) => n.id === "na")!.status).toBe("ready");
    expect(s.nodes.map((n) => n.id).sort()).toEqual(["n3", "n4", "n5", "na"]);
  });

  it("keeps the same objects when nothing changed, so the slides aren't drawn again", () => {
    const s = start();
    const next = run(s, { type: "synced", now: 0, view: view([node("n3", "3"), node("n4", "4"), node("n5", "5")]) });
    expect(next.nodes.every((n, i) => n === s.nodes[i])).toBe(true);
  });
});

describe("errors and retries", () => {
  it("has the companion say that a question didn't work, wherever the student is, until it's asked again", () => {
    const s = run(ask(start()), { type: "askFailed", key: "k1", reason: "tooMany" });
    expect(s.asks[0]).toMatchObject({ phase: "failed", error: "tooMany" });
    expect(s.news).toMatchObject([{ key: "k1", kind: "failed", by: "companion", state: "new" }]);
    const away = run(ask(start()), { type: "goto", nodeId: "n5" }, { type: "askFailed", key: "k1", reason: "failed" });
    expect(away.news).toMatchObject([{ key: "k1", kind: "failed", by: "companion", state: "new" }]);
    const again = run(away, { type: "asked", key: "k2", event: askOn("n4"), at: 2, replaces: "k1" });
    expect(again.asks.map((r) => r.key)).toEqual(["k2"]);
    expect(again.news).toEqual([]);
  });

  it("an error event isn't undone by the done that follows it", () => {
    const s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "error", message: "x" }, { type: "done", eventId: "e1" });
    expect(s.asks[0]).toMatchObject({ phase: "failed", error: "failed" });
  });

  const reopened = (slide: typeof a) => run(initialState, {
    type: "loaded", now: 90_000, view: view([node("n4", "4"), slide, ready(b)], { asks: [savedAsk("e1", "n4")] }), at: "na",
  });
  it("retrying a failed slide puts the placeholder back and tells about that slide alone", () => {
    let s = run(reopened(failed(a)), { type: "nodeBusy", nodeId: "na", retry: true });
    expect(s.nodes[1]).toMatchObject({ status: "pending", error: null });
    expect(needsPolling(s)).toBe(false);
    const away = run(s, { type: "goto", nodeId: "n4" }, { type: "nodeArrived", node: ready(a) });
    expect(away.news).toEqual([]);
    expect(pass(away, "na").news).toMatchObject([{ kind: "slides", slides: ["na"] }]);
    // Waiting for it on its own page, the student sees it happen.
    s = pass(run(s, { type: "nodeArrived", node: ready(a) }), "na");
    expect(s.news).toEqual([]);
  });

  it("a retry that couldn't be done brings the plain version back without calling it new", () => {
    const plain = { ...ready(a), fallback: true };
    const s = run(reopened(plain), { type: "nodeBusy", nodeId: "na", retry: true }, { type: "goto", nodeId: "n4" }, { type: "nodeArrived", node: plain });
    const end = pass(s, "na");
    expect(shownNodes(end)[1].status).toBe("ready");
    expect(end.news).toEqual([]);
  });

  it("escape closes one layer at a time", () => {
    let s = run(start(), { type: "panel", panel: "tree", open: true }, { type: "panel", panel: "chat", open: true },
      { type: "select", selection: { kind: "slide", bbox: null, text: "" } });
    const open = () => [!!s.popover, s.treeOpen, s.chatOpen];
    expect(open()).toEqual([true, true, true]);
    for (const left of [[false, true, true], [false, false, true], [false, false, false]]) {
      s = run(s, { type: "escape" });
      expect(open()).toEqual(left);
    }
  });
});

describe("answers and the chat's history", () => {
  it("turns an answer into a slide without counting it twice", () => {
    let s = run(initialState, { type: "loaded", now: 0, at: "n4", view: view([
      node("n4", "4", { answers: [answer("x1", "n4", "e1", { text: "Done", status: "ready" })] }), node("n5", "5"),
    ], { asks: [savedAsk("e1", "n4")] }) });
    s = run(s, { type: "openReply", key: "e1" }, { type: "promoting", answerId: "x1" }, { type: "promoted", answerId: "x1", node: ready(a) });
    expect(exchanges(s)[0]).toMatchObject({ answer: { promotedNodeId: "na" }, cards: [] });
    expect(pass(s, "na").news).toEqual([]);
    expect(pass(run(s, { type: "goto", nodeId: "n5" }), "na").news).toMatchObject([{ kind: "slides", slides: ["na"] }]);
  });

  const e1 = savedAsk("e1", "n4", { createdAt: 10, preset: "simpler", question: null });
  const e2 = savedAsk("e2", "n4", { createdAt: 20, preset: "visual", question: "draw it" });
  const e3 = savedAsk("e3", "n5", { createdAt: 30, source: "chat", question: "and then?" });
  const tree = [
    node("n4", "4", { answers: [answer("x1", "n4", "e1", { createdAt: 12, status: "ready", text: "A", promotedNodeId: "np" })] }),
    node("n5", "5", { answers: [answer("x3", "n5", "e3", { createdAt: 33, status: "ready", text: "B" })] }),
    ready(a), ready({ ...b, eventId: "e2" }), ready(branch("np", "n4", "4.c", 3, { eventId: "e1" })),
  ];

  it("says what was asked after a reload, also for a question that only built slides", () => {
    const list = exchanges(run(initialState, { type: "loaded", now: 10_000, at: "n4", view: view(tree, { asks: [e1, e2, e3] }) }));
    expect(list.map((x) => [x.key, x.ask.preset, x.ask.question, x.answer?.text ?? null, x.cards.map((c) => c.label)])).toEqual([
      ["e1", "simpler", null, "A", ["4.a"]],
      ["e2", "visual", "draw it", null, ["4.b"]],
      ["e3", null, "and then?", "B", []],
    ]);
  });

  it("shows a question once when the server's record catches up with the one on this page", () => {
    let s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "slide.started", node: a }, { type: "slide.ready", node: ready(a) });
    const record = view([node("n4", "4"), ready(a)], { asks: [savedAsk("e1", "n4")] });
    s = run(s, { type: "synced", now: 1000, view: record });
    expect(exchanges(s).map((x) => x.key)).toEqual(["k1"]);
    s = stream(s, "k1", { type: "done", eventId: "e1" });
    expect(exchanges(run(s, { type: "synced", now: 99_000, view: record })).map((x) => x.key)).toEqual(["k1"]);
    // Opened again later, the same question comes from the record alone, with the same result.
    const reopened = exchanges(run(initialState, { type: "loaded", now: 99_000, at: "n4", view: record }));
    expect(reopened.map((x) => [x.key, x.cards.map((c) => c.label)])).toEqual([["e1", ["4.a"]]]);
  });

  it("recognises its own question in the record before it has heard the event id", () => {
    const selection = { kind: "region" as const, bbox: [0, 0, 0.5, 0.5] as [number, number, number, number], text: "" };
    let s = run(start(), { type: "asked", key: "k1", at: 500, event: askOn("n4", { selection }) });
    const record = [savedAsk("e0", "n4", { selection, createdAt: 400 }), savedAsk("e1", "n4", { selection: { ...selection, text: "words the server found" } })];
    s = run(s, { type: "synced", now: 60_000, view: view([node("n4", "4")], { asks: record }) });
    expect(s.asks.map((r) => [r.key, r.eventId])).toEqual([["k1", "e1"]]);
    expect(exchanges(s).map((x) => x.key)).toEqual(["k1"]);
    expect(exchanges(stream(s, "k1", { type: "accepted", eventId: "e1" })).map((x) => x.key)).toEqual(["k1"]);
  });

  it("follows a question that had nothing to show yet when the page was reloaded", () => {
    const asks = [savedAsk("e1", "n4", { createdAt: 1000 })];
    let s = run(initialState, { type: "loaded", now: 2000, at: "n4", view: view([node("n4", "4")], { asks }) });
    expect(needsPolling(s)).toBe(true);
    expect(exchanges(s)).toMatchObject([{ key: "e1", run: { phase: "recovering" }, cards: [] }]);
    s = run(s, { type: "synced", now: 3000, view: view([node("n4", "4"), a], { asks }) });
    s = run(s, { type: "synced", now: 6000, view: view([node("n4", "4"), ready(a)], { asks }) });
    s = pass(s, "na");
    expect(needsPolling(s)).toBe(false);
    expect(exchanges(s)).toMatchObject([{ key: "e1", run: { phase: "done" }, cards: [{ label: "4.a" }] }]);
    expect(at(s)).toBe("4");
    expect(s.news).toMatchObject([{ key: "e1", kind: "slides", slides: ["na"] }]);
  });

  it("keeps an old question that failed, until it has been asked again", () => {
    const old = savedAsk("e1", "n4", { createdAt: 1000 });
    const s = run(initialState, { type: "loaded", now: 90_000, at: "n4", view: view([node("n4", "4")], { asks: [old] }) });
    expect(needsPolling(s)).toBe(false);
    expect(exchanges(s)).toMatchObject([{ key: "e1", run: null, answer: null, cards: [] }]);
    const again = run(s, { type: "asked", key: "k1", at: 91_000, event: askOn("n4") });
    expect(exchanges(again).map((x) => x.key)).toEqual(["k1"]);
    const asks = [old, savedAsk("e2", "n4", { createdAt: 91_001 })];
    const later = run(initialState, { type: "loaded", now: 200_000, at: "n4", view: view([node("n4", "4"), ready({ ...a, eventId: "e2" })], { asks }) });
    expect(exchanges(later).map((x) => x.key)).toEqual(["e2"]);
  });

  it("doesn't bring a failed question back once its second try is under way", () => {
    let s = stream(ask(start()), "k1", { type: "accepted", eventId: "e1" }, { type: "error", message: "x" }, { type: "done", eventId: "e1" });
    s = run(s, { type: "asked", key: "k2", at: 5000, event: askOn("n4"), replaces: "k1" });
    s = run(s, { type: "synced", now: 5100, view: view([node("n4", "4")], { asks: [savedAsk("e1", "n4", { createdAt: 2 })] }) });
    expect(exchanges(s).map((x) => x.key)).toEqual(["k2"]);
  });
});
