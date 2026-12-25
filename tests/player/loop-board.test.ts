// A board opened from an answer (docs/design/board.md, "Opening and closing"): the lesson waits at the sentence it was on,
// nothing of it is said or timed while the board is open, and closing it goes back there.
import { describe, expect, it } from "vitest";
import { boardStep, lineKey, lineNow, linesAhead, stayMs, voiceNow, type LoopAction } from "../../lib/lesson/loop";
import type { LessonStep } from "../../lib/types";
import { node } from "../deck/fixtures";
import { lesson, step, student, target } from "../lesson/fixtures";

const trunk = [node("n1", "1"), node("n2", "2")];
const play: LoopAction = { type: "pace", play: true, gap: 1500, start: true };
type Student = ReturnType<typeof student>;
const saying = (me: Student) => {
  const v = voiceNow(me.s);
  return v ? `${lineKey(v.line)}@${v.from}` : null;
};
const two = "This is the first sentence here. And then there is a second one.";
const board = step("q1", { say: "Let's work it out on a board.", act: { type: "board", boardId: "b_1", layout: "full", topic: "How much water a roof collects" } });
const answer = (steps: (string | LessonStep)[]) => lesson("n1", steps, { id: "l-q", aside: { eventId: "q", after: "s1" } });
const asked = (me: Student, steps: (string | LessonStep)[] = [board]) =>
  me.do({ type: "touched", onSlide: false }, { type: "voiced", key: lineKey(lineNow(me.s)!), word: 8 },
    { type: "asking", on: true }, { type: "lesson", lesson: answer(steps) }, { type: "asking", on: false });
const start = (isPlay = true) => {
  const me = student(trunk, [lesson("n1", [step("s1", { say: two }), "s2"]), lesson("n2", ["t1"])]).do({ type: "targets", nodeId: "n1", targets: [target(1, "Roof")] });
  return isPlay ? me.do(play) : me;
};

describe("a board from an answer", () => {
  it("opens when its step is shown, and the lesson waits: nothing said, nothing timed, no voices asked for", () => {
    const me = asked(start());
    expect(me.at).toBe("n1 q1");
    expect(me.s.board).toEqual({ boardId: "b_1", layout: "full", topic: "How much water a roof collects", nodeId: "n1", lessonId: "l-q", stepId: "q1", say: "Let's work it out on a board.", again: false });
    expect(saying(me)).toBeNull();
    expect(stayMs(me.s)).toBeNull();
    expect(linesAhead(me.s, { nodes: trunk, now: 0 })).toEqual([]);
  });

  it("closed, goes back to the lesson at the start of the sentence it was cut off in", () => {
    const me = asked(start()).do({ type: "boardClosed" });
    expect(me.s.board).toBeNull();
    expect(me.at).toBe("n1 s1");
    // Word 8 is in the second sentence, which starts at word 6.
    expect(saying(me)).toBe("n1 s1 say@6");
  });

  it("closed in Step mode, the lesson is back at its step too, and waits for them", () => {
    const me = start(false).do("next");
    me.do({ type: "asking", on: true }, { type: "lesson", lesson: answer([board]) }, { type: "asking", on: false });
    expect(me.s.board?.boardId).toBe("b_1");
    me.do({ type: "boardClosed" });
    expect([me.at, saying(me)]).toEqual(["n1 s2", null]);
  });

  it("skips what the answer had after the board, and its own sentence isn't said again", () => {
    const me = asked(start(), [board, "q2"]).do({ type: "boardClosed" });
    expect(me.at).toBe("n1 s1");
    expect(me.s.voiced["n1 q1 say"]).toBe("done");
  });

  it("opens again when they go back to its step, as one they've been on", () => {
    const me = asked(start()).do({ type: "boardClosed" }, "back");
    expect(me.at).toBe("n1 q1");
    expect(me.s.board).toMatchObject({ boardId: "b_1", again: true });
  });

  it("is found from its answer and opens from there, also from another slide, and the lesson stays where it was", () => {
    const me = asked(start(), ["q0", board]).do("next", { type: "boardClosed" }, { type: "goto", nodeId: "n2", teach: false });
    const { at } = me;
    const found = boardStep(me.s, "n1", "q")!;
    expect(found.id).toBe("q1");
    expect(boardStep(me.s, "n1", "another question")).toBeNull();
    me.do({ type: "openBoard", nodeId: "n1", stepId: found.id });
    expect(me.s.board).toMatchObject({ boardId: "b_1", nodeId: "n1", lessonId: "l-q", again: true });
    me.do({ type: "boardClosed" });
    expect([me.s.board, me.at]).toEqual([null, at]);
  });
});
