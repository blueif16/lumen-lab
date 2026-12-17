// The chat has everything in the order it happened, and what the companion is busy with has one answer for the whole page.
import { describe, expect, it } from "vitest";
import { transcriptOf } from "../../components/deck/transcript";
import { doingOf } from "../../components/guide/doing";
import type { AskRun, Exchange } from "../../lib/client/session-store";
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
  it("lesson, question with its steps, lesson again, the next slide. Steps they haven't seen aren't in it", () => {
    const at = { a: 10, b: 20, q1: 40, q2: 50, c: 60, x: 70 };
    expect(read(transcriptOf(loop, nodes, [asked("e1", "n1", 30)], { at, picked: {} }))).toEqual(["ab", "e1(q1q2)", "c", "x"]);
  });
  it("after a reload nobody knows when a step was seen, but it still comes before or after its slide's questions", () => {
    expect(read(transcriptOf(loop, nodes, [asked("e1", "n1", 30)], { at: {}, picked: {} }))).toEqual(["x", "ab", "e1(q1q2)", "c"]);
  });
  it("the steps of an answer are all there as soon as they're written", () => {
    const writing = { ...loop, seen: { n1: ["a", "q1"] } };
    expect(read(transcriptOf(writing, nodes, [asked("e1", "n1", 30)], { at: { a: 10, q1: 40 }, picked: {} }))).toEqual(["a", "e1(q1q2)"]);
  });
});

describe("what he's busy with", () => {
  const quiet = { loop: { ...loop, asides: {} }, nodes, talk: [], listens: false, hears: false, isOver: false };
  const run = (phase: "working" | "done") => ({ key: "k", event: asked("k", "n1", 1).ask, eventId: "e1", at: 1, phase, nodeIds: [], error: null }) as Partial<AskRun> as AskRun;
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
