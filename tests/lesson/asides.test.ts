// What a student does who asks something in the middle of a lesson, and what they see: the answer is steps beside the lesson,
// they can leave it anywhere, and the lesson goes on where it was. Chance finds the rest, in students.test.ts.
import { describe, expect, it } from "vitest";
import { aimOf, initialLoop, memoryOf, standing, stayMs, trackOf, type LoopAction, type LoopMemory } from "../../lib/lesson/loop";
import type { Lesson, LessonStep, TreeNode } from "../../lib/types";
import { branch, node } from "../deck/fixtures";
import { anchor, lesson, step, student, target } from "./fixtures";

const trunk = [node("n1", "1"), node("n2", "2")];
const made = branch("b1", "n1", "1.a", 1, { status: "ready", html: "x" });
const own = () => [lesson("n1", ["s1", "s2", "s3"]), lesson("n2", ["t1", "t2"])];

type Student = ReturnType<typeof student>;
const start = (nodes: TreeNode[] = trunk, lessons: Lesson[] = own()) => student(nodes, lessons);
const track = (me: Student) => trackOf(me.s, { nodes: me.nodes, now: me.now });
const stands = (me: Student) => standing(me.s, { nodes: me.nodes, now: me.now });

/** The answer to question `q`, with the steps q1, q2, … */
const answer = (nodeId: string, q: string, steps: (string | LessonStep)[], patch: Partial<Lesson> = {}) =>
  lesson(nodeId, steps, { id: `l-${q}`, aside: { eventId: q, after: null }, ...patch });
const asks: LoopAction = { type: "asking", on: true };
const begins = (nodeId: string, q: string, first: string | LessonStep): LoopAction[] => [
  { type: "lesson", lesson: answer(nodeId, q, [], { status: "writing" }) }, { type: "step", lessonId: `l-${q}`, step: typeof first === "string" ? step(first) : first }, { type: "asking", on: false },
];
/** They ask, and the whole answer comes. */
const answered = (nodeId: string, q: string, ...steps: (string | LessonStep)[]): LoopAction[] =>
  [asks, ...begins(nodeId, q, steps[0]), { type: "lesson", lesson: answer(nodeId, q, steps) }];

describe("asking in the middle of a lesson", () => {
  it("the answer comes by itself, next goes through it and on with the lesson, and back leads into it again", () => {
    const me = start().do("next");
    expect(me.do(...answered("n1", "q", "q1", "q2")).at).toBe("n1 q1");
    expect(track(me)).toEqual({ aside: true, canResume: true, canBack: true, more: true });
    expect(me.do("next").at).toBe("n1 q2");
    expect(track(me).more).toBe(false);
    expect(me.do("next").at).toBe("n1 s3");
    expect(track(me)).toMatchObject({ aside: false, canResume: false });
    expect(me.do("back").at).toBe("n1 q2");
    expect(me.do("back", "back").at).toBe("n1 s2");
  });

  it("resume goes to the step they were at, next from there is the lesson, and back is the answer", () => {
    const me = start().do("next", ...answered("n1", "q", "q1", "q2"), { type: "resume" });
    expect(me.at).toBe("n1 s2");
    expect(track(me)).toMatchObject({ aside: false, canResume: false });
    expect(me.do("back").at).toBe("n1 q1");
    expect(me.do("next", "next").at).toBe("n1 s3");
  });

  it("looking back from an answer and asking again: resume still leads to where the lesson was", () => {
    const me = start().do("next", ...answered("n1", "q", "q1", "q2"), "next", "back", "back", "back");
    expect(me.at).toBe("n1 s1");
    me.do("next", "next", ...answered("n1", "r", "r1"));
    expect(me.at).toBe("n1 r1");
    expect(me.do({ type: "resume" }).at).toBe("n1 s2");
  });

  it("an answer waits for them at its end, also when the lesson could go on by itself", () => {
    const me = start(trunk, [lesson("n1", [step("s1"), step("s2", { pace: "auto" })])]).do(...answered("n1", "q", step("q1", { pace: "auto" })));
    expect(stayMs(me.s)).toBeNull();
  });
});

describe("where they ask", () => {
  it("before the lesson has begun: the answer comes first, and then the lesson from the top", () => {
    const me = start(trunk, []).do(asks, { type: "lesson", lesson: own()[0] });
    expect(stands(me)).toBe("thinking");
    expect(me.do(...begins("n1", "q", "q1")).at).toBe("n1 q1");
    expect(me.do({ type: "lesson", lesson: answer("n1", "q", ["q1"]) }, "next").at).toBe("n1 s1");
  });

  it("while the lesson is still being written: after the answer it waits for the next step", () => {
    const writing = lesson("n1", ["s1"], { status: "writing" });
    const me = start(trunk, [writing]).do(...answered("n1", "q", "q1"), "next");
    expect([me.at, stands(me)]).toEqual(["n1 q1", "thinking"]);
    expect(me.do({ type: "step", lessonId: "l-n1", step: step("s2") }).at).toBe("n1 s2");
  });

  it("at the last step: after the answer comes the next slide", () => {
    expect(start().do("next", "next", ...answered("n1", "q", "q1"), "next").at).toBe("n2 t1");
  });

  it("on a slide whose lesson failed: there is an answer, nothing to go back to, and next is the next slide", () => {
    const me = start(trunk, [own()[1]]).do({ type: "lessonFailed", nodeId: "n1" }, ...answered("n1", "q", "q1"));
    expect(me.at).toBe("n1 q1");
    expect(track(me).canResume).toBe(false);
    expect(me.do("next").at).toBe("n2 t1");
  });

  it("on a slide made for them, or a game there: resume leads to the slide it grew from", () => {
    for (const there of [made, { ...made, template: "game_sort" as const }]) {
      const me = start([...trunk, there]).do("next", { type: "goto", nodeId: "b1", teach: true });
      expect(track(me)).toMatchObject({ aside: true, canResume: true });
      expect(me.do(...answered("b1", "q", "q1")).at).toBe("b1 q1");
      expect(me.do({ type: "resume" }).at).toBe("n1 s2");
    }
  });

  it("and from there to a slide made for them: at its end they come back to the step after the one they left, also while there is no lesson yet", () => {
    for (const lessons of [own(), [own()[1]]]) {
      const me = start([...trunk, made], lessons).do(...answered("n1", "q", "q1", "q2"));
      me.do({ type: "goto", nodeId: "b1", teach: true }, { type: "lesson", lesson: lesson("b1", ["u1"]) }, "next");
      expect(me.at).toBe("n1 q2");
    }
  });

  it("with teaching off: next and back walk through the answer, and beyond it they change the slide", () => {
    const me = start().do({ type: "teaching", on: false }, ...answered("n1", "q", "q1", "q2"));
    expect(me.at).toBe("n1 q1");
    expect(me.do("next").at).toBe("n1 q2");
    expect(me.do("back").at).toBe("n1 q1");
    expect(me.do("next", "next").at).toBe("n2");
    // Or they put it away.
    const away = start().do({ type: "teaching", on: false }, ...answered("n1", "q", "q1", "q2"), { type: "resume" });
    expect([away.at, stands(away)]).toEqual(["n1", "off"]);
  });
});

describe("when it doesn't go smoothly", () => {
  it("two questions quickly after each other: the last one is answered, whichever comes first", () => {
    const late = begins("n1", "q", "q1").map((a) => (a.type === "lesson" || a.type === "step" ? { ...a, passed: true } : a));
    expect(start().do(asks, ...late, asks, ...begins("n1", "r", "r1")).at).toBe("n1 r1");
    expect(start().do(asks, ...begins("n1", "r", "r1"), ...late).at).toBe("n1 r1");
  });

  it("a new question ends the answer before it: what that still had to say doesn't come any more", () => {
    const me = start().do(...answered("n1", "q", "q1", "q2", "q3"), ...answered("n1", "r", "r1"));
    expect(me.do("next").at).toBe("n1 s2");
  });

  it("away while it's being written, and back: it goes on with the first step they haven't seen", () => {
    const me = start().do(asks, { type: "goto", nodeId: "n2", teach: false }, ...begins("n1", "q", "q1"));
    expect(me.at).toBe("n2");
    expect(me.do({ type: "goto", nodeId: "n1", teach: true }).at).toBe("n1 q1");
    me.do({ type: "goto", nodeId: "n2", teach: false }, { type: "lesson", lesson: answer("n1", "q", ["q1", "q2"]) }, { type: "goto", nodeId: "n1", teach: true });
    expect([me.at, me.do("next").at]).toEqual(["n1 q1", "n1 q2"]);
  });

  it("reloaded in the middle of it: the same place and the same way back, also in a browser that remembers nothing", () => {
    const me = start().do("next", ...answered("n1", "q", "q1", "q2"));
    const lessons = [...own(), answer("n1", "q", ["q1", "q2"], { aside: { eventId: "q", after: "s2" } })];
    const { seen, outbox } = memoryOf(me.s);
    for (const memory of [memoryOf(me.s), { seen, outbox }, null] satisfies (LoopMemory | null)[]) {
      const again = start();
      again.s = initialLoop;
      again.do({ type: "opened", nodeId: "n1", teaching: true, lessons, places: Object.values(me.s.places), memory, fresh: false });
      expect(again.s.resumes).toBe(true);
      expect(again.do("next").at).toBe("n1 q1");
      expect(again.do("next", { type: "resume" }).at).toBe("n1 s2");
      expect(again.do("next").at).toBe("n1 s3");
    }
  });

  it("fails after two steps: those stay, and the lesson goes on", () => {
    const me = start().do(asks, ...begins("n1", "q", "q1"), { type: "step", lessonId: "l-q", step: step("q2") }, { type: "lessonFailed", nodeId: "n1", lessonId: "l-q" });
    expect(me.do("next").at).toBe("n1 q2");
    expect(me.do("next").at).toBe("n1 s2");
  });

  it("fails before the first step: the lesson is as it was", () => {
    const me = start().do(asks, { type: "lesson", lesson: answer("n1", "q", [], { status: "writing" }) }, { type: "lessonFailed", nodeId: "n1", lessonId: "l-q" }, { type: "asking", on: false });
    expect([me.at, track(me).aside, me.do("next").at]).toEqual(["n1 s1", false, "n1 s2"]);
  });

  it("an answer the page has never heard of fails: the lesson goes on being written", () => {
    const me = start(trunk, [lesson("n1", ["s1"], { status: "writing" })]).do({ type: "lessonFailed", nodeId: "n1", lessonId: "l-x" }, "next");
    expect(me.do({ type: "step", lessonId: "l-n1", step: step("s2") }).at).toBe("n1 s2");
  });

  it("the sentence went on: the first answer is gone as if it had never been there", () => {
    const me = start().do("next", ...answered("n1", "q", "q1"), { type: "forget", eventId: "q" });
    expect([me.at, me.do("back").at]).toEqual(["n1 s2", "n1 s1"]);
  });
});

describe("what a step does", () => {
  it("takes them to another slide, and resume brings them back", () => {
    const me = start().do("next", ...answered("n1", "q", step("q1", { act: { type: "go", nodeId: "n2", stepId: "t2" } })));
    expect(track(me).more).toBe(true);
    expect(me.do("next").at).toBe("n2 t2");
    expect(track(me)).toMatchObject({ aside: true, canResume: true });
    expect(me.do({ type: "resume" }).at).toBe("n1 s2");
    expect(me.do("next").at).toBe("n1 s3");
  });

  it("makes a slide, draws, or remembers something: none of that holds them up", () => {
    const acts: NonNullable<LessonStep["act"]>[] = [{ type: "make", nodeId: "b1" }, { type: "draw", marks: [{ move: "ring", at: 1, to: null, text: null }] }, { type: "remember", text: "Likes drawings" }];
    for (const act of acts) {
      const me = start().do(...answered("n1", "q", step("q1", { act, pace: "auto" }), "q2"));
      expect(stayMs(me.s), act.type).not.toBeNull();
      expect(me.do("next").at).toBe("n1 q2");
    }
  });

  it("asks for their own words: he waits, and their answer is a question like any other. Next skips it", () => {
    const me = start(trunk, [lesson("n1", [step("s1", { act: { type: "reply" }, pace: "auto" }), "s2"])]);
    expect(stayMs(me.s)).toBeNull();
    expect(me.do(...answered("n1", "q", "q1")).at).toBe("n1 q1");
    expect(me.do("next").at).toBe("n1 s2");
    expect(start(trunk, [lesson("n1", [step("s1", { act: { type: "reply" } }), "s2"])]).do("next").at).toBe("n1 s2");
  });

  it("draws each mark on the thing it means, leaves out one that is gone, and can point at something besides", () => {
    const on = [target(1, "Rise"), target(2, "Run")];
    const marks = [{ move: "ring" as const, at: 1, to: null, text: "1" }, { move: "trace" as const, at: 1, to: 2, text: null }, { move: "ring" as const, at: 3, to: null, text: "3" }];
    const draws = step("q1", { move: "point", at: 2, act: { type: "draw", marks }, anchors: [...on, target(3, "Slope")].map(anchor) });
    const { anchors } = draws;
    expect(aimOf(draws, on)).toMatchObject({ move: "point", at: { n: 2 } });
    expect(marks.map((m) => aimOf({ ...m, anchors }, on)).map((a) => [a.at?.n, a.to?.n])).toEqual([[1, undefined], [1, 2], [undefined, undefined]]);
  });
});
