// Play mode (docs/TEACHING.md, "Play mode"): he says each step out loud and goes on by himself after a pause, stops the
// moment the student does something, and later goes on from the start of the sentence he was in.
import { describe, expect, it } from "vitest";
import { COUNTDOWN_MS, isCountingDown, isTalking, lineKey, lineNow, linesAhead, stayMs, voiceNow, type LoopAction } from "../../lib/lesson/loop";
import type { LessonStep } from "../../lib/types";
import { branch, node } from "../deck/fixtures";
import { anchor, lesson, step, student, target } from "./fixtures";

const trunk = [node("n1", "1"), node("n2", "2")];
const GAP = 1500;
const play = (start = true): LoopAction => ({ type: "pace", play: true, gap: GAP, start });
type Student = ReturnType<typeof student>;
/** What he's saying now, as "n1 s2 say@0", and nothing while he's quiet. */
const saying = (me: Student) => {
  const v = voiceNow(me.s);
  return v ? `${lineKey(v.line)}@${v.from}` : null;
};
/** His voice got to the end of what he's saying. */
const said = (me: Student) => me.do({ type: "voiced", key: lineKey(lineNow(me.s)!), word: "done" });
/** The pause after it is over. */
const after = (me: Student) => me.do({ type: "time", stepId: me.at.split(" ")[1] });
/** He was stopped at this word of what he's saying. */
const cut = (me: Student, word: number) => me.do({ type: "touched", onSlide: false }, { type: "voiced", key: lineKey(lineNow(me.s)!), word });

const two = "This is the first sentence here. And then there is a second one.";
const own = (steps: (string | LessonStep)[] = ["s1", "s2", "s3"]) => [lesson("n1", steps), lesson("n2", ["t1", "t2"])];
const pump = target(1, "Pump");
const start = (steps?: (string | LessonStep)[]) => student(trunk, own(steps)).do({ type: "targets", nodeId: "n1", targets: [pump] }).do(play());

describe("Play: he says it and goes on", () => {
  it("each step: he says it, the pause comes after his voice ends, and then the next step, whatever its pace", () => {
    const me = start();
    expect(saying(me)).toBe("n1 s1 say@0");
    // While he's talking nothing else happens, however long it takes.
    expect(stayMs(me.s)).toBeNull();
    expect(stayMs(said(me).s)).toBe(GAP);
    expect(saying(me)).toBeNull();
    expect(after(me).at).toBe("n1 s2");
    expect(me.how.at(-1)).toBe("n1 s2 auto");
    // Press steps go on too, and there's no limit on how many in a row.
    expect(after(said(me)).at).toBe("n1 s3");
    expect(after(said(me)).at).toBe("n2 t1");
    expect(saying(me)).toBe("n2 t1 say@0");
  });

  it("remembered from before, it waits for them: Space or the button lets him begin", () => {
    const me = student(trunk, own()).do({ type: "targets", nodeId: "n1", targets: [] }, play(false));
    expect([me.at, saying(me), stayMs(me.s)]).toEqual(["n1 s1", null, null]);
    me.do({ type: "hold", on: false });
    expect(saying(me)).toBe("n1 s1 say@0");
  });

  it("a new session opened in Play: its first lesson comes after Play was set, and it still waits for them", () => {
    const me = student(trunk, []).do(play(false));
    me.do({ type: "targets", nodeId: "n1", targets: [] }, { type: "lesson", lesson: lesson("n1", ["s1", "s2"]) });
    expect([me.at, saying(me), stayMs(me.s)]).toEqual(["n1 s1", null, null]);
    me.do({ type: "hold", on: false });
    expect(saying(me)).toBe("n1 s1 say@0");
  });

  it("Step mode is as it was: a press step waits for them, and nothing is said", () => {
    const me = student(trunk, own()).do({ type: "targets", nodeId: "n1", targets: [] });
    expect([saying(me), stayMs(me.s)]).toEqual([null, null]);
    me.do(play(), { type: "pace", play: false, gap: GAP });
    expect([saying(me), stayMs(said(me).s)]).toEqual([null, null]);
  });
});

describe("Play: stopped and going on", () => {
  it("anything they do stops him; he goes on at the start of the sentence he was in", () => {
    const me = start([step("s1", { say: two }), "s2"]);
    cut(me, 8);
    expect([saying(me), stayMs(me.s)]).toEqual([null, null]);
    me.do({ type: "hold", on: false });
    // Word 8 is "there", in the second sentence, which starts at word 6.
    expect(saying(me)).toBe("n1 s1 say@6");
    cut(me, 3).do({ type: "hold", on: false });
    expect(saying(me)).toBe("n1 s1 say@0");
  });

  it("Space while he's quiet after a step: the pause and the next step wait too", () => {
    const me = said(start());
    me.do({ type: "hold", on: true });
    expect(stayMs(me.s)).toBeNull();
    me.do({ type: "hold", on: false });
    expect(stayMs(me.s)).toBe(GAP);
  });

  it("next or back: the new step from its beginning, even one he had stopped in before", () => {
    const me = start([step("s1", { say: two }), "s2"]);
    cut(me, 8).do("next");
    expect(saying(me)).toBe("n1 s2 say@0");
    me.do("back");
    expect(saying(me)).toBe("n1 s1 say@0");
  });

  it("the question box doesn't stop him by itself, and closed again, it changes nothing", () => {
    const me = start();
    me.do({ type: "boxed", on: true });
    expect(saying(me)).toBe("n1 s1 say@0");
    me.do({ type: "touched", onSlide: false }, { type: "boxed", on: false });
    expect(saying(me)).toBe("n1 s1 say@0");
  });

  it("stays stopped when they had stopped him themselves, open the box and put it away again", () => {
    const me = start();
    me.do({ type: "hold", on: true }, { type: "boxed", on: true }, { type: "boxed", on: false });
    expect(me.s.paused).toBe(true);
    me.do({ type: "hold", on: false }, { type: "boxed", on: true }, { type: "touched", onSlide: false }, { type: "boxed", on: false });
    expect(me.s.paused).toBe(false); // that pause was only for their typing
  });
});

describe("Play: where he waits for them", () => {
  const pick = step("s1", { act: { type: "choose", options: [{ label: "A", right: false, reply: "Not that one." }, { label: "B", right: true, reply: "Yes, that one." }] } });
  const find = step("s1", { pace: "click", check: { n: 1, right: "There it is.", wrong: "Look again." }, anchors: [anchor(pump)] });

  it("a question to pick from: he waits after saying it, says his reply to the pick, and goes on after a right one", () => {
    const me = said(start([pick, "s2"]));
    expect(stayMs(me.s)).toBeNull();
    me.do({ type: "choose", option: 0 });
    expect(saying(me)).toBe("n1 s1 0@0");
    expect(stayMs(said(me).s)).toBeNull(); // they try again
    me.do({ type: "choose", option: 1 });
    expect(saying(me)).toBe("n1 s1 1@0");
    expect(after(said(me)).at).toBe("n1 s2");
    // Back on it later, the question was answered, so it doesn't stop him again.
    me.do("back");
    expect(stayMs(said(me).s)).toBe(GAP);
  });

  it("a tap on the slide: wrong, and he waits for another; right, and he goes on", () => {
    const me = said(start([find, "s2"]));
    expect(stayMs(me.s)).toBeNull();
    me.do({ type: "tap", n: null });
    expect(saying(me)).toBe("n1 s1 wrong@0");
    expect(stayMs(said(me).s)).toBeNull();
    me.do({ type: "tap", n: 1 });
    expect(saying(me)).toBe("n1 s1 right@0");
    expect(after(said(me)).at).toBe("n1 s2");
  });

  it("a step that asks for their own words, or offers something, waits; one that only says a slide is being made doesn't", () => {
    expect(stayMs(said(start([step("s1", { act: { type: "reply" } }), "s2"])).s)).toBeNull();
    expect(stayMs(said(start([step("s1", { act: { type: "offer", options: [{ label: "More", question: "Tell me more", format: null }] } }), "s2"])).s)).toBeNull();
    expect(stayMs(said(start([step("s1", { act: { type: "make", nodeId: "x" } }), "s2"])).s)).toBe(GAP);
  });
});

describe("Play: an answer in the middle of the lesson", () => {
  const answer = (steps: string[], status: "ready" | "writing" = "ready") =>
    lesson("n1", steps, { id: "l-q", aside: { eventId: "q", after: null }, status });

  it("is said too; at its end a countdown, then back to the lesson at the sentence he was cut off in", () => {
    const me = start([step("s1", { say: two }), "s2"]);
    cut(me, 8).do(
      { type: "asking", on: true },
      { type: "lesson", lesson: answer([], "writing") }, { type: "step", lessonId: "l-q", step: step("q1") }, { type: "asking", on: false },
    );
    expect(saying(me)).toBe("n1 q1 say@0");
    // The rest of the answer is still being written: he waits for it, and never runs on into the lesson.
    expect(after(said(me)).at).toBe("n1 q1");
    me.do({ type: "lesson", lesson: answer(["q1", "q2"]) });
    expect(me.at).toBe("n1 q2");
    expect(saying(me)).toBe("n1 q2 say@0");
    said(me);
    expect(isCountingDown(me.s)).toBe(true);
    expect(stayMs(me.s)).toBe(COUNTDOWN_MS);
    after(me);
    expect(me.at).toBe("n1 s1");
    expect(saying(me)).toBe("n1 s1 say@6");
  });

  it("the slide they asked for waits for them once it's there; until then he goes back to the lesson as always", () => {
    const makes = lesson("n1", [step("q1", { act: { type: "make", nodeId: "a" } })], { id: "l-q", aside: { eventId: "q", after: null } });
    const asked = (status: "pending" | "ready") => {
      const me = start();
      me.nodes = [...trunk, branch("a", "n1", "1.a", 1, { status })];
      return said(me.do({ type: "asking", on: true }, { type: "lesson", lesson: makes }, { type: "asking", on: false }));
    };
    const there = asked("ready");
    expect([there.at, isCountingDown(there.s, there.nodes), stayMs(there.s, there.nodes)]).toEqual(["n1 q1", false, null]);
    expect(after(there).at).toBe("n1 q1");
    // They send it away, or open it.
    expect(there.do({ type: "resume" }).at).toBe("n1 s1");
    expect(asked("ready").do({ type: "goto", nodeId: "a", teach: true }).s.nodeId).toBe("a");
    const coming = asked("pending");
    expect(stayMs(coming.s, coming.nodes)).toBe(COUNTDOWN_MS);
    // It came during the countdown.
    coming.nodes = there.nodes;
    expect(after(coming).at).toBe("n1 q1");
  });

  it("while that slide waits nothing runs, so the button plays: it goes on with the lesson", () => {
    const makes = lesson("n1", [step("q1", { act: { type: "make", nodeId: "a" } })], { id: "l-q", aside: { eventId: "q", after: null } });
    const me = start();
    me.nodes = [...trunk, branch("a", "n1", "1.a", 1, { status: "ready" })];
    me.do({ type: "asking", on: true }, { type: "lesson", lesson: makes }, { type: "asking", on: false });
    expect(isTalking(me.s, me.nodes)).toBe(true); // he's still saying it
    expect(me.do({ type: "hold", on: true }, { type: "hold", on: false }).at).toBe("n1 q1");
    said(me);
    expect(isTalking(me.s, me.nodes)).toBe(false);
    me.do({ type: "hold", on: false });
    expect([me.at, isTalking(me.s, me.nodes)]).toEqual(["n1 s1", true]);
  });

  it("at the end of the course nothing runs any more, so there is nothing to pause", () => {
    const me = start();
    for (let i = 0; i < 5; i++) after(said(me));
    expect([me.s.ended, me.at, voiceNow(me.s), stayMs(me.s)]).toEqual([true, "n2", null, null]);
  });

  it("anything they do during the countdown stops it", () => {
    const me = start();
    me.do({ type: "touched", onSlide: false }, { type: "asking", on: true }, { type: "lesson", lesson: answer(["q1"]) }, { type: "asking", on: false });
    said(me);
    expect(isCountingDown(me.s)).toBe(true);
    me.do({ type: "touched", onSlide: false });
    expect([isCountingDown(me.s), stayMs(me.s)]).toEqual([false, null]);
  });
});

describe("Play: voices made ahead", () => {
  it("what he says now, the rest of the slide's steps, and the first steps of the next slide", () => {
    const me = start([step("s1", { pace: "click", check: { n: 1, right: "Yes.", wrong: "No." }, anchors: [anchor(pump)] }), "s2"]);
    expect(linesAhead(me.s, { nodes: trunk, now: 0 }).map(lineKey)).toEqual(["n1 s1 say", "n1 s1 right", "n1 s1 wrong", "n1 s2 say", "n2 t1 say", "n2 t2 say"]);
  });
});

describe("Play: a step that goes somewhere", () => {
  it("goes there after its sentence, also from an answer", () => {
    const go = step("q1", { act: { type: "go", nodeId: "n2", stepId: null } });
    const me = start();
    me.do({ type: "touched", onSlide: false }, { type: "asking", on: true },
      { type: "lesson", lesson: lesson("n1", [go, "q2"], { id: "l-q", aside: { eventId: "q", after: null } }) }, { type: "asking", on: false });
    expect(me.at).toBe("n1 q1");
    expect(stayMs(said(me).s)).toBe(GAP);
    expect(after(me).at).toBe("n2 t1");
  });
});
