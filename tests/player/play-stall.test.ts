// Play mode's voice with a pretend audio element, as the board's voice is checked: a sound whose clock stops while it says it
// plays is noticed after STALL_MS, the rest of the line goes on in words only and the loop hears it's done, and a student who
// stops him after that still hears from the start of the sentence he was in. A sound that keeps moving is left alone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Line } from "../../lib/lesson/loop";
import { STALL_MS } from "../../lib/client/stall";

let wanted: { line: Line; from: number } | null = null;
vi.mock("../../lib/lesson/loop", async (real) => ({
  ...(await real<typeof import("../../lib/lesson/loop")>()),
  linesAhead: () => [],
  voiceNow: () => wanted,
}));
vi.mock("../../lib/client/session-store", () => ({ shownNodes: () => [] }));
const { createSpeech } = await import("../../lib/client/speech");

class FakeAudio {
  static made: FakeAudio[] = [];
  paused = true;
  currentTime = 0;
  volume = 1;
  playbackRate = 1;
  preservesPitch = true;
  onended: (() => void) | null = null;
  constructor(public src: string) { FakeAudio.made.push(this); }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  removeAttribute() { this.src = ""; }
  load() {}
}

const line: Line = { nodeId: "n1", lessonId: "l1", stepId: "s1", part: "say", text: "One two. Three four." };
const other: Line = { ...line, stepId: "s2", text: "Five six." };
const spoken = (text: string) => {
  const n = text.split(" ").length;
  // One clip a sentence of two words, each word 0.3 s with 0.1 s between.
  const clips = Array.from({ length: n / 2 }, (_, i) => ({
    audio: btoa("mp3"), from: i * 2, words: [{ start: 0, end: 0.3 }, { start: 0.4, end: 0.7 }], duration: 0.9,
  }));
  return { lang: "en", voice: "aura-2-hermes-en", clips, made: [] };
};

let listener: () => void = () => {};
const dispatch = vi.fn();
const store = {
  getState: () => ({ loop: { play: true, nodeId: "n1", targets: { n1: 1 } } }),
  subscribe: (l: () => void) => { listener = l; return () => {}; },
  dispatch,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] });
  FakeAudio.made = [];
  dispatch.mockClear();
  wanted = { line, from: 0 };
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { stepId } = JSON.parse(init.body as string) as { stepId: string };
    return Response.json(spoken(stepId === "s1" ? line.text : other.text));
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function start() {
  const speech = createSpeech(store as never, "sess");
  speech.start();
  await vi.advanceTimersByTimeAsync(0);
  const audio = FakeAudio.made[0];
  expect(audio.paused).toBe(false);
  expect(speech.getState().speaking).toBe(true);
  return { speech, audio };
}
const told = () => dispatch.mock.calls.map(([a]) => a.what.word as number | "done");

describe("Play: a sound that stops moving", () => {
  it("is noticed after STALL_MS, and the rest of the line goes on in words only to its end", async () => {
    const { speech, audio } = await start();
    audio.currentTime = 0.45;
    await vi.advanceTimersByTimeAsync(60);
    expect(speech.getState().word).toBe(1);
    await vi.advanceTimersByTimeAsync(STALL_MS - 200);
    expect(speech.getState().speaking).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(speech.getState().speaking).toBe(false);
    // Both its sound and the next sentence's, made ahead, are let go, and no new sound is made for the rest of the line.
    expect(FakeAudio.made.map((a) => a.src)).toEqual(["", ""]);
    // Noticed at the tick 3 s after the clock last moved, so 0.13 s ago: the first sentence's words were all said, and the
    // second's first word (0.28 s each) is being said.
    expect(speech.getState().word).toBe(2);
    await vi.advanceTimersByTimeAsync(3000);
    expect(FakeAudio.made).toHaveLength(2);
    expect(told()).toEqual(["done"]);
  });

  it("stopped after that, the loop still hears the start of the sentence he was in", async () => {
    const { speech, audio } = await start();
    audio.currentTime = 0.45;
    await vi.advanceTimersByTimeAsync(STALL_MS + 400);
    // The second word of the second sentence.
    expect(speech.getState().word).toBe(3);
    wanted = { line: other, from: 0 };
    listener();
    await vi.advanceTimersByTimeAsync(0);
    expect(told()).toEqual([2]);
  });

  it("leaves a sound that keeps moving alone", async () => {
    const { speech, audio } = await start();
    for (let t = 0; t <= 0.9; t += 0.1) {
      audio.currentTime = t;
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(speech.getState()).toMatchObject({ speaking: true, word: 1 });
    audio.onended?.();
    await vi.advanceTimersByTimeAsync(0);
    // The next sentence plays the sound made ahead.
    expect(FakeAudio.made[1].paused).toBe(false);
    expect(FakeAudio.made).toHaveLength(2);
  });
});
