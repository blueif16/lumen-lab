import { describe, expect, it } from "vitest";
import {
  combine, exchanges, initialState, outcome, reduce, speaking, type Action, type SessionState,
} from "../../lib/client/session-store";
import type { AskStreamEvent, BBox, Selection } from "../../lib/types";
import { currentStep } from "../../lib/lesson/loop";
import { lesson, step } from "../lesson/fixtures";
import { answer, askOn, branch, node, savedAsk, view } from "./fixtures";

const run = (s: SessionState, ...actions: Action[]) => actions.reduce(reduce, s);
const event = (key: string, e: AskStreamEvent): Action => ({ type: "stream", key, event: e });
const html = (id: string) => `<p>${id}</p>`;
const checked = (id: string): Action => ({ type: "checked", nodeId: id, html: html(id) });
const ready = (n: ReturnType<typeof branch>) => ({ ...n, status: "ready" as const, html: html(n.id) });
const failed = (n: ReturnType<typeof branch>) => ({ ...n, status: "failed" as const, error: "x" });

const spot = (bbox: BBox = [0.1, 0.1, 0.4, 0.2]): Selection => ({ kind: "text", bbox, text: "words" });
const whole: Selection = { kind: "slide", bbox: null, text: "" };
const trunk = [node("n3", "3"), node("n4", "4"), node("n5", "5")];
const opened = () => run(initialState, { type: "loaded", now: 0, view: view(trunk), at: "n4" });
const asked = (selection: Selection, key = "k1", source: "popover" | "chat" = "popover"): Action =>
  ({ type: "asked", key, at: 1, event: askOn("n4", { selection, source }) });

const a = branch("na", "n4", "4.a", 1, { eventId: "e1", title: "First" });
const b = branch("nb", "n4", "4.b", 2, { eventId: "e1", title: "Second" });
const done = answer("x1", "n4", "e1", { text: "Because", status: "ready" });

function interleavings<T>(lists: T[][]): T[][] {
  const open = lists.filter((l) => l.length);
  if (!open.length) return [[]];
  return open.flatMap((l) => interleavings(open.map((m) => (m === l ? m.slice(1) : m))).map((rest) => [l[0], ...rest]));
}

/** One question with an answer and two slides. The stream ends after its last event; the render checks may come later still. */
const e = (x: AskStreamEvent) => event("k1", x);
const orders = interleavings<Action>([
  [e({ type: "answer.started", answer: answer("x1", "n4", "e1") }), e({ type: "answer.done", answer: done })],
  [e({ type: "slide.started", node: a }), e({ type: "slide.ready", node: ready(a) }), checked("na")],
  [e({ type: "slide.started", node: b }), e({ type: "slide.ready", node: ready(b) }), checked("nb")],
]).map((order) => {
  const last = order.findLastIndex((x) => x.type === "stream");
  return order.toSpliced(last + 1, 0, e({ type: "done", eventId: "e1" }));
});
const begin = (selection: Selection, ...then: Action[]) => run(opened(), asked(selection), e({ type: "accepted", eventId: "e1" }), ...then);

describe("a marker, with events in every legal order", () => {
  it("shows the truth after each one", () => {
    expect(orders).toHaveLength(560); // 8! / (2! · 3! · 3!)
    for (const order of orders) {
      let s = begin(spot());
      const happened = new Set<string>();
      for (const action of order) {
        s = reduce(s, action);
        happened.add(action.type === "stream" ? `${action.event.type}${"node" in action.event ? action.event.node.id : ""}`
          : action.type === "checked" ? `shown${action.nodeId}` : "");
        // Worked out here from what has happened, without looking at the state.
        const shown = ["na", "nb"].filter((id) => happened.has(`shown${id}`)).length;
        const known = ["na", "nb"].filter((id) => happened.has(`slide.started${id}`)).length;
        const state = known > shown ? "building" : happened.has("done") ? "slidesReady" : "working";
        expect(outcome(exchanges(s)[0])).toEqual({
          state, slides: state === "building" ? known - shown : state === "slidesReady" ? shown : 0, answered: happened.has("answer.done"),
        });
      }
    }
  });

  it("shows an answer on its own, and a question that came to nothing", () => {
    const answered = begin(spot(), e({ type: "answer.started", answer: answer("x1", "n4", "e1") }), e({ type: "answer.done", answer: done }));
    expect(outcome(exchanges(answered)[0]).state).toBe("working");
    expect(outcome(exchanges(run(answered, e({ type: "done", eventId: "e1" })))[0])).toEqual({ state: "answerReady", slides: 0, answered: true });
    const state = (...then: Action[]) => outcome(exchanges(begin(spot(), ...then))[0]).state;
    expect(state(e({ type: "error", message: "x" }), e({ type: "done", eventId: "e1" }))).toBe("failed");
    expect(state({ type: "askFailed", key: "k1", reason: "tooMany" })).toBe("failed");
    expect(state(e({ type: "slide.failed", node: failed(a) }), e({ type: "done", eventId: "e1" }))).toBe("failed");
    // One slide out of two is still something.
    expect(state(e({ type: "slide.failed", node: failed(a) }), e({ type: "slide.ready", node: ready(b) }), checked("nb"), e({ type: "done", eventId: "e1" }))).toBe("slidesReady");
  });

  it("promises a slide as soon as a chip that makes one is pressed", () => {
    const s = run(opened(), { type: "asked", key: "k1", at: 1, event: askOn("n4", { selection: spot(), preset: "visual", question: null }) });
    expect(outcome(exchanges(s)[0])).toMatchObject({ state: "building", slides: 1 });
    const text = run(opened(), { type: "asked", key: "k1", at: 1, event: askOn("n4", { selection: spot(), preset: "simpler", question: null }) });
    expect(outcome(exchanges(text)[0]).state).toBe("working");
  });

  it("follows a slide that's made from the answer", () => {
    let s = begin(spot(), e({ type: "answer.done", answer: done }), e({ type: "done", eventId: "e1" }));
    s = run(s, { type: "synced", now: 0, view: view([trunk[0], { ...trunk[1], answers: [done] }, trunk[2]], { asks: [savedAsk("e1", "n4", { selection: spot() })] }) });
    s = run(s, { type: "promoting", answerId: "x1" });
    expect(outcome(exchanges(s)[0])).toEqual({ state: "building", slides: 1, answered: true });
    s = run(s, { type: "promoted", answerId: "x1", node: ready(a) });
    expect(outcome(exchanges(s)[0]).state).toBe("building");
    expect(outcome(exchanges(run(s, checked("na")))[0])).toEqual({ state: "slidesReady", slides: 1, answered: true });
  });

  it("is back after a reload, in the same state and the same place", () => {
    const at = [spot([0, 0, 0.2, 0.1]), spot([0.5, 0.5, 0.6, 0.6]), spot([0.5, 0.5, 0.6, 0.6]), spot([0.8, 0.9, 1, 1])];
    const other = (n: typeof a, eventId: string) => ({ ...n, eventId });
    const s = run(initialState, { type: "loaded", now: 90_000, at: "n4", view: view(
      [trunk[0], { ...trunk[1], answers: [done] }, trunk[2], ready(other(a, "e2")), ready(other(b, "e2")), branch("nc", "n4", "4.c", 3, { eventId: "e3" })],
      { asks: at.map((selection, i) => savedAsk(`e${i + 1}`, "n4", { selection, question: `q${i}`, createdAt: i + 1 })) },
    ) });
    expect(exchanges(s).map((x) => [x.ask.selection.bbox, outcome(x).state])).toEqual([
      [at[0].bbox, "answerReady"], [at[1].bbox, "slidesReady"], [at[2].bbox, "building"], [at[3].bbox, "failed"],
    ]);
    expect(s.news).toEqual([]);
  });
});

describe("who tells the student, with events in every legal order", () => {
  const card: Action = { type: "openReply", key: "k1" };
  const away: Action = { type: "goto", nodeId: "n5" };
  const cases: [string, Selection, Action[], "marker" | "companion" | null][] = [
    ["the marker, on the same slide", spot(), [], "marker"],
    ["nobody, when they've opened its card", spot(), [card], null],
    ["the companion, on another slide", spot(), [away], "companion"],
    ["the companion, for the whole slide", whole, [], "companion"],
    ["nobody, for the whole slide when they've opened its card", whole, [card], null],
  ];
  it.each(cases)("%s", (_, selection, then, by) => {
    for (const order of orders) {
      const s = run(begin(selection, ...then), ...order);
      // One message for the answer and one for both slides together, never one per slide.
      const told = s.news.map((n) => [n.kind, n.slides, n.by]).sort();
      expect(told).toEqual(by ? [["answer", [], by], ["slides", ["na", "nb"], by]] : []);
      expect(speaking(s)).toHaveLength(by === "companion" ? 2 : 0);
    }
  });

  const finish = [e({ type: "slide.ready", node: ready(a) }), checked("na"), e({ type: "done", eventId: "e1" })];
  it("says nothing about the slide the student is already on", () => {
    expect(run(begin(spot(), e({ type: "slide.started", node: a }), { type: "goto", nodeId: "na" }), ...finish).news).toEqual([]);
    const failing = begin(spot(), e({ type: "slide.started", node: a }), { type: "goto", nodeId: "na" });
    expect(run(failing, e({ type: "slide.failed", node: failed(a) }), e({ type: "done", eventId: "e1" })).news).toEqual([]);
  });

  it("puts it in the conversation instead of a bubble while the chat is open", () => {
    const chat: Action = { type: "panel", panel: "chat", open: true };
    const inView = run(opened(), chat, asked(whole, "k1", "chat"), e({ type: "accepted", eventId: "e1" }));
    expect(run(inView, ...finish).news).toEqual([]);
    const older = run(inView, asked(whole, "k2", "chat"), ...finish);
    expect(speaking(older)).toEqual([]);
    expect(older.news).toMatchObject([{ key: "k1", by: "companion", state: "read", after: "k2" }]);
  });

  it("leaves a chat question to the companion once the chat is closed", () => {
    const s = run(opened(), { type: "panel", panel: "chat", open: true }, asked(whole, "k1", "chat"), e({ type: "accepted", eventId: "e1" }),
      { type: "panel", panel: "chat", open: false });
    expect(s.reply).toBeNull();
    expect(speaking(run(s, ...finish))).toHaveLength(1);
  });

  it("holds its words while a question box or a card is open", () => {
    const s = run(begin(spot(), away), ...finish);
    expect(speaking(s)).toHaveLength(1);
    const writing = run(s, { type: "select", selection: whole });
    expect(speaking(writing)).toEqual([]);
    expect(speaking(run(writing, { type: "closePopover" }))).toHaveLength(1);
  });

  it("goes quiet by itself about an answer, and waits with a slide they asked for", () => {
    const written = run(begin(whole, away), e({ type: "answer.started", answer: answer("x1", "n4", "e1") }), e({ type: "answer.done", answer: done }), e({ type: "done", eventId: "e1" }));
    expect(written.news).toMatchObject([{ kind: "answer", state: "new" }]);
    expect(run(written, { type: "hush" }).news).toMatchObject([{ kind: "answer", state: "unread" }]);
    const made = run(begin(whole, away), ...finish);
    expect(speaking(run(made, { type: "hush" }))).toMatchObject([{ kind: "slides" }]);
    expect(speaking(run(made, { type: "hush" }, { type: "goto", nodeId: "n5" }))).toMatchObject([{ kind: "slides" }]);
    expect(speaking(run(made, { type: "hush" }, { type: "notNow" }))).toEqual([]);
  });

  it("keeps the dot when it's put away, and is done once the student has looked", () => {
    const s = run(begin(spot(), away), ...finish);
    const states = (...then: Action[]) => run(s, ...then).news.map((n) => n.state);
    expect(states()).toEqual(["new"]);
    expect(states({ type: "escape" })).toEqual(["unread"]);
    for (const action of [
      { type: "notNow" }, { type: "goto", nodeId: "na" }, { type: "goto", nodeId: "n4" }, { type: "openReply", key: "k1" },
      { type: "panel", panel: "chat", open: true },
    ] satisfies Action[]) {
      expect(states(action), JSON.stringify(action)).toEqual(["read"]);
      expect(states({ type: "escape" }, action), JSON.stringify(action)).toEqual(["read"]);
    }
    expect(states({ type: "goto", nodeId: "n3" })).toEqual(["new"]);
  });
});

describe("a slide he's making while he says so", () => {
  const says = lesson("n4", [step("q.1", { act: { type: "make", nodeId: "na" } })], { id: "l-q", aside: { eventId: "e1", after: null } });
  const making = () => begin(whole, e({ type: "lesson.started", lesson: { ...says, steps: [], status: "writing" } }), e({ type: "lesson.step", lessonId: "l-q", step: says.steps[0] }),
    e({ type: "lesson.ready", lesson: says }), e({ type: "slide.started", node: a }));

  it("isn't news when it's there, nor when it didn't work out: that step has the button", () => {
    const there = run(making(), e({ type: "slide.ready", node: ready(a) }), checked("na"), e({ type: "done", eventId: "e1" }));
    expect(currentStep(there.loop)?.id).toBe("q.1");
    expect(there.news).toEqual([]);
    expect(run(making(), e({ type: "slide.failed", node: failed(a) }), e({ type: "done", eventId: "e1" })).news).toEqual([]);
  });
  it("goes along as news when he goes on with his answer, until they open it or say not now", () => {
    const longer = { ...says, steps: [...says.steps, step("q.2"), step("q.3")] };
    const there = begin(whole, e({ type: "lesson.started", lesson: { ...says, steps: [], status: "writing" } }), e({ type: "lesson.ready", lesson: longer }), e({ type: "slide.started", node: a }),
      e({ type: "slide.ready", node: ready(a) }), checked("na"), e({ type: "done", eventId: "e1" }));
    const next: Action = { type: "teach", what: { type: "next" } }, back: Action = { type: "teach", what: { type: "back" } };
    expect(speaking(there)).toEqual([]);
    const on = run(there, next);
    expect(currentStep(on.loop)?.id).toBe("q.2");
    expect(combine(speaking(on))).toMatchObject([{ kind: "slides", slides: ["na"] }]);
    expect(combine(speaking(run(on, next, { type: "hush" })))).toMatchObject([{ kind: "slides", slides: ["na"] }]);
    // Said once: also when they look at that step again, have turned it down, or have opened it.
    expect(run(on, back, next).news).toHaveLength(1);
    expect(speaking(run(on, { type: "notNow" }, back, next))).toEqual([]);
    expect(speaking(run(on, { type: "goto", nodeId: "na" }))).toEqual([]);
    // Back to the lesson past it: they've sent it away.
    expect(speaking(run(there, { type: "teach", what: { type: "resume" } }))).toEqual([]);
  });
  it("is news when they've gone on in the meantime", () => {
    const s = run(making(), { type: "goto", nodeId: "n5" }, e({ type: "slide.ready", node: ready(a) }), checked("na"), e({ type: "done", eventId: "e1" }));
    expect(combine(speaking(s))).toMatchObject([{ kind: "slides", slides: ["na"] }]);
  });
});

describe("several things at once", () => {
  const c = branch("nc", "n4", "4.c", 3, { eventId: "e2", title: "Other" });
  const two = event.bind(null, "k2");
  it("are one message with a line per kind, however they interleave", () => {
    const base = run(opened(), asked(spot(), "k1"), e({ type: "accepted", eventId: "e1" }), asked(whole, "k2"), two({ type: "accepted", eventId: "e2" }),
      asked(whole, "k3"), { type: "goto", nodeId: "n5" });
    const all = interleavings<Action>([
      [e({ type: "slide.ready", node: ready(a) }), checked("na"), e({ type: "done", eventId: "e1" })],
      [two({ type: "slide.ready", node: ready(c) }), two({ type: "answer.done", answer: answer("x2", "n4", "e2", { text: "B", status: "ready" }) }), checked("nc"), two({ type: "done", eventId: "e2" })],
      [{ type: "askFailed", key: "k3", reason: "failed" }],
    ]);
    for (const order of all) {
      const lines = combine(speaking(run(base, ...order)));
      expect(lines.map((l) => [l.kind, l.items.length, [...l.slides].sort()])).toEqual([["answer", 1, []], ["slides", 2, ["na", "nc"]], ["failed", 1, []]]);
    }
  });

  it("leaves the rest when one of them has been opened", () => {
    const s = run(opened(), asked(whole, "k1"), e({ type: "accepted", eventId: "e1" }), asked(whole, "k2"), two({ type: "accepted", eventId: "e2" }), { type: "goto", nodeId: "n5" },
      e({ type: "slide.ready", node: ready(a) }), checked("na"), e({ type: "done", eventId: "e1" }),
      two({ type: "slide.ready", node: ready(c) }), checked("nc"), two({ type: "done", eventId: "e2" }));
    expect(combine(speaking(s))).toMatchObject([{ kind: "slides", slides: ["na", "nc"] }]);
    expect(combine(speaking(run(s, { type: "goto", nodeId: "na" })))).toMatchObject([{ kind: "slides", slides: ["nc"] }]);
  });
});

describe("nothing but the student changes the slide", () => {
  /** A small fixed generator, so a failure can be run again. */
  function random(seed: number) {
    return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  }

  it("not in any of 400 random sessions of 120 events", () => {
    const slides = ["e1", "e2", "e3"].flatMap((eventId, i) => [1, 2].map((k) => branch(`s${i}${k}`, "n4", `4.${"abcdef"[i * 2 + k - 1]}`, i * 2 + k, { eventId })));
    let news = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const r = random(seed);
      const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
      let s = opened();
      for (let i = 0; i < 120; i++) {
        const key = pick(["k1", "k2", "k3"]);
        const eventId = `e${key[1]}`;
        const slide = pick(slides.filter((n) => n.eventId === eventId));
        const said = answer(`x${key[1]}`, "n4", eventId);
        const actions: Action[] = [
          ...(s.asks.some((x) => x.key === key) ? [] : [{ type: "asked", key, at: i, event: askOn("n4", { selection: pick([spot(), whole]), source: pick(["popover", "chat"]) }) } as Action]),
          event(key, { type: "accepted", eventId }),
          event(key, { type: "answer.started", answer: said }), event(key, { type: "answer.done", answer: { ...said, text: "x", status: pick(["ready", "failed"]) } }),
          event(key, { type: "slide.started", node: slide }), event(key, { type: "slide.ready", node: ready(slide) }), event(key, { type: "slide.failed", node: failed(slide) }),
          event(key, { type: "done", eventId }), event(key, { type: "error", message: "x" }),
          checked(slide.id), { type: "askLost", key }, { type: "askFailed", key, reason: "failed" },
          { type: "nodeBusy", nodeId: slide.id, retry: r() < 0.5 }, { type: "nodeArrived", node: ready(slide) }, { type: "nodeFailed", nodeId: slide.id },
          { type: "promoting", answerId: said.id }, { type: "promoted", answerId: said.id, node: ready(slide) }, { type: "promoteFailed", answerId: said.id },
          { type: "synced", now: i, view: view([...trunk, ...slides.filter(() => r() < 0.5).map((n) => (r() < 0.5 ? ready(n) : n))], { asks: ["e1", "e2"].map((x) => savedAsk(x, "n4")) }) },
          { type: "loaded", now: i, at: "n3", view: view(trunk) },
          { type: "openReply", key }, { type: "closeReply" }, { type: "escape" }, { type: "hush" }, { type: "notNow" }, { type: "select", selection: spot() },
          { type: "panel", panel: pick(["chat", "tree", "answers"] as const), open: r() < 0.5 },
        ];
        const action = pick(actions);
        const here = s.currentId;
        s = reduce(s, action);
        expect(s.currentId, `seed ${seed}, event ${i}: ${JSON.stringify(action)}`).toBe(here);
        if (r() < 0.1) s = reduce(s, { type: "goto", nodeId: pick(s.nodes).id });
      }
      news += s.news.length;
    }
    expect(news).toBeGreaterThan(400);
  });
});
