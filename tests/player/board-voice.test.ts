// The board's voice with a pretend audio element: a sound whose clock stops moving while it says it's playing (the
// machine's sound output froze) is noticed after STALL_MS, and the rest of the line goes on in words only, so the board
// never waits forever. A sound that keeps moving is left alone. Also the time left in the line that comes with each word.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBoardVoice } from "../../components/guide/board-voice";
import type { Line } from "../../lib/client/board-player";
import { STALL_MS, watchStall } from "../../lib/client/stall";

/** An audio element that plays only as far as the test moves its clock. */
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

const line: Line = { key: "board t1.1", sayId: "t1.1", text: "one two three", at: null, face: "attentive", source: { board: "b1", sayId: "t1.1" } };
const words = [{ start: 0, end: 0.3 }, { start: 0.4, end: 0.7 }, { start: 0.8, end: 1.1 }];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] });
  FakeAudio.made = [];
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ lang: "en", voice: "hermes", made: [], clips: [{ audio: btoa("mp3"), from: 0, words, duration: 1.3 }] })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function start() {
  const voice = createBoardVoice(1);
  const told: [number, number | null][] = [];
  let ended = false;
  voice.say(line, 0, { word: (n, left) => told.push([n, left]), end: () => { ended = true; } });
  await vi.advanceTimersByTimeAsync(0);
  const audio = FakeAudio.made[0];
  expect(audio.paused).toBe(false);
  return { voice, told, audio, isEnded: () => ended };
}

describe("a sound that stops moving", () => {
  it("is noticed after STALL_MS, and the line goes on in words only from the next word", async () => {
    const { voice, told, audio, isEnded } = await start();
    audio.currentTime = 0.45;
    await vi.advanceTimersByTimeAsync(100);
    expect(told.map(([n]) => n)).toEqual([0, 1]);
    // The clock stops here, the element still not paused.
    await vi.advanceTimersByTimeAsync(STALL_MS - 200);
    expect(voice.timings()[0].stalled).toBeNull();
    expect(told.map(([n]) => n)).toEqual([0, 1]);
    await vi.advanceTimersByTimeAsync(300);
    expect(voice.timings()[0].stalled).not.toBeNull();
    expect(audio.src).toBe("");
    // Then the rest at reading pace, and the line ends: the board goes on.
    await vi.advanceTimersByTimeAsync(3000);
    expect(told.map(([n]) => n)).toEqual([0, 1, 2]);
    expect(isEnded()).toBe(true);
  });

  it("leaves a sound that keeps moving alone", async () => {
    const { voice, told, audio, isEnded } = await start();
    for (let t = 0; t <= 1.3; t += 0.1) {
      audio.currentTime = t;
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(voice.timings()[0].stalled).toBeNull();
    expect(told.map(([n]) => n)).toEqual([0, 1, 2]);
    audio.onended?.();
    expect(isEnded()).toBe(true);
  });

  it("tells with each word how much of the line is left to say, to the end of its last word", async () => {
    const { told, audio } = await start();
    audio.currentTime = 0.45;
    await vi.advanceTimersByTimeAsync(40);
    const [, left] = told.at(-1)!;
    expect(left).toBeCloseTo(1.1 - 0.45, 2);
  });
});

describe("watchStall", () => {
  it("is stalled once the clock hasn't moved for the whole time, and starts over when it moves", () => {
    const w = watchStall(1000);
    expect(w.stalled(0, 0)).toBe(false);
    expect(w.stalled(0, 999)).toBe(false);
    expect(w.stalled(0, 1000)).toBe(true);
    expect(w.stalled(0.1, 1100)).toBe(false);
    expect(w.stalled(0.1, 2099)).toBe(false);
  });
});
