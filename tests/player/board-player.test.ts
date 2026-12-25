// The turn player on its own, with a voice driven by hand: items land when the voice reaches them, a line after a widget waits
// for it, and talking over him drops what he hadn't said and lands the rest at once.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBoardPlayer, putUpSeconds, WIDGET_WAIT_MS, type BoardPlayer, type Line, type PlayerVoice } from "../../lib/client/board-player";
import { HURRY } from "../../lib/board/pace";
import type { Place, StreamItem } from "../../lib/board/types";

const place: Place = { where: "next", of: null, col: null, row: null, w: 6, h: null };
let seq = 0;
const say = (turn: number, text: string, at: string | null = null): StreamItem =>
  ({ type: "say", text, at, face: "attentive", turn, seq: ++seq, sayId: `t${turn}.${seq}` });
const write = (turn: number, id: string): StreamItem => ({ type: "write", id, place, kind: "text", text: id, turn, seq: ++seq });
const widget = (turn: number, id: string): StreamItem =>
  ({ type: "widget", id, place: { ...place, h: 8 }, widget: { kind: "quiz", title: id, data: {} }, turn, seq: ++seq });

/** A voice that says a line only when the test says so. */
function handVoice() {
  const wanted: string[] = [];
  const said: { key: string; from: number }[] = [];
  let playing: { line: Line; on: { word: (n: number, left: number | null) => void; end: () => void } } | null = null;
  let stops = 0;
  const voice: PlayerVoice = {
    want: (line) => wanted.push(line.key),
    say: (line, from, on) => { playing = { line, on }; said.push({ key: line.key, from }); },
    stop: () => { playing = null; stops++; },
  };
  return {
    voice, wanted, said,
    get stops() { return stops; },
    get playing() { return playing?.line.key ?? null; },
    /** The word he begins, and the seconds of the line left: plenty unless the test says otherwise. */
    reach(word: number, left: number | null = 99) { playing!.on.word(word, left); },
    finish() {
      const p = playing!;
      playing = null;
      p.on.end();
    },
  };
}

let v: ReturnType<typeof handVoice>;
let carried: string[];
/** The seconds his hand got for each thing carried out. */
let paces: number[];
let heard: [string, number | "all"][];
let settled: Set<string>;
let player: BoardPlayer;
const ids = (items: StreamItem[]) => items.map((i) => ("id" in i && i.id ? i.id : i.type));

beforeEach(() => {
  vi.useFakeTimers();
  seq = 0;
  v = handVoice();
  carried = [];
  paces = [];
  heard = [];
  settled = new Set();
  player = createBoardPlayer("b1", {
    voice: v.voice,
    carry: (item, seconds) => { carried.push(ids([item])[0]); paces.push(seconds); },
    heard: (sayId, words) => heard.push([sayId, words]),
    isSettled: (id) => settled.has(id),
  });
});

describe("the board follows his voice", () => {
  it("carries out each item when the voice reaches it, and asks for every voice as its line comes", () => {
    player.accepted(1);
    const items = [write(1, "h1"), say(1, "First line here."), write(1, "f1"), write(1, "f2"), say(1, "Second line."), write(1, "case1")];
    for (const item of items) player.item(item);
    // Before the first say there's nothing to wait for. After it, everything waits for the voice.
    expect(carried).toEqual(["h1"]);
    expect(v.playing).toBe("board t1.2");
    expect(v.wanted).toEqual(["board t1.2", "board t1.5"]);
    expect(player.getState().doing).toBe("saying");

    v.reach(0);
    v.reach(2);
    expect(player.getState().word).toBe(2);
    expect(carried).toEqual(["h1"]);
    v.finish();
    expect(carried).toEqual(["h1", "f1", "f2"]);
    expect(v.playing).toBe("board t1.5");
    v.finish();
    expect(carried).toEqual(["h1", "f1", "f2", "case1"]);
    expect(heard).toEqual([["t1.2", "all"], ["t1.5", "all"]]);
    // The stream isn't over: he's thinking, not done.
    expect(player.getState().doing).toBe("waiting");
    player.ended(1);
    expect(player.getState().doing).toBe("idle");
    expect(player.isBusy()).toBe(false);
  });

  it("says the step's sentence first, and the turn after it", () => {
    player.intro({ key: "step a1.1", sayId: null, text: "Let's go to the board.", at: null, face: "attentive", source: { session: "s", lessonId: "a1", stepId: "a1.1" } });
    player.accepted(1);
    player.item(say(1, "Here is the rule."));
    player.item(write(1, "f1"));
    expect(v.playing).toBe("step a1.1");
    expect(v.wanted).toEqual(["step a1.1", "board t1.1"]);
    v.finish();
    expect(v.playing).toBe("board t1.1");
    expect(carried).toEqual([]);
    v.finish();
    expect(carried).toEqual(["f1"]);
    // The step's sentence isn't one of the board's lines.
    expect(heard).toEqual([["t1.1", "all"]]);
  });

  it("puts up a widget that comes late as soon as it's there, and says the line after it once it's ready", () => {
    player.accepted(1);
    player.item(say(1, "Here's a tank you can fill."));
    v.finish();
    // The voice got there before the widget did.
    expect(player.getState().doing).toBe("waiting");
    player.item(widget(1, "lab1"));
    expect(carried).toEqual(["lab1"]);
    player.item(say(1, "Try it: make the roof bigger."));
    // It is building: "try it" waits.
    expect(v.playing).toBe(null);
    expect(player.getState().doing).toBe("building");
    settled.add("lab1");
    player.settled("lab1");
    expect(v.playing).toBe("board t1.3");
  });

  it("doesn't wait forever for a widget that never says ready", () => {
    player.accepted(1);
    player.item(say(1, "Here's a quiz."));
    player.item(widget(1, "q1"));
    player.item(say(1, "Try it."));
    v.finish();
    expect(carried).toEqual(["q1"]);
    expect(player.getState().doing).toBe("building");
    vi.advanceTimersByTime(WIDGET_WAIT_MS - 1);
    expect(v.playing).toBe(null);
    vi.advanceTimersByTime(1);
    expect(v.playing).toBe("board t1.3");
  });
});

describe("he talks while he writes", () => {
  it("puts up what comes after a line while he says it, one after another, so the last is done as he finishes", () => {
    player.accepted(1);
    const items = [say(1, "Three things go in, and one comes out."), write(1, "in1"), write(1, "out1"), say(1, "Now the middle.")];
    for (const item of items) player.item(item);
    const [a, b] = [putUpSeconds(items[1]), putUpSeconds(items[2])];
    v.reach(0, 3);
    v.reach(2, a + b + 0.01);
    expect(carried).toEqual([]);
    v.reach(3, a + b);
    expect(carried).toEqual(["in1"]);
    v.reach(4, b + 0.01);
    expect(carried).toEqual(["in1"]);
    v.reach(5, b);
    expect(carried).toEqual(["in1", "out1"]);
    // The next line still waits for this one.
    expect(v.playing).toBe("board t1.1");
    v.finish();
    expect(v.playing).toBe("board t1.4");
    expect(carried).toEqual(["in1", "out1"]);
  });

  it("leaves the buttons until he has said the line", () => {
    player.accepted(1);
    const items = [say(1, "That's the whole picture."), write(1, "h1")];
    items.push({ type: "return", turn: 1, seq: ++seq });
    for (const item of items) player.item(item);
    v.reach(0, 0);
    expect(carried).toEqual(["h1"]);
    v.finish();
    expect(carried).toEqual(["h1", "return"]);
  });

  it("puts things up at half the line when the voice can't tell the time left", () => {
    player.accepted(1);
    for (const item of [say(1, "one two three four"), write(1, "w1")]) player.item(item);
    v.reach(0, null);
    expect(carried).toEqual([]);
    v.reach(1, null);
    expect(carried).toEqual(["w1"]);
  });

  it("puts up what comes late in the line at the next word, and nothing twice: not after a pause, not at the end", () => {
    player.accepted(1);
    player.item(say(1, "First this. Then that."));
    v.reach(3, 0.2);
    player.item(write(1, "late"));
    expect(carried).toEqual([]);
    v.reach(4, 0.1);
    expect(carried).toEqual(["late"]);
    player.hold();
    player.goOn();
    v.reach(2, 0);
    v.finish();
    player.ended(1);
    expect(carried).toEqual(["late"]);
  });

  it("puts nothing up twice when they talk over him", () => {
    player.accepted(1);
    const items = [say(1, "Look at these two."), write(1, "x1"), write(1, "x2")];
    for (const item of items) player.item(item);
    // Time for both, but not yet for the last alone: the first goes up.
    v.reach(2, putUpSeconds(items[2]) + 0.05);
    expect(carried).toEqual(["x1"]);
    player.interrupt();
    expect(carried).toEqual(["x1", "x2"]);
  });

  it("writes at a hand's pace, quicker when the line leaves less time, and at once when they go ahead", () => {
    const text = { ...write(1, "t"), text: "word ".repeat(12).trim() } as StreamItem, own = putUpSeconds(text);
    expect(own).toBeGreaterThan(0.8);
    const paceWith = (left: number) => {
      player.accepted(1);
      player.item(say(1, "one two three four"));
      player.item({ ...text, seq: ++seq });
      v.reach(0, left);
      v.finish();
      return paces.at(-1)!;
    };
    expect(paceWith(own)).toBeCloseTo(own);
    expect(paceWith(own * 0.7)).toBeCloseTo(own * 0.7);
    // A line that is nearly over: his hand hurries only so much, and goes on under the next line.
    expect(paceWith(0.05)).toBeCloseTo(own * HURRY);
    player.ended(1);
    player.accepted(2);
    player.item(say(2, "five six seven"));
    player.item({ ...text, turn: 2, seq: ++seq });
    player.interrupt();
    expect(paces).toHaveLength(4);
    expect(paces.at(-1)).toBe(0);
  });

  it("draws while he says the line before, and leaves nobody waiting for the drawing", () => {
    const line = say(1, "First the ball.");
    const sketch: StreamItem = { type: "sketch", id: "s1", place, units: [10, 6], strokes: [{ id: "a", draw: "line", points: [[1, 1], [9, 1]] }, { id: "b", draw: "circle", at: [5, 3], r: 1, label: "ball" }], turn: 1, seq: ++seq };
    const more: StreamItem = { type: "draw", id: "s1", strokes: [{ id: "c", draw: "arrow", points: ["b", [9, 3]] }], turn: 1, seq: ++seq };
    player.accepted(1);
    for (const it of [line, sketch, more, say(1, "And off it goes.", "s1.c")]) player.item(it);
    v.reach(0, putUpSeconds(sketch) + putUpSeconds(more) - 0.01);
    expect(carried).toEqual(["s1"]);
    v.reach(2, 0.2);
    expect(carried).toEqual(["s1", "s1"]);
    v.finish();
    // The next line starts at once, and points at a stroke by its name.
    expect(player.getState().line?.at).toBe("s1.c");
  });

  it("takes about as long as the board takes to write it in", () => {
    const short = putUpSeconds({ ...write(1, "h"), text: "What goes in" } as StreamItem);
    const long = putUpSeconds({ ...write(1, "t"), text: "word ".repeat(120).trim() } as StreamItem);
    expect(short).toBeGreaterThan(0.1);
    expect(short).toBeLessThan(1);
    // However long the text, the longest a hand takes over it.
    expect(long).toBe(4.2);
    expect(putUpSeconds(widget(1, "q1"))).toBeCloseTo(0.45);
  });
});

describe("pausing", () => {
  it("stops at once and goes on at the start of the sentence it was in", () => {
    player.accepted(1);
    player.item(say(1, "One two three. Four five six seven."));
    player.item(write(1, "f1"));
    v.reach(5);
    player.hold();
    expect(v.stops).toBe(1);
    expect(player.getState().doing).toBe("held");
    expect(carried).toEqual([]);
    player.goOn();
    expect(v.said.at(-1)).toEqual({ key: "board t1.1", from: 3 });
    v.finish();
    expect(carried).toEqual(["f1"]);
    expect(heard).toEqual([["t1.1", "all"]]);
  });

  it("isn't stopped by a touch when he isn't in the middle of anything, and says what comes next", () => {
    player.hold();
    expect(player.getState().doing).toBe("idle");
    player.accepted(1);
    // He's thinking about what they asked. Trying something on the board meanwhile doesn't take the answer away.
    player.hold();
    expect(player.getState().doing).toBe("waiting");
    player.item(say(1, "Here it is."));
    expect(v.playing).toBe("board t1.1");
    v.finish();
    player.ended(1);
    player.hold();
    expect(player.getState().doing).toBe("idle");
  });

  it("is over with the last thing he had to do, so nothing is left to go on with", () => {
    player.accepted(1);
    player.item(say(1, "One two."));
    v.finish();
    expect(player.getState().doing).toBe("waiting");
    player.hold();
    expect(player.getState().doing).toBe("held");
    player.ended(1);
    expect(player.getState().doing).toBe("idle");
    player.accepted(2);
    player.item(say(2, "Another."));
    expect(v.playing).toBe("board t2.2");
  });

  it("while they type or talk he doesn't begin on anything, also what comes meanwhile, and a touch then lets him begin", () => {
    player.hold(true);
    expect(player.getState().doing).toBe("idle");
    player.hold();
    player.accepted(1);
    player.item(write(1, "f0"));
    expect(carried).toEqual(["f0"]);
    player.ended(1);
    player.hold(true);
    player.accepted(2);
    expect(player.getState().doing).toBe("waiting");
    player.item(write(2, "h1"));
    expect([player.getState().doing, carried]).toEqual(["held", ["f0"]]);
    player.goOn();
    expect(carried).toEqual(["f0", "h1"]);
  });

  it("carries nothing out while held, also what comes meanwhile", () => {
    player.hold(true);
    player.accepted(1);
    player.item(write(1, "h1"));
    player.item(say(1, "Hello there."));
    expect(carried).toEqual([]);
    expect(v.playing).toBe(null);
    player.goOn();
    expect(carried).toEqual(["h1"]);
    expect(v.playing).toBe("board t1.2");
  });
});

describe("talking over him", () => {
  it("tells how much of each line was heard, drops what he hadn't said, and lands the rest at once and in order", () => {
    player.accepted(1);
    for (const item of [say(1, "A whole first line."), write(1, "f1"), say(1, "Second line with six words."), write(1, "f2"), say(1, "Third line."), widget(1, "w1")]) player.item(item);
    v.finish();
    v.reach(0);
    v.reach(3);
    // V goes down: he stops at once. Then their sentence goes to him.
    player.hold();
    expect(v.playing).toBe(null);
    expect(player.interrupt()).toBe(true);
    expect(heard).toEqual([["t1.1", "all"], ["t1.3", 4], ["t1.5", 0]]);
    expect(carried).toEqual(["f1", "f2", "w1"]);
    // The model call is let finish: what else comes of that turn lands at once, and its lines are never said.
    player.item(write(1, "f3"));
    player.item(say(1, "A line nobody hears."));
    expect(carried).toEqual(["f1", "f2", "w1", "f3"]);
    expect(heard.at(-1)).toEqual(["t1.8", 0]);
    expect(v.wanted).not.toContain("board t1.8");
    expect(v.playing).toBe(null);
  });

  it("cuts in without a pause first, as typing a question and sending it does", () => {
    player.accepted(1);
    player.item(say(1, "One two three four."));
    v.reach(1);
    expect(player.interrupt()).toBe(true);
    expect(v.stops).toBe(1);
    expect(heard).toEqual([["t1.1", 2]]);
  });

  it("plays the new turn only after the one it cut off has come to its end", () => {
    player.accepted(1);
    player.item(say(1, "Old line."));
    player.interrupt();
    player.accepted(2);
    player.item(say(2, "New line."));
    expect(v.playing).toBe(null);
    player.item(write(1, "late1"));
    player.ended(1);
    expect(carried).toEqual(["late1"]);
    expect(v.playing).toBe("board t2.2");
    // The new turn isn't cut: it plays as usual.
    v.finish();
    expect(heard).toEqual([["t1.1", 0], ["t2.2", "all"]]);
  });

  it("takes away what he said before, so an old line doesn't stand under a new question", () => {
    player.accepted(1);
    player.item(say(1, "Old line."));
    v.finish();
    player.ended(1);
    expect(player.getState().line?.text).toBe("Old line.");
    player.interrupt();
    expect(player.getState().line).toBeNull();
  });

  it("isn't a cut when he had finished", () => {
    player.accepted(1);
    player.item(say(1, "Done now."));
    v.finish();
    player.ended(1);
    expect(player.interrupt()).toBe(false);
  });

  it("is a cut while the turn is still being written, even with nothing to say yet", () => {
    player.accepted(1);
    expect(player.interrupt()).toBe(true);
  });
});

describe("closing", () => {
  it("stops the voice and carries nothing more out", () => {
    player.accepted(1);
    player.item(say(1, "Something."));
    player.item(write(1, "f1"));
    player.stop();
    expect(v.stops).toBe(1);
    player.item(write(1, "f2"));
    expect(carried).toEqual([]);
  });
});
