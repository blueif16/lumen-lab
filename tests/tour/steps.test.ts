// The tour's rows in docs/design/tour.md ("The steps"): each step ends when the session shows the student did the thing.
import { describe, expect, it } from "vitest";
import { EMPTY, type Snap } from "../../lib/tour/snapshot";
import { advance, HINT_MS, needsHint, parseTour, shownIn, startTour, type TourInput, type TourState } from "../../lib/tour/steps";

const lesson: Snap = { ...EMPTY, nodeId: "n1", stepId: "s1", at: 0 };
const answer: Snap = { ...lesson, stepId: "q1", aside: true, answer: "l-q" };

/** Runs inputs one after the other, a second apart. */
function run(t: TourState, inputs: TourInput[], snap?: Snap) {
  let now = t.since;
  for (const input of inputs) t = advance(t, input, (now += 1000), snap);
  return t;
}
const start = () => startTour("sess", "c_sample", 0);
const at = (t: TourState) => `${t.step} ${t.phase}`;
const asked = (source: "popover" | "voice" | "chat" | "option" | "drop"): TourInput => ({ type: "asked", source });

describe("one task a step, proved by the session", () => {
  it("go on: only a step they moved to themselves counts, then the green line, then the next task", () => {
    let t = start();
    expect(at(t)).toBe("next doing");
    t = run(t, [{ type: "answered" }, { type: "resumed" }]);
    expect(at(t)).toBe("next doing");
    t = run(t, [{ type: "forward" }]);
    expect(at(t)).toBe("next done");
    expect(t.done).toEqual(["next"]);
    t = run(t, [{ type: "forward" }]); // more steps during the green line change nothing
    expect(at(t)).toBe("next done");
    expect(at(run(t, [{ type: "continue" }]))).toBe("ask doing");
  });

  it("ask: their own words, typed or spoken, then his answer on the slide", () => {
    for (const source of ["popover", "voice", "chat"] as const) {
      let t = run(start(), [{ type: "forward" }, { type: "continue" }]);
      t = run(t, [asked(source)]);
      expect(at(t)).toBe("ask waiting");
      expect(at(run(t, [{ type: "answered" }]))).toBe("ask done");
    }
  });

  it("ask: one of his offered questions or a drop isn't their own question", () => {
    const t = run(start(), [{ type: "forward" }, { type: "continue" }, asked("option"), asked("drop"), { type: "answered" }]);
    expect(at(t)).toBe("ask doing");
  });

  it("ask: an answer that comes as a slide of its own counts too", () => {
    const t = run(start(), [{ type: "forward" }, { type: "continue" }, asked("popover"), { type: "made", nodeId: "b1" }]);
    expect(at(t)).toBe("ask done");
  });

  it("ask: a question that fails says so, and the task stays", () => {
    let t = run(start(), [{ type: "forward" }, { type: "continue" }, asked("popover"), { type: "askFailed" }]);
    expect(at(t)).toBe("ask doing");
    expect(t.failed).toBe(true);
    t = run(t, [asked("popover")]);
    expect(t.failed).toBe(false);
    expect(at(run(t, [{ type: "answered" }]))).toBe("ask done");
  });

  it("resume: back from his answer to the lesson", () => {
    let t = run(start(), [{ type: "forward" }, { type: "continue" }, asked("popover"), { type: "answered" }]);
    t = run(t, [{ type: "continue" }], answer);
    expect(at(t)).toBe("resume doing");
    t = run(t, [{ type: "resumed" }], lesson);
    expect(at(t)).toBe("resume done");
  });

  it("resume: left out when no answer is on screen, because they skipped asking", () => {
    const t = run(start(), [{ type: "forward" }, { type: "continue" }, { type: "skip" }], lesson);
    expect(at(t)).toBe("drop doing");
    expect(t.skipped).toEqual(["ask", "resume"]);
  });

  it("resume: pressed while the line about the answer was still up counts as done", () => {
    let t = run(start(), [{ type: "forward" }, { type: "continue" }, asked("voice"), { type: "answered" }, { type: "resumed" }]);
    expect(t.done).toEqual(["next", "ask", "resume"]);
    t = run(t, [{ type: "continue" }], lesson);
    expect(at(t)).toBe("drop doing");
    expect(t.skipped).toEqual([]);
  });

  it("drop: only a drop counts, then his guesses on screen", () => {
    let t = run(start(), [{ type: "skip" }, { type: "skip" }], lesson);
    expect(at(t)).toBe("drop doing");
    t = run(t, [asked("popover"), { type: "answered" }]);
    expect(at(t)).toBe("drop doing");
    t = run(t, [asked("drop")]);
    expect(at(t)).toBe("drop waiting");
    expect(at(run(t, [{ type: "answered" }]))).toBe("drop done");
  });

  it("make: the slide made for them appears, is ready, and they open it", () => {
    let t = run(start(), [{ type: "skip" }, { type: "skip" }, { type: "skip" }], lesson);
    expect(at(t)).toBe("make doing");
    t = run(t, [asked("voice"), { type: "made", nodeId: "b1" }]);
    expect(at(t)).toBe("make waiting");
    expect(t.made).toBe("b1");
    t = run(t, [{ type: "made", nodeId: "b2" }, { type: "ready", nodeId: "b2" }]); // another slide isn't theirs
    expect(at(t)).toBe("make waiting");
    t = run(t, [{ type: "ready", nodeId: "b1" }]);
    expect(at(t)).toBe("make ready");
    expect(at(run(t, [{ type: "opened", nodeId: "b2" }]))).toBe("make ready");
    expect(at(run(t, [{ type: "opened", nodeId: "b1" }]))).toBe("make done");
  });

  it("make: opening it while it's still being made counts too", () => {
    const t = run(start(), [{ type: "skip" }, { type: "skip" }, { type: "skip" }, { type: "made", nodeId: "b1" }, { type: "opened", nodeId: "b1" }], lesson);
    expect(at(t)).toBe("make done");
  });

  it("your slides: a course made since they set off counts when it opens with its slides already in", () => {
    let t = run(start(), [{ type: "skip" }, { type: "skip" }, { type: "skip" }, { type: "skip" }], lesson);
    t = run(t, [{ type: "known", ids: ["c_sample", "c_old"] }, { type: "known", ids: ["c_late"] }]);
    expect(t.known).toEqual(["c_sample", "c_old"]);
    // An old course of theirs, opened with slides on it, isn't an import yet.
    expect(at(run(t, [{ type: "course", id: "c_old", slides: 4 }]))).toBe("import waiting");
    // The import box sent the files before the page opened.
    expect(at(run(t, [{ type: "course", id: "c_new", slides: 6 }]))).toBe("import done");
    // A new course whose slides haven't arrived yet waits for them.
    const empty = run(t, [{ type: "course", id: "c_new", slides: 0 }]);
    expect(at(empty)).toBe("import waiting");
    expect(at(run(empty, [{ type: "slides", id: "c_new", slides: 3 }]))).toBe("import done");
  });

  it("your slides: a course that isn't the sample, and more slides on it than when they came", () => {
    let t = run(start(), [{ type: "skip" }, { type: "skip" }, { type: "skip" }, { type: "skip" }], lesson);
    expect(at(t)).toBe("import doing");
    t = run(t, [{ type: "course", id: "c_sample", slides: 9 }]);
    expect(at(t)).toBe("import doing");
    t = run(t, [{ type: "course", id: "c_mine", slides: 0 }]);
    expect(at(t)).toBe("import waiting");
    t = run(t, [{ type: "slides", id: "c_mine", slides: 0 }, { type: "slides", id: "c_other", slides: 5 }]);
    expect(at(t)).toBe("import waiting");
    t = run(t, [{ type: "slides", id: "c_mine", slides: 12 }]);
    expect(at(t)).toBe("import done");
    t = run(t, [{ type: "continue" }]);
    expect(t.status).toBe("finished");
  });
});

describe("skipping, leaving, finishing", () => {
  it("skipping every step reaches the end", () => {
    const t = run(start(), Array(6).fill({ type: "skip" }), answer);
    expect(t.status).toBe("finished");
    expect(t.skipped).toEqual(["next", "ask", "resume", "drop", "make", "import"]);
    expect(t.done).toEqual([]);
  });

  it("skip during the green line goes on without marking the step skipped", () => {
    const t = run(start(), [{ type: "forward" }, { type: "skip" }]);
    expect(at(t)).toBe("ask doing");
    expect(t.skipped).toEqual([]);
  });

  it("leaving stops it: nothing more changes it, and it shows nowhere", () => {
    const t = run(start(), [{ type: "leave" }, { type: "forward" }, { type: "skip" }]);
    expect(t.status).toBe("left");
    expect(t.step).toBe("next");
    expect(shownIn(t, "deck", "sess")).toBe(false);
    expect(shownIn(t, "pages")).toBe(false);
  });

  it("finish here ends it without their own slides", () => {
    const t = run(start(), [{ type: "skip" }, { type: "skip" }, { type: "skip" }, { type: "skip" }, { type: "finish" }], lesson);
    expect(t.status).toBe("finished");
    expect(t.skipped).not.toContain("import");
  });
});

describe("where it shows and when it asks harder", () => {
  it("only in the deck of its own session", () => {
    const t = start();
    expect(shownIn(t, "deck", "sess")).toBe(true);
    expect(shownIn(t, "deck", "other")).toBe(false);
    expect(shownIn(null, "deck", "sess")).toBe(false);
  });

  it("the last step shows in the deck until they set off for their own slides", () => {
    let t = run(start(), Array(4).fill({ type: "skip" }), lesson); // resume leaves itself out
    expect(t.step).toBe("import");
    expect(shownIn(t, "deck", "sess")).toBe(true);
    t = run(t, [{ type: "course", id: "c_mine", slides: 0 }]);
    expect(shownIn(t, "deck", "sess")).toBe(false);
    expect(shownIn(t, "pages")).toBe(true);
  });

  it("a hint after 25 seconds of nothing, only while there is a task", () => {
    const t = start();
    expect(needsHint(t, HINT_MS - 1)).toBe(false);
    expect(needsHint(t, HINT_MS)).toBe(true);
    const waiting = run(start(), [{ type: "forward" }, { type: "continue" }, asked("popover")]);
    expect(needsHint(waiting, waiting.since + HINT_MS * 2)).toBe(false);
  });
});

describe("kept on this computer", () => {
  it("reads back what it wrote", () => {
    const t = run(start(), [{ type: "forward" }, { type: "continue" }]);
    expect(parseTour(JSON.stringify(t))).toEqual(t);
  });

  it("anything else counts as no tour", () => {
    expect(parseTour(null)).toBeNull();
    expect(parseTour("{")).toBeNull();
    expect(parseTour(JSON.stringify({ ...start(), v: 2 }))).toBeNull();
    expect(parseTour(JSON.stringify({ ...start(), step: "pen" }))).toBeNull();
  });
});
