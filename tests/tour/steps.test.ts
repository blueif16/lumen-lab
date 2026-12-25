// The tour's rows in docs/design/tour.md ("The steps"): each step ends when the session shows the student did the thing.
import { describe, expect, it } from "vitest";
import { advance, HINT_MS, isOnBoard, needsHint, parseTour, shownIn, startTour, STEPS, type TourInput, type TourState } from "../../lib/tour/steps";

/** Runs inputs one after the other, a second apart. */
function run(t: TourState, inputs: TourInput[]) {
  let now = t.since;
  for (const input of inputs) t = advance(t, input, (now += 1000));
  return t;
}
const start = () => startTour("sess", "c_sample", 0);
const at = (t: TourState) => `${t.step} ${t.phase}`;
const asked = (source: "popover" | "voice" | "chat" | "option" | "drop"): TourInput => ({ type: "asked", source });
const skips = (n: number): TourInput[] => Array(n).fill({ type: "skip" });

describe("one task a step, proved by the session", () => {
  it("the steps, in order: listen, ask (typed, spoken or him dropped), their board, ask the board for things, back to the slide, a game, the map, their own slides", () => {
    expect(STEPS).toEqual(["listen", "ask", "board", "make", "return", "game", "map", "import"]);
    expect(at(start())).toBe("listen doing");
  });

  it("listen: done once he has said one step out loud, then the green line, then the next task", () => {
    let t = start();
    // Going on by hand, an answer or a question isn't hearing him.
    t = run(t, [{ type: "forward" }, { type: "answered" }, { type: "resumed" }]);
    expect(at(t)).toBe("listen doing");
    t = run(t, [{ type: "said" }]);
    expect(at(t)).toBe("listen done");
    expect(t.done).toEqual(["listen"]);
    t = run(t, [{ type: "said" }]); // more lines during the green line change nothing
    expect(at(t)).toBe("listen done");
    expect(at(run(t, [{ type: "continue" }]))).toBe("ask doing");
  });

  it("ask: every way of asking counts, typed, spoken or by dropping him, then his answer on the slide", () => {
    for (const source of ["popover", "voice", "chat", "drop"] as const) {
      let t = run(start(), [{ type: "said" }, { type: "continue" }]);
      t = run(t, [asked(source)]);
      expect(at(t)).toBe("ask waiting");
      expect(at(run(t, [{ type: "answered" }]))).toBe("ask done");
    }
  });

  it("ask: picking one of his offered questions isn't stopping him", () => {
    const t = run(start(), [{ type: "said" }, { type: "continue" }, asked("option"), { type: "answered" }]);
    expect(at(t)).toBe("ask doing");
  });

  it("ask: an answer that comes as a slide of its own counts too", () => {
    const t = run(start(), [{ type: "said" }, { type: "continue" }, asked("popover"), { type: "made", nodeId: "b1" }]);
    expect(at(t)).toBe("ask done");
  });

  it("ask: a question that fails says so, and the task stays", () => {
    let t = run(start(), [{ type: "said" }, { type: "continue" }, asked("popover"), { type: "askFailed" }]);
    expect(at(t)).toBe("ask doing");
    expect(t.failed).toBe(true);
    t = run(t, [asked("popover")]);
    expect(t.failed).toBe(false);
    expect(at(run(t, [{ type: "answered" }]))).toBe("ask done");
  });

  it("ask: him dropped on the slide counts as asking", () => {
    const t = run(start(), [...skips(1), asked("drop")]);
    expect(at(t)).toBe("ask waiting");
    expect(at(run(t, [{ type: "answered" }]))).toBe("ask done");
  });

  it("map: done when the course map opens", () => {
    const t = run(start(), skips(4));
    expect(at(t)).toBe("map doing");
    expect(at(run(t, [{ type: "mapOpen" }]))).toBe("map done");
  });

  it("board: they ask him for it, and it's done when the board is open over the deck", () => {
    let t = run(start(), skips(2));
    expect(at(t)).toBe("board doing");
    t = run(t, [{ type: "boardClosed" }]); // nothing was open
    expect(at(t)).toBe("board doing");
    t = run(t, [asked("popover")]);
    expect(at(t)).toBe("board waiting");
    expect(at(run(t, [{ type: "boardOpened", boardId: "b_1" }]))).toBe("board done");
    // He answered without opening it, and went back to the lesson: the task is on the card again.
    expect(at(run(t, [{ type: "resumed" }]))).toBe("board doing");
    expect(run(t, [{ type: "askFailed" }]).failed).toBe(true);
    // Opened another way (he offered it, or an earlier answer did) counts all the same.
    expect(at(run(start(), [...skips(2), { type: "boardOpened", boardId: "b_1" }]))).toBe("board done");
  });

  it("make: a picture alone asks for the 3D heart next; the 3D heart on the board ends it", () => {
    let t = run(start(), [...skips(2), { type: "boardOpened", boardId: "b_1" }, { type: "continue" }]);
    expect(at(t)).toBe("make doing");
    t = run(t, [{ type: "boardHas", lab: false, picture: true }]);
    expect(at(t)).toBe("make ready");
    t = run(t, [{ type: "boardHas", lab: true, picture: true }]);
    expect(at(t)).toBe("make done");
    expect(at(run(t, [{ type: "continue" }]))).toBe("return doing");
  });

  it("make: closing the board before the 3D heart skips it and back to the slide", () => {
    const t = run(start(), [...skips(2), { type: "boardOpened", boardId: "b_1" }, { type: "continue" }, { type: "boardClosed" }]);
    expect(at(t)).toBe("game doing");
    expect(t.skipped).toEqual(["listen", "ask", "make", "return"]);
  });

  it("return: done when the board closes, back to the slide", () => {
    let t = run(start(), [...skips(2), { type: "boardOpened", boardId: "b_1" }, { type: "continue" }, { type: "boardHas", lab: true, picture: false }, { type: "continue" }]);
    expect(at(t)).toBe("return doing");
    t = run(t, [{ type: "boardOpened", boardId: "b_2" }]);
    expect(at(t)).toBe("return doing");
    t = run(t, [{ type: "boardClosed" }]);
    expect(at(t)).toBe("return done");
    expect(t.done).toEqual(["board", "make", "return"]);
    expect(at(run(t, [{ type: "continue" }]))).toBe("game doing");
  });

  it("game: the game made for them appears, is ready, they open it and play it to the end", () => {
    let t = run(start(), skips(3));
    expect(at(t)).toBe("game doing");
    t = run(t, [asked("voice"), { type: "made", nodeId: "b1" }]);
    expect(at(t)).toBe("game waiting");
    expect(t.made).toBe("b1");
    t = run(t, [{ type: "made", nodeId: "b2" }, { type: "ready", nodeId: "b2" }]); // another slide isn't theirs
    expect(at(t)).toBe("game waiting");
    t = run(t, [{ type: "ready", nodeId: "b1" }]);
    expect(at(t)).toBe("game ready");
    expect(at(run(t, [{ type: "opened", nodeId: "b2" }]))).toBe("game ready");
    t = run(t, [{ type: "opened", nodeId: "b1" }]);
    expect(at(t)).toBe("game playing");
    expect(at(run(t, [{ type: "played", nodeId: "b2" }]))).toBe("game playing");
    expect(at(run(t, [{ type: "played", nodeId: "b1" }]))).toBe("game done");
  });

  it("game: opening it while it's still being made, then getting it ready, is still playing it", () => {
    const t = run(start(), [...skips(3), { type: "made", nodeId: "b1" }, { type: "opened", nodeId: "b1" }, { type: "ready", nodeId: "b1" }]);
    expect(at(t)).toBe("game playing");
    expect(at(run(t, [{ type: "played", nodeId: "b1" }]))).toBe("game done");
  });

  it("your slides: a course made since they set off counts when it opens with its slides already in", () => {
    let t = run(start(), skips(5));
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
    let t = run(start(), skips(5));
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
    const t = run(start(), skips(6));
    expect(t.status).toBe("finished");
    // With no board opened there is nothing to ask it for and none to go back from, so "make" and "return" go with "board".
    expect(t.skipped).toEqual(["listen", "ask", "board", "make", "return", "game", "map", "import"]);
    expect(t.done).toEqual([]);
  });

  it("knows the steps an open board lies over, so skipping into one of them closes the board (TourInDeck)", () => {
    expect(STEPS.filter((step) => !isOnBoard(step))).toEqual(["listen", "ask", "game", "map", "import"]);
    const onBoard: TourInput[] = [...skips(2), { type: "boardOpened", boardId: "b_1" }, { type: "continue" }];
    expect(isOnBoard(run(start(), onBoard).step)).toBe(true); // they ask for things on it
    expect(at(run(start(), [...onBoard, ...skips(2)]))).toBe("game doing"); // and the game needs the slide
  });

  it("skip during the green line goes on without marking the step skipped", () => {
    const t = run(start(), [{ type: "said" }, { type: "skip" }]);
    expect(at(t)).toBe("ask doing");
    expect(t.skipped).toEqual([]);
  });

  it("leaving stops it: nothing more changes it, and it shows nowhere", () => {
    const t = run(start(), [{ type: "leave" }, { type: "said" }, { type: "skip" }]);
    expect(t.status).toBe("left");
    expect(t.step).toBe("listen");
    expect(shownIn(t, "deck", "sess")).toBe(false);
    expect(shownIn(t, "pages")).toBe(false);
  });

  it("finish here ends it without their own slides", () => {
    const t = run(start(), [...skips(5), { type: "finish" }]);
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
    let t = run(start(), skips(5));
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
    const waiting = run(start(), [{ type: "said" }, { type: "continue" }, asked("popover")]);
    expect(needsHint(waiting, waiting.since + HINT_MS * 2)).toBe(false);
  });
});

describe("kept on this computer", () => {
  it("reads back what it wrote", () => {
    const t = run(start(), [{ type: "said" }, { type: "continue" }]);
    expect(parseTour(JSON.stringify(t))).toEqual(t);
  });

  it("anything else counts as no tour", () => {
    expect(parseTour(null)).toBeNull();
    expect(parseTour("{")).toBeNull();
    expect(parseTour(JSON.stringify({ ...start(), v: 3 }))).toBeNull();
    expect(parseTour(JSON.stringify({ ...start(), step: "pen" }))).toBeNull();
    // A tour of the VLA course, from before Dec 20.
    expect(parseTour(JSON.stringify({ ...start(), v: 1, step: "next" }))).toBeNull();
  });
});
