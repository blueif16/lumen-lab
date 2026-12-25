// What the check of an answer finds, on the page of the student who is looking at that answer: the page's own reducer, with the
// events as lib/agents/aside.ts sends them.
import { describe, expect, it } from "vitest";
import { currentStep, memoryOf, type LoopAction } from "../../lib/lesson/loop";
import type { Lesson, LessonStep, StepAct } from "../../lib/types";
import { node } from "../deck/fixtures";
import { lesson, step, student } from "../lesson/fixtures";

const own = (steps = ["s1", "s2", "s3", "s4", "s5"], version = 1) => lesson("n1", steps, { version });
const start = () => student([node("n1", "1"), node("n2", "2")], [own(), lesson("n2", ["t1"])]).do("next");
const answer = (q: string, steps: (string | LessonStep)[], patch: Partial<Lesson> = {}) => lesson("n1", steps, { id: `l-${q}`, aside: { eventId: q, after: "s2" }, ...patch });
/** They ask, and these steps come one by one. The answer is still being written. */
const coming = (q: string, ...steps: (string | LessonStep)[]): LoopAction[] => [
  { type: "asking", on: true }, { type: "lesson", lesson: answer(q, [], { status: "writing" }) },
  ...steps.map((s): LoopAction => ({ type: "step", lessonId: `l-${q}`, step: typeof s === "string" ? step(s) : s })), { type: "asking", on: false },
];
const over = (q: string, ...steps: (string | LessonStep)[]): LoopAction => ({ type: "lesson", lesson: answer(q, steps) });
const changed = (steps: string[], version: number): LoopAction => ({ type: "changed", lesson: own(steps, version), after: "s2" });
type Student = ReturnType<typeof student>;
const now = (me: Student) => currentStep(me.s)!;
const lessonSteps = (me: Student) => me.s.lessons.n1.steps.map((s) => s.id);

const asked: StepAct = { type: "choose", options: [{ label: "The cell", right: true, reply: "Good." }, { label: "The salt", right: false, reply: "Hm." }] };
const offer: StepAct = { type: "offer", options: [{ label: "The cell", question: "The cell", format: null }, { label: "The salt", question: "The salt", format: null }] };

describe("the step they are looking at, once it has been checked", () => {
  it("gets the mark that the check gave it, or loses the one he gave it himself", () => {
    const me = start().do(...coming("q", step("q1", { added: "the raisin" })));
    expect(now(me).added).toBe("the raisin");
    me.do(over("q", step("q1")));
    expect([me.at, now(me).added]).toEqual(["n1 q1", undefined]);
    me.do(...coming("r", "r1"), over("r", step("r1", { added: "what kidneys do" })));
    expect([me.at, now(me).added]).toEqual(["n1 r1", "what kidneys do"]);
  });

  it("never changes its words", () => {
    const me = start().do(...coming("q", "q1"), over("q", step("q1", { say: "Something else.", added: "x" }), "q2"));
    expect([now(me).say, now(me).added]).toEqual(["Words of q1", undefined]);
    expect(me.do("next").at).toBe("n1 q2");
  });

  it("marks nothing any more when it asked what they meant", () => {
    const me = start().do(...coming("q", step("q1", { act: asked })), over("q", step("q1", { act: offer })));
    expect(now(me).act).toEqual(offer);
  });

  it("stays as it was for somebody who has picked already", () => {
    const me = start().do(...coming("q", step("q1", { act: asked })), { type: "choose", option: 1 }, over("q", step("q1", { act: offer })));
    expect([now(me).act, me.s.reply]).toEqual([asked, "wrong"]);
  });
});

describe("the steps an answer stands in for", () => {
  it("aren't kept because of an earlier answer that was left: this one has said them", () => {
    const me = start().do(...coming("q", "q1", "q2"), over("q", "q1", "q2"), { type: "resume" });
    me.do(...coming("r", "r1"), over("r", "r1"), changed(["s1", "s2", "s5"], 2));
    expect(lessonSteps(me)).toEqual(["s1", "s2", "s5"]);
  });

  it("are kept for the answer that has been written, and not for one that has just begun", () => {
    const me = start().do(...coming("q", "q1", "q2"), over("q", "q1", "q2"), ...coming("r", "r1"), changed(["s1", "s2", "s5"], 2), over("r", "r1"));
    // They have heard all of the second answer, which never said what the first one would have.
    expect(lessonSteps(me.do({ type: "resume" }))).toEqual(["s1", "s2", "s3", "s4", "s5"]);
  });

  it("don't come back beside a new ending, also not after a reload", () => {
    const me = start().do(...coming("q", "q1", "q2"), over("q", "q1", "q2"), changed(["s1", "s2", "s5"], 2), { type: "resume" });
    expect(lessonSteps(me)).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    me.do(...coming("r", "r1"), over("r", "r1"), changed(["s1", "s2", "s6", "s7"], 3));
    expect(lessonSteps(me)).toEqual(["s1", "s2", "s6", "s7"]);
    const again = student(me.nodes, [], "n1").do({
      type: "opened", nodeId: "n1", teaching: true, lessons: [own(["s1", "s2", "s6", "s7"], 3), answer("q", ["q1", "q2"]), answer("r", ["r1"])],
      places: Object.values(me.s.places), memory: JSON.parse(JSON.stringify(memoryOf(me.s))), fresh: false,
    });
    expect(lessonSteps(again)).toEqual(["s1", "s2", "s6", "s7"]);
  });

  it("don't come back once a game is over: what was still to be said was how to play it", () => {
    const me = start().do(...coming("q", "q1", "q2"), over("q", "q1", "q2"), { type: "resume" });
    me.do({ type: "lesson", lesson: { ...own(["s1", "s2"], 2), status: "writing" } }, { type: "step", lessonId: "l-n1", step: step("s6") }, { type: "lesson", lesson: own(["s1", "s2", "s6"], 2) });
    expect(lessonSteps(me)).toEqual(["s1", "s2", "s6"]);
  });
});
