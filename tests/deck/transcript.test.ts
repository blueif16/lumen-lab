// The chat has everything in the order it happened, and what the companion is busy with has one answer for the whole page.
import { describe, expect, it } from "vitest";
import { notedBefore, noteNow, stepKey, transcriptOf } from "../../components/deck/transcript";
import { doingOf } from "../../components/guide/doing";
import type { Exchange } from "../../lib/client/session-store";
import { initialLoop, type LoopState } from "../../lib/lesson/loop";
import type { Lesson, LessonStep, TreeNode } from "../../lib/types";

const node = (id: string, order: number): TreeNode => ({
  id, sessionId: "s", parentId: null, kind: "trunk", slideId: id, label: String(order), order, title: id, status: "ready", html: "", summary: "",
  eventId: null, template: null, repairs: 0, fallback: false, error: null, answers: [],
});
const nodes = [node("n1", 1), node("n2", 2)];
const step = (id: string): LessonStep => ({ id, say: id, move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, detour: false, anchors: [] });
const lesson = (id: string, nodeId: string, steps: string[], aside?: string, status: Lesson["status"] = "ready"): Lesson =>
  ({ id, nodeId, version: 1, status, steps: steps.map(step), ...(aside && { aside: { eventId: aside, after: null } }) });
const asked = (key: string, nodeId: string, at: number, patch: Partial<Exchange> = {}): Exchange => ({
  key, nodeId, at, ask: { nodeId, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "why?", source: "chat" },
  run: null, answer: null, cards: [], promoted: null, ...patch,
});
const loop: LoopState = {
  ...initialLoop, nodeId: "n1", lessons: { n1: lesson("l1", "n1", ["a", "b", "c", "d"]), n2: lesson("l2", "n2", ["x"]) },
  asides: { n1: [lesson("q", "n1", ["q1", "q2"], "e1")] }, seen: { n1: ["a", "b", "q1", "q2", "c"], n2: ["x"] },
};
const read = (items: ReturnType<typeof transcriptOf>) => items.map((i) => (i.type === "said" ? i.steps.map((s) => s.id).join("") : `${i.x.key}(${i.steps.map((s) => s.id).join("")})`));

describe("the transcript", () => {
  const at = (times: Record<string, number>) => ({ at: Object.fromEntries(Object.entries(times).map(([step, t]) => [`${step[0] === "q" ? "q" : step === "x" ? "l2" : "l1"} ${step}`, t])), picked: {} });
  it("lesson, question with its steps, lesson again, the next slide. Steps they haven't seen aren't in it", () => {
    expect(read(transcriptOf(loop, nodes, [asked("e1", "n1", 30)], at({ a: 10, b: 20, q1: 40, q2: 50, c: 60, x: 70 })))).toEqual(["ab", "e1(q1q2)", "c", "x"]);
  });
  it("after a reload nobody knows when a step was seen, but it still comes before or after its slide's questions, and after the slide before", () => {
    expect(read(transcriptOf(loop, nodes, [asked("e1", "n1", 30)], at({})))).toEqual(["ab", "e1(q1q2)", "c", "x"]);
    // They were on the second slide when they went back and asked.
    const later = { ...loop, seen: { n1: ["a", "b", "c", "q1", "q2"], n2: ["x"] } };
    expect(read(transcriptOf(later, nodes, [asked("e1", "n1", 30)], at({})))).toEqual(["abc", "x", "e1(q1q2)"]);
    // What came up since then comes after all of it.
    expect(read(transcriptOf({ ...loop, seen: { n1: ["a", "b", "c", "d"], n2: ["x"] } }, nodes, [], at({ c: 900, d: 910 })))).toEqual(["ab", "x", "cd"]);
  });
  it("the steps of an answer are all there as soon as they're written", () => {
    const writing = { ...loop, seen: { n1: ["a", "q1"] } };
    expect(read(transcriptOf(writing, nodes, [asked("e1", "n1", 30)], at({ a: 10, q1: 40 })))).toEqual(["a", "e1(q1q2)"]);
  });

  describe("the steps of every lesson have the same names", () => {
    // What the server writes: s1, s2 and so on, on every slide.
    const both: LoopState = { ...initialLoop, lessons: { n1: lesson("l1", "n1", ["s1", "s2"]), n2: lesson("l2", "n2", ["s1", "s2"]) } };
    const on = (nodeId: string, stepId: string, picked: number | null, seen: LoopState["seen"]): LoopState =>
      ({ ...both, nodeId, playing: true, picked, seen, places: { [nodeId]: { nodeId, lessonId: both.lessons[nodeId].id, stepId, done: false } } });
    const walk: [LoopState, number][] = [
      [on("n1", "s1", null, { n1: ["s1"] }), 10], [on("n1", "s2", null, { n1: ["s1", "s2"] }), 20], [on("n1", "s2", 0, { n1: ["s1", "s2"] }), 25],
      [on("n2", "s1", null, { n1: ["s1", "s2"], n2: ["s1"] }), 30], [on("n2", "s2", 2, { n1: ["s1", "s2"], n2: ["s1", "s2"] }), 40],
    ];
    const noted = walk.reduce((was, [l, now]) => noteNow(was, l, now), notedBefore(initialLoop));
    const names = (items: ReturnType<typeof transcriptOf>) => items.map((i) => `${i.type === "said" ? i.nodeId : ""} ${i.steps.map((s) => s.id).join("")}`);
    it("one slide after the other", () => {
      expect(names(transcriptOf(walk.at(-1)![0], nodes, [], noted))).toEqual(["n1 s1s2", "n2 s1s2"]);
    });
    it("each question keeps the answer they picked there", () => {
      expect(noted.picked).toEqual({ [stepKey(both, "n1", "s2")]: 0, [stepKey(both, "n2", "s2")]: 2 });
    });
    it("after a reload the last hours are known, and what they come back to stays where it was", () => {
      const saved = { ...walk.at(-1)![0], cameUp: { n1: [{ lessonId: "l1", stepId: "s1", at: 10 }, { lessonId: "l1", stepId: "s2", at: 20 }], n2: [{ lessonId: "l2", stepId: "s1", at: 30 }, { lessonId: "l2", stepId: "s2", at: 40 }] } };
      const again = noteNow(notedBefore(saved), on("n1", "s1", null, saved.seen), 900);
      expect(names(transcriptOf(saved, nodes, [asked("e", "n1", 25)], again))).toEqual(["n1 s1s2", " ", "n2 s1s2"]);
      expect(noteNow(notedBefore({ ...saved, cameUp: {} }), on("n1", "s1", null, saved.seen), 900).at["l1 s1"]).toBeNull();
    });
  });
});

describe("what he's busy with", () => {
  const quiet = { loop: { ...loop, asides: {} }, nodes, talk: [], listens: false, hears: false, isOver: false };
  const run = (phase: "working" | "done") => ({ key: "k", event: asked("k", "n1", 1).ask, eventId: "e1", at: 1, phase, nodeIds: [], error: null });
  const coming = { key: "c", label: "1.a", title: "", nodeId: "b", status: "pending" as const };
  it("nothing, listening, hearing a sentence, and thinking about it", () => {
    expect(doingOf(quiet)).toBeNull();
    expect(doingOf({ ...quiet, listens: true })).toBe("listening");
    expect(doingOf({ ...quiet, listens: true, hears: true, isOver: true })).toBe("thinking");
    // They go on while he's still at the last question.
    expect(doingOf({ ...quiet, loop: { ...quiet.loop, asking: true }, listens: true, hears: true })).toBe("listening");
  });
  it("from the question to the last word and the last slide", () => {
    expect(doingOf({ ...quiet, talk: [asked("k", "n1", 1, { run: run("working") })] })).toBe("thinking");
    const writing = { ...loop, asides: { n1: [lesson("q", "n1", ["q1"], "e1", "writing")] } };
    expect(doingOf({ ...quiet, loop: writing, talk: [asked("k", "n1", 1, { run: run("working"), shown: true })], listens: true })).toBe("answering");
    expect(doingOf({ ...quiet, talk: [asked("k", "n1", 1, { run: run("working"), shown: true, cards: [coming] })] })).toBe("making");
  });
});
