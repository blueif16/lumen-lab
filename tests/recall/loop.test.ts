// The questions that come back, in the loop: offered before anything new, one at a time, skippable, and then the lesson.
import { describe, expect, it } from "vitest";
import { currentStep, goesBack, initialLoop, lessonsToAsk, loop, memoryOf, askedBefore, canAskAgain, slideEnd, trackOf, type LoopAction, type LoopState } from "../../lib/lesson/loop";
import type { RecallStream } from "../../lib/recall/types";
import type { LessonStep, TreeNode } from "../../lib/types";
import { lesson, step, student } from "../lesson/fixtures";

const node = (id: string, order: number): TreeNode => ({ id, parentId: null, kind: "trunk", order, label: String(order), title: `T${order}`, status: "ready" }) as TreeNode;
const nodes = [node("n1", 1), node("n2", 2)];
const options = [{ label: "yes", right: true, reply: "Right." }, { label: "no", right: false, reply: "Not quite." }];
const question = (id: string): LessonStep => step(id, { act: { type: "choose", options } });
const stream = (why: "back" | "end" = "back", nodeId = "n1"): RecallStream => ({
  why, about: { "r_a.1": { order: 1, title: "T1" } },
  lesson: { id: "q", nodeId, aside: { eventId: "recall:e", after: null }, version: 1, status: "ready", steps: [question("r_a.1"), question("r_b.2")] },
});
const own = [lesson("n1", ["s1", "s2", "s3"]), lesson("n2", ["t1", "t2"])];
const opened = (over: Partial<Extract<LoopAction, { type: "opened" }>> = {}): LoopAction => ({ type: "opened", nodeId: "n1", teaching: true, lessons: [], places: [], memory: null, fresh: false, ...over });
/** The page of a course that is opened again: the lesson arrives after it has looked, and they press "Go on" at once. */
const back = (lessons = own) => student(nodes, []).do(opened(), { type: "look" }, { type: "goto", nodeId: "n1", teach: true }, ...lessons.map((l) => ({ type: "lesson", lesson: l }) as const));

describe("coming back", () => {
  it("looks for due questions before today's lesson begins, and goes on at once when there are none", () => {
    const me = back();
    expect(me.at).toBe("n1");
    expect(me.do({ type: "recall", stream: null }).at).toBe("n1 s1");
  });

  it("still offers them when they come late, as long as nothing has begun", () => {
    const waiting = student(nodes, []).do({ type: "recall", stream: null }, { type: "recall", stream: stream() });
    expect(waiting.s.recall?.phase).toBe("offered");
    const begun = back().do({ type: "recall", stream: null }, { type: "recall", stream: stream() });
    expect(begun.s.recall).toBeNull();
    expect(begun.at).toBe("n1 s1");
  });

  it("offers them, asks one at a time, and then the lesson begins", () => {
    const me = back().do({ type: "recall", stream: stream() });
    expect(me.at).toBe("n1");
    expect(me.s.resumes).toBe(true);
    me.do({ type: "goto", nodeId: "n1", teach: true });
    expect(me.at).toBe("n1 r_a.1");
    expect(askedBefore(me.s)).toEqual({ order: 1, title: "T1" });
    me.do({ type: "choose", option: 1 });
    expect(me.s.reply).toBe("wrong");
    me.do({ type: "choose", option: 0 }, "next");
    expect(me.at).toBe("n1 r_b.2");
    me.do({ type: "choose", option: 0 });
    expect(goesBack(me.s)).toBe(true);
    expect(trackOf(me.s, { nodes, now: 0 }).more).toBe(true);
    expect(me.do("next").at).toBe("n1 s1");
    expect(me.s.recall).toBeNull();
    expect(me.do("next").at).toBe("n1 s2");
    expect(me.events.flatMap((e) => (e.type === "chose" ? [`${e.stepId} ${e.right}`] : []))).toEqual(["r_a.1 false", "r_a.1 true", "r_b.2 true"]);
  });

  it("on a unit opened on purpose, where nobody has been, the lesson begins without a press and never offers to go on from last time", () => {
    const lessons = own.map((l) => ({ type: "lesson", lesson: l }) as const);
    const begins = (due: boolean, over = {}) => student(nodes, []).do(opened({ nodeId: "n2", begins: { pressed: true, due }, ...over }), { type: "look" }, ...lessons);
    // Nothing is due: the first sentence doesn't wait for the look.
    expect(begins(false).at).toBe("n2 t1");
    // Something may be due: it's looked for first, and then the lesson begins by itself.
    const me = begins(true);
    expect([me.at, me.s.resumes]).toEqual(["n2", false]);
    expect(me.do({ type: "recall", stream: null }).at).toBe("n2 t1");
    const asked = begins(true).do({ type: "recall", stream: stream("back", "n2") });
    expect([asked.at, asked.s.recall?.phase]).toEqual(["n2", "offered"]);
    expect(asked.do({ type: "skipRecall" }).at).toBe("n2 t1");
    // They have been here after all, so he offers to go on, as always.
    const been = { places: [{ nodeId: "n2", lessonId: "l-n2", stepId: "t1", done: false }], lessons: own };
    expect(begins(false, been).s.resumes).toBe(true);
    // Without teaching there is no lesson to begin.
    expect(begins(false, { teaching: false }).at).toBe("n2");
  });

  it("lets them say not now, and the server hears of it", () => {
    const me = back().do({ type: "recall", stream: stream() }, { type: "skipRecall" });
    expect(me.at).toBe("n1 s1");
    expect(me.events[0]).toMatchObject({ type: "left", lessonId: "q", stepId: "r_a.1" });
    expect(me.do("next").at).toBe("n1 s2");
  });

  it("goes back to where the lesson was left, also when they stop in the middle", () => {
    let s = loop(initialLoop, { type: "opened", nodeId: "n1", teaching: true, lessons: own, places: [{ nodeId: "n1", lessonId: "l-n1", stepId: "s2", done: false }], memory: { seen: { n1: ["s1", "s2"] }, outbox: [] }, fresh: false }, { nodes, now: 1 });
    s = loop(s, { type: "look" }, { nodes, now: 1 });
    expect(s.recall).toEqual({ phase: "asking", why: "back", holds: true });
    const go = (a: Parameters<typeof loop>[1]) => { s = loop(s, a, { nodes, now: 2 }); return currentStep(s)?.id; };
    go({ type: "recall", stream: stream() });
    expect(go({ type: "next" })).toBe("r_a.1");
    expect(go({ type: "resume" })).toBe("s2");
    expect(s.recall).toBeNull();
    expect(go({ type: "next" })).toBe("s3");
  });

  it("doesn't call them back once the lesson has begun, or from another slide", () => {
    const me = back().do("next");
    expect(me.at).toBe("n1 s1");
    expect(me.do({ type: "recall", stream: stream() }).at).toBe("n1 s1");
    const away = back().do({ type: "goto", nodeId: "n2", teach: true }, { type: "recall", stream: stream() });
    expect(away.s.recall).toBeNull();
    expect(away.at).toBe("n2 t1");
  });

  it("goes on with the rest after an answer about one of them", () => {
    const me = back().do({ type: "recall", stream: stream() }, "next", { type: "choose", option: 0 });
    const answer = { ...lesson("n1", ["q.1"]), id: "ans", aside: { eventId: "ev", after: "r_a.1" } };
    me.do({ type: "asking", on: true }, { type: "lesson", lesson: answer });
    if (me.at !== "n1 q.1") me.do("next");
    expect(me.at).toBe("n1 q.1");
    me.do("next");
    expect(me.at).toBe("n1 r_b.2");
    expect(me.do("next").at).toBe("n1 s1");
  });

  it("comes back to the question they asked him about, also the last one, as long as they haven't answered it", () => {
    const me = back().do({ type: "recall", stream: stream() }, "next");
    const ask = (id: string, after: string) => {
      me.do({ type: "asking", on: true }, { type: "lesson", lesson: { ...lesson("n1", [`${id}.1`]), id, aside: { eventId: `ev-${id}`, after } } });
      if (me.at !== `n1 ${id}.1`) me.do("next");
      expect(me.at).toBe(`n1 ${id}.1`);
    };
    ask("a1", "r_a.1");
    expect(me.do("next").at).toBe("n1 r_a.1");
    me.do({ type: "choose", option: 0 }, "next");
    expect(me.at).toBe("n1 r_b.2");
    ask("a2", "r_b.2");
    expect(goesBack(me.s)).toBe(true);
    expect(me.do({ type: "resume" }).at).toBe("n1 r_b.2");
    // Pressing on without an answer leaves it: that was their choice.
    expect(me.do("next").at).toBe("n1 s1");
  });

  it("doesn't hold up a new session: the lesson begins as soon as it's there", () => {
    const me = student(nodes, []).do({ type: "look" }, { type: "lesson", lesson: own[0] });
    expect(me.at).toBe("n1 s1");
    expect(me.do({ type: "recall", stream: stream() }).at).toBe("n1 s1");
    expect(me.events.some((e) => e.type === "left")).toBe(false); // nobody saw them, so they still come another time
    // It's still being written, so there is time for them.
    expect(student(nodes, []).do({ type: "look" }, { type: "recall", stream: stream() }).s.recall?.phase).toBe("offered");
  });

  it("counts them as turned down when they go to another slide instead", () => {
    const me = back().do({ type: "recall", stream: stream() }, { type: "goto", nodeId: "n2", teach: true });
    expect(me.at).toBe("n2 t1");
    expect(me.events[0]).toMatchObject({ type: "left", nodeId: "n1", lessonId: "q" });
  });

  it("looks again after a reload before they've begun, and never shows them as the answer to something", () => {
    const me = back().do({ type: "recall", stream: stream() });
    const memory = memoryOf(me.s);
    expect(memory.recall).toBeUndefined();
    const again = student(nodes, []).do(opened({ lessons: [...own, stream().lesson], memory }), { type: "look" });
    expect(again.s.recall?.phase).toBe("asking");
    // The server didn't answer in time, and they go on.
    expect(again.do({ type: "recall", stream: null }, { type: "goto", nodeId: "n1", teach: true }).at).toBe("n1 s1");
  });

  it("starts at the first one, also when the same ones had been left before", () => {
    const me = back().do({ type: "recall", stream: stream() }, "next", "next", { type: "resume" });
    expect(me.at).toBe("n1 s1");
    me.do(opened({ lessons: [...own, stream().lesson], memory: memoryOf(me.s), places: Object.values(me.s.places) }), { type: "look" }, { type: "recall", stream: stream() }, "next");
    expect(me.at).toBe("n1 r_a.1");
  });

  it("keeps the ones that are open over a reload", () => {
    const me = back().do({ type: "recall", stream: stream() }, "next");
    const memory = memoryOf(me.s);
    const places = Object.values(me.s.places);
    const s = loop(initialLoop, { type: "opened", nodeId: "n1", teaching: true, lessons: [...own, stream().lesson], places, memory, fresh: false }, { nodes, now: 1 });
    expect(s.recall?.phase).toBe("going");
    const on = loop(s, { type: "goto", nodeId: "n1", teach: true }, { nodes, now: 2 });
    expect(currentStep(on)?.id).toBe("r_a.1");
  });
});

describe("coming back to a course they were through with", () => {
  /** Both slides studied to the end, and then the page is loaded again on the last one. */
  const through = () => {
    const me = student(nodes, own).do({ type: "recall", stream: null }, ...Array(5).fill("next"));
    expect([me.at, me.s.ended]).toEqual(["n2", true]);
    return me.do(opened({ nodeId: "n2", lessons: own, places: Object.values(me.s.places), memory: memoryOf(me.s) }), { type: "look" });
  };

  it("he says that they're through, and the last slide isn't told again", () => {
    const me = through();
    expect([me.at, me.s.ended, me.s.resumes]).toEqual(["n2", true, false]);
    expect(me.do("next").s.ended).toBe(true);
    expect(me.at).toBe("n2");
    expect(me.do("back").at).toBe("n2 t2");
  });

  it("brings the questions that are due, and is at the end again after them, or after not now", () => {
    const offered = () => through().do({ type: "recall", stream: stream("back", "n2") });
    expect([offered().s.ended, offered().s.recall?.phase]).toEqual([false, "offered"]);
    const no = offered().do({ type: "skipRecall" });
    expect([no.at, no.s.ended]).toEqual(["n2", true]);
    const yes = offered().do("next");
    expect(yes.at).toBe("n2 r_a.1");
    // They still count as through with it while he asks.
    expect(yes.s.places.n2.done).toBe(true);
    yes.do({ type: "choose", option: 0 }, "next", { type: "choose", option: 0 }, "next");
    expect([yes.at, yes.s.ended, yes.s.places.n2.done]).toEqual(["n2", true, true]);
  });

  it("goes on to the slide after it once there is one: a unit has been made since", () => {
    const me = through();
    me.nodes = [...nodes, node("n3", 3)];
    const places = Object.values(me.s.places), more = [...own, lesson("n3", ["u1"])];
    const again = () => me.do(opened({ nodeId: "n2", lessons: more, places }));
    expect([again().s.resumes, me.s.ended]).toEqual([true, false]);
    expect(me.do({ type: "goto", nodeId: "n2", teach: true }).at).toBe("n3 u1");
    expect(again().do("next").at).toBe("n3 u1");
    // Opened on purpose, a slide they're through with is told again.
    expect(again().do({ type: "goto", nodeId: "n1", teach: true }).at).toBe("n1 s1");
  });
});

describe("the end of a course", () => {
  it("can ask the missed ones also when some were left in the middle on another slide", () => {
    const me = back().do({ type: "recall", stream: stream() }, "next", { type: "goto", nodeId: "n2", teach: true }, "next", "next");
    expect(me.s).toMatchObject({ ended: true, recall: { phase: "going" } });
    expect(canAskAgain(me.s)).toBe(true);
    const missed = { ...stream("end", "n2"), lesson: { ...stream("end", "n2").lesson, id: "q2" } };
    expect(me.do({ type: "askAgain" }, { type: "recall", stream: missed }).at).toBe("n2 r_a.1");
  });
  it("asks the missed ones once more, and is at the end again after them", () => {
    const me = student(nodes.slice(0, 1), own.slice(0, 1)).do({ type: "recall", stream: null }, "next", "next", "next");
    expect(me.s.ended).toBe(true);
    me.do({ type: "askAgain" }, { type: "recall", stream: stream("end") });
    expect(me.at).toBe("n1 r_a.1");
    expect(me.s.places.n1.done).toBe(true); // the slide is still finished, so the end counts it at once
    me.do("next", "next");
    expect(me.s.ended).toBe(true);
    expect(me.s.places.n1.done).toBe(true);
    expect(me.s.recall).toBeNull();
  });
});

describe("what the next lesson hears", () => {
  const asks = [lesson("n1", ["s1", question("s2"), "s3"]), own[1]];
  const wrong = () => student(nodes, asks).do({ type: "recall", stream: null }, "next", { type: "choose", option: 1 }, { type: "stayed", nodeId: "n1" });
  const ahead = (s: LoopState) => lessonsToAsk(s, { nodes, now: 0 });

  it("asks for the lesson ahead once more after a miss, until it has heard", () => {
    const me = wrong();
    expect(ahead(me.s)).toEqual(["n2"]);
    expect(ahead(me.do({ type: "heard", nodeId: "n1" }).s)).toEqual([]);
  });
  it("puts the new step in front, and leaves it out once the lesson has begun without it", () => {
    const next = lesson("n2", [step("o3"), "t1", "t2"], { version: 2 });
    const me = wrong().do({ type: "choose", option: 0 }, "next", { type: "lesson", lesson: next }, "next");
    expect(me.at).toBe("n2 o3");
    expect(me.do("next").at).toBe("n2 t1");
    const late = wrong().do({ type: "choose", option: 0 }, "next", "next");
    expect(late.at).toBe("n2 t1");
    expect(late.do({ type: "lesson", lesson: next }, "next").at).toBe("n2 t2");
  });
  it("doesn't ask again for what they got right", () => {
    expect(ahead(student(nodes, asks).do({ type: "recall", stream: null }, "next", { type: "choose", option: 0 }, { type: "stayed", nodeId: "n1" }).s)).toEqual([]);
  });
  it("says that they got it on their own only when he had shown them nothing else in between, as the server counts it", () => {
    const start = () => student(nodes, asks).do({ type: "recall", stream: null }, "next");
    expect(start().at).toBe("n1 s2");
    const right: LoopAction = { type: "choose", option: 0 };
    expect(slideEnd(start().do(right, "next").s)).toEqual({ open: 0, alone: 1 });
    // On past it without an answer, and back.
    expect(slideEnd(start().do("next", "back", right, "next").s)).toEqual({ open: 1, alone: 0 });
    expect(slideEnd(start().do("back", "next", right, "next").s)).toEqual({ open: 1, alone: 0 });
    // The page was loaded again in between.
    const me = start().do("next");
    me.do(opened({ lessons: asks, places: Object.values(me.s.places), memory: memoryOf(me.s) }), "back", right);
    expect(me.at).toBe("n1 s2");
    expect(slideEnd(me.do("next").s)).toEqual({ open: 1, alone: 0 });
  });
  it("says at the last step how the questions went", () => {
    const me = wrong().do({ type: "choose", option: 0 });
    expect(slideEnd(me.s)).toBeNull();
    expect(slideEnd(me.do("next").s)).toEqual({ open: 1, alone: 0 });
  });
});
