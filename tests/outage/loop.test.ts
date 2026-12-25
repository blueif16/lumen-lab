// A lesson that can't be written: he says so in its place, nothing of that goes to the server, and the lesson comes when it can.
import { describe, expect, it } from "vitest";
import { currentStep, lessonsToAsk, lineKey, lineNow, stayMs, voiceNow } from "../../lib/lesson/loop";
import { node } from "../deck/fixtures";
import { lesson, student } from "../lesson/fixtures";

const trunk = [node("n1", "1"), node("n2", "2"), node("n3", "3")];
const fails = (nodeId: string, say = "I can't think right now.") => ({ type: "lessonFailed" as const, nodeId, say });
const says = (me: ReturnType<typeof student>) => currentStep(me.s)?.say ?? null;
const asked = (me: ReturnType<typeof student>) => lessonsToAsk(me.s, { nodes: me.nodes, now: me.now });

describe("a lesson that can't be written", () => {
  it("he says so where the lesson would have begun, and next goes on to the next slide", () => {
    const me = student(trunk).do(fails("n1"));
    expect(says(me)).toBe("I can't think right now.");
    me.do("next");
    expect(me.at).toBe("n2");
    expect(asked(me)).toEqual(["n2"]); // which is asked for: that call finds out whether he can think again
    expect(says(me.do(fails("n2", "Not here either.")))).toBe("Not here either.");
  });

  it("the server never hears of it: no moves, no place", () => {
    const me = student(trunk).do(fails("n1"), "next", fails("n2"), "back", "next");
    expect(me.s.outbox).toEqual([]);
  });

  it("also to somebody who waited so long that he had stopped thinking", () => {
    const me = student(trunk).do({ type: "late", nodeId: "n1" });
    expect(says(me)).toBeNull();
    expect(says(me.do(fails("n1")))).toBe("I can't think right now.");
  });

  it("a slide they only looked at stays quiet until they press, and one written ahead is asked for again when they get there", () => {
    const me = student(trunk, [lesson("n1", ["s1"])]).do({ type: "stayed", nodeId: "n1" });
    expect(asked(me)).toEqual(["n2"]);
    me.do(fails("n2"));
    expect(me.at).toBe("n1 s1");
    me.do("next");
    expect([me.at, asked(me)]).toEqual(["n2", ["n2"]]);
  });

  it("steps they already had stay as they were", () => {
    const me = student(trunk, [lesson("n1", ["s1", "s2"])]).do(fails("n1"));
    expect([me.at, says(me)]).toEqual(["n1 s1", "Words of s1"]);
  });

  it("when he can think again the lesson is asked for, and begins by itself if they're still there", () => {
    const me = student(trunk).do(fails("n1"), { type: "again" });
    expect([says(me), asked(me)]).toEqual([null, ["n1"]]);
    me.do({ type: "lesson", lesson: lesson("n1", ["s1", "s2"]) });
    expect(me.at).toBe("n1 s1");
    expect(me.how).toEqual(["n1 s1 arrive"]);
  });

  it("a lesson that turns up by another way takes its place", () => {
    const me = student(trunk).do(fails("n1"), { type: "lesson", lesson: lesson("n1", ["s1"]) });
    expect(me.at).toBe("n1 s1");
  });

  it("in Play he says it and waits, instead of running through the slides", () => {
    const me = student(trunk).do({ type: "pace", play: true, gap: 1500, start: true }, fails("n1"));
    expect(voiceNow(me.s)?.line.text).toBe("I can't think right now.");
    me.do({ type: "voiced", key: lineKey(lineNow(me.s)!), word: "done" });
    expect(stayMs(me.s)).toBeNull();
    expect(me.do("next").at).toBe("n2");
  });
});
