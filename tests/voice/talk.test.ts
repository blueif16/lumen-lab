// What becomes of spoken sentences: a pretend voice says words and stages in a row, and a pretend store writes down what it's told.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialState, WHOLE_SLIDE, type SessionState } from "../../lib/client/session-store";
import { createTalk, type TalkStore } from "../../lib/client/talk";
import type { VoiceOptions } from "../../lib/client/voice";
import type { Selection, StepAct, VoiceEvent } from "../../lib/types";
import { node } from "../deck/fixtures";
import { lesson, step, student } from "../lesson/fixtures";

type Stage = Extract<VoiceEvent, { type: "words" }>["stage"];
const nodes = [node("n1", "1"), node("n2", "2")];
const box: Selection = { kind: "region", bbox: [0.1, 0.1, 0.4, 0.4], text: "Tokens" };

let state: SessionState;
let did: string[];
let asked: { event: Parameters<TalkStore["ask"]>[0]; replaces?: string; seen: boolean }[];
let voices: (VoiceOptions & { stopped: boolean })[];
let talk: ReturnType<typeof createTalk>;
let changed: () => void;
let page: { hidden: boolean; focused: boolean; hasFocus: () => boolean; addEventListener: (n: string, f: () => void) => void; removeEventListener: () => void; seen?: () => void };

const say = (...said: [string, Stage][]) => { for (const [text, stage] of said) voices.at(-1)!.onWords({ type: "words", text, stage }); };
const questions = () => asked.map((a) => [a.event.question, a.replaces]);
/** His answer has begun, and they've had this long to read it. */
const answered = (ms = 3000) => { state = { ...state, loop: { ...state.loop, asking: false } }; changed(); vi.advanceTimersByTime(ms); };
/** Pressed for a moment, and the microphone has opened. */
const listen = () => { talk.down(); talk.up(); voices.at(-1)!.onLevel(0); };

beforeEach(() => {
  vi.useFakeTimers();
  page = { hidden: false, focused: true, hasFocus: () => page.focused, addEventListener: (_, f) => { page.seen = f; }, removeEventListener: () => { page.seen = undefined; } };
  vi.stubGlobal("document", page);
  [did, asked, voices] = [[], [], []];
  state = { ...initialState, status: "ready", nodes, currentId: "n1", loop: student(nodes, [lesson("n1", [step("s1", { say: "Nine words that take a little while to read." }), "s2"])]).s };
  const store: TalkStore = {
    getState: () => state, subscribe: (f) => { changed = f; return () => {}; },
    teach: (what) => { did.push(what.type === "choose" ? `choose ${what.option}` : what.type); },
    pick: (option) => { did.push(`pick ${option.label}`); },
    dispatch: (a) => { did.push(a.type === "goto" ? `goto ${a.nodeId}${a.teach ? " teach" : ""}` : a.type); },
    frame: () => ({}) as never, look: async () => ({ text: "seen" }),
    ask: (event, replaces, seen) => {
      asked.push({ event, replaces, seen: !!seen });
      const key = `q${asked.length}`;
      state = { ...state, popover: null, pen: null, asks: [{ key } as SessionState["asks"][0]], loop: { ...state.loop, asking: true } }; // as the real one does
      changed();
      return key;
    },
  };
  talk = createTalk(store, (options) => {
    const voice = { ...options, stopped: false };
    voices.push(voice);
    return { stop: () => { voice.stopped = true; } };
  });
  changed();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a sentence becomes a question", () => {
  it("when it's probably over, and only once", () => {
    listen();
    say(["What is", "hearing"], ["What is a token?", "maybe"]);
    expect(questions()).toEqual([["What is a token?", undefined]]);
    expect(talk.getState()).toMatchObject({ words: "What is a token?", over: true });
    say(["what is a token", "done"]);
    expect(asked).toHaveLength(1);
    expect(asked[0].event).toEqual({ nodeId: "n1", selection: WHOLE_SLIDE, preset: null, question: "What is a token?", source: "voice", cut: true });
    expect(talk.getState()).toMatchObject({ on: true, words: "", over: false });
  });

  it("again and whole when it went on after all, in place of the first one", () => {
    listen();
    say(["What is a token", "maybe"], ["What is a token and", "hearing"], ["What is a token and who makes it", "maybe"], ["What is a token and who makes it?", "done"]);
    expect(questions()).toEqual([["What is a token", undefined], ["What is a token and who makes it", "q1"]]);
    answered();
    say(["Why?", "done"]);
    expect(questions().at(-1)).toEqual(["Why?", undefined]);
  });

  it("together with the last one, as long as he's only thinking about that: they had paused in the middle", () => {
    listen();
    say(["When the camera moves", "done"], ["does it", "hearing"]);
    expect(talk.getState().words).toBe("When the camera moves does it");
    say(["does it learn again?", "maybe"], ["does it learn again?", "done"], ["Next.", "done"]);
    expect(questions()).toEqual([["When the camera moves", undefined], ["When the camera moves does it learn again?", "q1"]]);
    expect(did.at(-1)).toBe("next");
    answered();
    say(["Thanks, and why?", "done"]);
    expect(questions().at(-1)).toEqual(["Thanks, and why?", undefined]);
  });

  it("together with the last one, when he has only just begun to answer: nobody has read that yet", () => {
    listen();
    say(["What happens when the camera", "done"]);
    answered(1500);
    say(["is", "hearing"], ["is moved?", "done"]);
    expect(questions()).toEqual([["What happens when the camera", undefined], ["What happens when the camera is moved?", "q1"]]);
    answered(1500);
    state = { ...state, currentId: "n2" };
    say(["And what's this?", "done"]);
    expect(asked[2]).toMatchObject({ event: { nodeId: "n2", question: "And what's this?" }, replaces: undefined });
  });

  it("one after the other, for as long as they talk, and also the last words after the key has come up", () => {
    listen();
    say(["Draw it for me", "done"]);
    answered();
    say(["And what about", "hearing"]);
    talk.down();
    say(["And what about speed?", "done"]);
    expect(questions().map(([q]) => q)).toEqual(["Draw it for me", "And what about speed?"]);
    expect(talk.getState()).toMatchObject({ on: false, words: "" });
  });
});

describe("talking over him", () => {
  it("stops him at the first word, and again when they go on after he has begun to answer", () => {
    listen();
    say(["Wait why", "hearing"]);
    expect(did).toEqual(["touched"]);
    say(["Wait why is that", "maybe"], ["Wait why is that", "maybe"]);
    expect(did).toEqual(["touched"]);
    say(["Wait why is that so", "hearing"]);
    expect(did).toEqual(["touched", "touched"]);
  });

  it("isn't a cut once he has had the time to finish his step", () => {
    listen();
    vi.advanceTimersByTime(20_000);
    say(["Why?", "done"]);
    expect(asked[0].event.cut).toBeUndefined();
  });
});

describe("commands", () => {
  it("need no question, and wait until the sentence is surely over", () => {
    listen();
    say(["Next.", "maybe"]);
    expect(did).toEqual(["touched"]);
    say(["Next.", "done"], ["Go back.", "done"], ["Back to the lesson.", "done"]);
    expect(did.filter((d) => d !== "touched")).toEqual(["next", "back", "next"]);
    state = { ...state, loop: { ...state.loop, home: { nodeId: "n1", stepId: "s1" } } };
    say(["Back to the lesson.", "done"]);
    expect(did.at(-1)).toBe("resume");
    expect(asked).toEqual([]);
  });

  it("at the start of a longer sentence are part of the question", () => {
    listen();
    say(["Go back", "maybe"], ["Go back to what you said about tokens", "maybe"], ["Go back to what you said about tokens", "done"]);
    expect(did).not.toContain("back");
    expect(questions()).toEqual([["Go back to what you said about tokens", undefined]]);
  });

  it("stop: he stops, and goes on listening", () => {
    listen();
    say(["Stop", "hearing"], ["Stop.", "done"]);
    expect(new Set(did)).toEqual(new Set(["touched"]));
    expect(asked).toEqual([]);
    expect(talk.getState().on).toBe(true);
  });

  it("open it: the slide that was made, and a question when there is none", () => {
    listen();
    say(["Open it.", "done"]);
    expect(questions()).toEqual([["Open it.", undefined]]);
    state = { ...state, news: [{ id: "x", key: "k", kind: "slides", slides: ["n2"], by: "companion", state: "new", after: "k" }] };
    say(["Open it.", "done"]);
    expect(did.at(-1)).toBe("goto n2 teach");
  });

  it("move through the slides when he doesn't teach", () => {
    state = { ...state, loop: { ...state.loop, teaching: false } };
    listen();
    say(["Next.", "done"]);
    expect(did.at(-1)).toBe("goto n2");
  });
});

describe("when he has asked them something", () => {
  const asks = (act: StepAct) => { state = { ...state, loop: student(nodes, [lesson("n1", [step("s1", { act }), "s2"])]).s }; };

  it("the plain commands may be the answer, all but next and stop", () => {
    asks({ type: "reply" });
    listen();
    say(["Go back.", "done"]);
    expect(questions()).toEqual([["Go back.", undefined]]);
    say(["Next.", "done"], ["Stop.", "done"]);
    expect([did.includes("back"), did.includes("next"), asked.length]).toEqual([false, true, 1]);
  });

  it("the words of one of the answers pick it, and anything else is a question", () => {
    const option = (label: string, right: boolean) => ({ label, right, reply: "So." });
    asks({ type: "choose", options: [option("Go back", false), option("It would vanish", true)] });
    listen();
    say(["it would vanish", "maybe"]);
    expect(did).not.toContain("choose 1");
    say(["it would vanish.", "done"], ["Go back.", "done"], ["I have no idea", "done"]);
    answered();
    say(["The second one, I think.", "done"], ["The last one.", "done"], ["The fifth one.", "done"]);
    expect(did.filter((d) => d !== "touched")).toEqual(["choose 1", "choose 0", "choose 1", "choose 1"]);
    expect(questions()).toEqual([["I have no idea", undefined], ["The fifth one.", undefined]]);
  });

  it("once they've got it right, the words of an answer are a question", () => {
    asks({ type: "choose", options: [{ label: "The tap", right: true, reply: "Yes." }, { label: "The tank", right: false, reply: "No." }] });
    state = { ...state, loop: { ...state.loop, reply: "right" } };
    listen();
    say(["The tank.", "done"]);
    expect(questions()).toEqual([["The tank.", undefined]]);
  });

  it("what he offers to say is picked by its words or its place", () => {
    asks({ type: "offer", options: [{ label: "Go slower", question: "Can we go slower?", format: null }, { label: "Just continue", question: null, format: null }] });
    listen();
    say(["Okay, go slower.", "done"], ["The second one.", "done"], ["Why?", "done"]);
    expect(did.filter((d) => d !== "touched")).toEqual(["pick Go slower", "pick Just continue"]);
    expect(questions()).toEqual([["Why?", undefined]]);
  });
});

describe("what it's about", () => {
  it("the selection, also when the sentence goes on after the box has closed", () => {
    state = { ...state, popover: { nodeId: "n1", selection: box } };
    listen();
    say(["What is this", "maybe"], ["What is this for", "done"]);
    expect(asked.map((a) => a.event.selection)).toEqual([box, box]);
    answered();
    say(["And the rest?", "done"]);
    expect(asked[2].event.selection).toEqual(WHOLE_SLIDE);
  });

  it("something they pick while they talk, or draw, with its picture made once", () => {
    listen();
    say(["What is", "hearing"]);
    state = { ...state, pen: [[[0.2, 0.2], [0.4, 0.4]]] };
    say(["What is this", "maybe"], ["What is this for", "done"]);
    expect(asked.map((a) => [a.event.selection.kind, a.seen])).toEqual([["drawing", true], ["drawing", true]]);
  });

  it("the slide it was asked on, also when they've moved on by the end of the sentence", () => {
    listen();
    say(["What is this", "maybe"]);
    state = { ...state, currentId: "n2" };
    say(["What is this for", "done"]);
    answered();
    say(["And this?", "done"]);
    expect(asked.map((a) => a.event.nodeId)).toEqual(["n1", "n1", "n2"]);
  });
});

describe("the key", () => {
  it("held: it listens until the key comes up. Tapped: until the next press", () => {
    talk.down();
    expect(talk.getState()).toMatchObject({ on: false, starting: true });
    voices[0].onLevel(0.2);
    expect(talk.getState()).toMatchObject({ on: true, starting: false, level: 0.2 });
    vi.advanceTimersByTime(500);
    talk.up();
    expect([voices[0].stopped, talk.getState().on]).toEqual([true, false]);

    listen();
    vi.advanceTimersByTime(60_000);
    talk.up(); // the letter v, typed somewhere
    expect([voices[1].stopped, talk.getState().on]).toEqual([false, true]);
    talk.down();
    expect([voices[1].stopped, talk.getState().on]).toEqual([true, false]);
  });

  it("held while the window is left: it stops", () => {
    talk.down();
    page.focused = false;
    vi.advanceTimersByTime(300);
    expect(voices[0].stopped).toBe(true);
    page.focused = true;
    listen();
    page.focused = false;
    vi.advanceTimersByTime(60_000);
    expect(voices[1].stopped).toBe(false); // tapped, and the page can still be seen
  });

  it("doesn't listen while the page is hidden, and goes on when they're back", () => {
    listen();
    page.hidden = true;
    page.seen!();
    expect([voices[0].stopped, talk.getState().on]).toEqual([true, false]);
    voices[0].onEnd("stopped");
    page.hidden = false;
    page.seen!();
    voices[1].onLevel(0);
    expect(talk.getState().on).toBe(true);
    talk.down();
    expect(page.seen).toBeUndefined();
  });

  it("says why it stopped by itself, until the next press", () => {
    listen();
    voices[0].onEnd("failed");
    expect(talk.getState()).toMatchObject({ on: false, problem: "failed" });
    talk.down();
    expect(talk.getState()).toMatchObject({ starting: true, problem: null });
    expect(voices).toHaveLength(2);
    voices[0].onEnd("stopped"); // the old one has nothing to say any more
    expect(talk.getState().starting).toBe(true);
    voices[1].onEnd("usedUp", "You can ask again in 5 hours.");
    expect(talk.getState()).toMatchObject({ on: false, problem: "usedUp", usedUp: "You can ask again in 5 hours." });
    talk.down();
    expect(talk.getState()).toMatchObject({ problem: null, usedUp: null });
  });
});

describe("in Play, while he talks out loud", () => {
  const LINE = "Nine words that take a little while to read.";
  /** Play is on and he's in the middle of the first step. */
  const playing = (saying: string | null = LINE) => {
    state = { ...state, loop: { ...state.loop, play: true, paused: false } };
    talk = createTalk({ ...storeOf(), getState: () => state }, (options) => {
      const voice = { ...options, stopped: false };
      voices.push(voice);
      return { stop: () => { voice.stopped = true; } };
    }, () => saying);
  };
  // The store of the tests above, kept so a second talk can share it.
  const storeOf = (): TalkStore => ({
    getState: () => state, subscribe: (f) => { changed = f; return () => {}; },
    teach: (what) => { did.push(what.type === "touched" ? "touched" : what.type === "hold" ? `hold ${what.on ? "on" : "off"}` : what.type); },
    pick: () => {}, dispatch: (a) => { did.push(a.type); }, frame: () => ({}) as never, look: async () => ({ text: "seen" }),
    ask: (event) => { asked.push({ event, seen: false }); return `q${asked.length}`; },
  });

  it("the key stops him at once, before a word is heard", () => {
    playing();
    talk.down();
    expect(did).toEqual(["touched"]);
  });

  it("the microphone closed with nothing said: he goes on", () => {
    playing();
    talk.down();
    state = { ...state, loop: { ...state.loop, paused: true } };
    talk.down(); // a tap on the key again closes it
    expect(did).toEqual(["touched", "hold off"]);
  });

  it("his own voice from the speakers is no question; their own words are", () => {
    playing();
    listen();
    state = { ...state, loop: { ...state.loop, paused: true } };
    say(["words that take a little while", "done"]);
    expect(asked).toHaveLength(0);
    say(["What does read mean here?", "done"]);
    expect(questions()).toEqual([["What does read mean here?", undefined]]);
    talk.down();
    expect(did).not.toContain("hold off");
  });
});
