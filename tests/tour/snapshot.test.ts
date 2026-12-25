// What the tour reads from a real teaching loop, and the events it finds between two readings.
import { describe, expect, it } from "vitest";
import { initialState, type SessionState } from "../../lib/client/session-store";
import type { LoopAction } from "../../lib/lesson/loop";
import { EMPTY, eventsBetween, snapshot, talkedAbout, type Snap } from "../../lib/tour/snapshot";
import type { Lesson, LessonStep, TreeNode } from "../../lib/types";
import { branch, node } from "../deck/fixtures";
import { anchor, lesson, step, student, target } from "../lesson/fixtures";

const trunk = [node("n1", "1"), node("n2", "2")];
const own = () => [lesson("n1", ["s1", "s2", "s3"]), lesson("n2", ["t1", "t2"])];
const answer = (nodeId: string, q: string, steps: (string | LessonStep)[], patch: Partial<Lesson> = {}) =>
  lesson(nodeId, steps, { id: `l-${q}`, aside: { eventId: q, after: null }, ...patch });
const answered = (nodeId: string, q: string, ...steps: string[]): LoopAction[] => [
  { type: "asking", on: true }, { type: "lesson", lesson: answer(nodeId, q, [], { status: "writing" }) },
  { type: "step", lessonId: `l-${q}`, step: step(steps[0]) }, { type: "asking", on: false }, { type: "lesson", lesson: answer(nodeId, q, steps) },
];

type Me = ReturnType<typeof student>;
const state = (me: Me, patch: Partial<SessionState> = {}): SessionState => ({ ...initialState, nodes: me.nodes, loop: me.s, ...patch });
/** What the tour sees after these actions, from the reading before them. */
function seen(me: Me, ...actions: (LoopAction | "next" | "back")[]) {
  const before = snapshot(state(me));
  me.do(...actions);
  const after = snapshot(state(me));
  return { before, after, events: eventsBetween(before, after).map((e) => e.type) };
}

describe("reading the session", () => {
  it("a lesson step: where it is, nothing aside", () => {
    const me = student(trunk, own()).do("next");
    expect(snapshot(state(me))).toMatchObject({ nodeId: "n1", stepId: "s2", at: 1, aside: false, answer: null, teaching: true });
  });

  it("an answer on screen: aside, and which answer", () => {
    const me = student(trunk, own()).do("next", ...answered("n1", "q", "q1", "q2"));
    expect(snapshot(state(me))).toMatchObject({ stepId: "q1", aside: true, answer: "l-q" });
  });

  it("questions and slides made, as the store has them", () => {
    const me = student(trunk, own());
    const made = branch("b1", "n1", "1.a", 1, { status: "ready", html: "x" });
    const asks = [{ key: "k1", event: { nodeId: "n1", selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "why", source: "popover" }, eventId: null, at: 0, phase: "failed", nodeIds: [], error: "failed" }] as SessionState["asks"];
    const snap = snapshot(state(me, { nodes: [...trunk, made], asks }));
    expect(snap.asks).toEqual([{ key: "k1", source: "popover", failed: true }]);
    expect(snap.made).toEqual([{ id: "b1", ready: true }]);
  });
});

describe("what happened between two readings", () => {
  it("→ on a lesson step: forward", () => {
    expect(seen(student(trunk, own()), "next").events).toEqual(["forward"]);
  });

  it("→ on the last step: the next slide is forward too", () => {
    expect(seen(student(trunk, own()).do("next", "next"), "next").events).toEqual(["forward"]);
  });

  it("← isn't going on", () => {
    expect(seen(student(trunk, own()).do("next"), "back").events).toEqual([]);
  });

  it("an answer beginning on the slide: answered, not forward", () => {
    expect(seen(student(trunk, own()).do("next"), ...answered("n1", "q", "q1", "q2")).events).toEqual(["answered"]);
  });

  it("Resume from an answer: resumed", () => {
    const me = student(trunk, own()).do("next", ...answered("n1", "q", "q1", "q2"));
    expect(seen(me, { type: "resume" }).events).toEqual(["resumed"]);
  });

  it("→ past the end of an answer: resumed, not forward", () => {
    const me = student(trunk, own()).do("next", ...answered("n1", "q", "q1"));
    expect(seen(me, "next").events).toEqual(["resumed"]);
  });

  it("→ inside an answer is going on too: it's the same key", () => {
    const me = student(trunk, own()).do("next", ...answered("n1", "q", "q1", "q2"));
    expect(seen(me, "next").events).toEqual(["forward"]);
  });

  it("a step that came by itself isn't theirs", () => {
    const prev: Snap = { ...EMPTY, nodeId: "n1", stepId: "s1", at: 0, row: 0 };
    expect(eventsBetween(prev, { ...prev, stepId: "s2", at: 1, row: 1 })).toEqual([]);
  });

  it("questions: a new one, and one that failed", () => {
    const a = { key: "k1", source: "voice" as const, failed: false };
    expect(eventsBetween(EMPTY, { ...EMPTY, asks: [a] })).toEqual([{ type: "asked", source: "voice" }]);
    expect(eventsBetween({ ...EMPTY, asks: [a] }, { ...EMPTY, asks: [{ ...a, failed: true }] })).toEqual([{ type: "askFailed" }]);
  });

  it("a slide made: made, ready, and opened when they go to it", () => {
    const before: Snap = { ...EMPTY, nodeId: "n1", stepId: "s1" };
    expect(eventsBetween(before, { ...before, made: [{ id: "b1", ready: false }] })).toEqual([{ type: "made", nodeId: "b1" }]);
    const waiting = { ...before, made: [{ id: "b1", ready: false }] };
    expect(eventsBetween(waiting, { ...waiting, made: [{ id: "b1", ready: true }] })).toEqual([{ type: "ready", nodeId: "b1" }]);
    const ready = { ...before, made: [{ id: "b1", ready: true }] };
    expect(eventsBetween(ready, { ...ready, nodeId: "b1", stepId: null })).toEqual([{ type: "opened", nodeId: "b1" }]);
  });
});

describe("Play, and what the tour needs from it", () => {
  const play = (start: boolean): LoopAction => ({ type: "pace", play: true, gap: 500, start });

  it("Play opened paused, then started: play, and whether he waits", () => {
    const me = student(trunk, own()).do(play(false));
    expect(snapshot(state(me))).toMatchObject({ play: true, paused: true });
    me.do({ type: "hold", on: false } as LoopAction);
    expect(snapshot(state(me))).toMatchObject({ play: true, paused: false });
  });

  it("started before his lesson had come: he isn't waiting to be started again", () => {
    const me = student(trunk, []).do(play(false));
    expect(snapshot(state(me))).toMatchObject({ play: true, paused: true });
    me.do({ type: "hold", on: false } as LoopAction);
    expect(snapshot(state(me))).toMatchObject({ play: true, paused: false });
  });

  it("he waits for them in Play only once he has said a step that asks something of them", () => {
    const asking = step("s1", { act: { type: "offer", options: [{ label: "Why?", question: "Why?" }] } } as Partial<LessonStep>);
    const me = student(trunk, [lesson("n1", [asking, "s2"])]).do({ type: "targets", nodeId: "n1", targets: [] }, play(true));
    expect(snapshot(state(me)).waits).toBe(false);
    me.do({ type: "voiced", key: "n1 s1 say", word: "done" });
    expect(snapshot(state(me)).waits).toBe(true);
    const plain = student(trunk, own()).do({ type: "targets", nodeId: "n1", targets: [] }, play(true), { type: "voiced", key: "n1 s1 say", word: "done" });
    expect(snapshot(state(plain)).waits).toBe(false);
    expect(snapshot(state(me)).offersSlide).toBe(false);
  });

  it("an offer to make a slide, when one of his offers has a format", () => {
    const game = step("s1", { act: { type: "offer", options: [{ label: "Make the order game", question: null, format: "order" }, { label: "Just continue", question: null, format: null }] } } as Partial<LessonStep>);
    const me = student(trunk, [lesson("n1", [game])]).do({ type: "targets", nodeId: "n1", targets: [] });
    expect(snapshot(state(me)).offersSlide).toBe(true);
  });

  it("a line said out loud to its end: said, once", () => {
    const me = student(trunk, own()).do(play(true));
    expect(seen(me, { type: "voiced", key: "n1 s1 say", word: 3 }).events).toEqual([]);
    expect(seen(me, { type: "voiced", key: "n1 s1 say", word: "done" }).events).toEqual(["said"]);
    expect(seen(me, { type: "voiced", key: "n1 s1 say", word: "done" }).events).toEqual([]);
  });

  it("a game played to the end: played, with its slide", () => {
    const me = student(trunk, own());
    const move = { item: "Right atrium", right: true, tries: 1, got: 1, total: 2 };
    expect(seen(me, { type: "play", nodeId: "n1", play: { ...move, done: false } }).events).toEqual([]);
    const { after, events } = seen(me, { type: "play", nodeId: "n1", play: { ...move, got: 2, done: true } });
    expect(events).toEqual(["played"]);
    expect(eventsBetween(EMPTY, after)).toContainEqual({ type: "played", nodeId: "n1" });
  });

  it("which of the course's slides they're on, also on a slide made from it", () => {
    const made = branch("b1", "n2", "2.a", 1, { status: "ready", html: "x" });
    const me = student([...trunk, made], own());
    expect(snapshot(state(me)).slide).toBe(1);
    me.do({ type: "goto", nodeId: "b1" } as LoopAction);
    expect(snapshot(state(me)).slide).toBe(2);
  });
});

describe("what he's talking about", () => {
  it("the box of the thing he points at", () => {
    const t = target(3, "the title");
    const nodes: TreeNode[] = trunk;
    const me = student(nodes, [lesson("n1", [step("s1", { move: "point", at: 3, anchors: [anchor(t)] })])]);
    me.do({ type: "targets", nodeId: "n1", targets: [t] } as LoopAction);
    expect(talkedAbout(me.s)).toEqual([t.bbox]);
  });

  it("nothing when no step is on", () => {
    expect(talkedAbout(student(trunk, []).s)).toEqual([]);
  });
});

describe("the board", () => {
  it("opening a board over the deck and closing it are events", () => {
    expect(eventsBetween(EMPTY, { ...EMPTY, board: "b_1" })).toEqual([{ type: "boardOpened", boardId: "b_1" }]);
    expect(eventsBetween({ ...EMPTY, board: "b_1" }, EMPTY)).toEqual([{ type: "boardClosed" }]);
    expect(eventsBetween({ ...EMPTY, board: "b_1" }, { ...EMPTY, board: "b_1" })).toEqual([]);
  });
});
