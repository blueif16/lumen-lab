// His voice starting while it is still being recorded, with a pretend browser: a sentence begins once a little of its sound is
// here, the rest is added while it plays, and the real times of its words take over without the light ever going back. A sound
// that doesn't come in time gives the words alone. A browser that can't play a growing mp3 waits for all of it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBoardVoice } from "../../components/guide/board-voice";
import type { Line as BoardLine } from "../../lib/client/board-player";
import { Sound, WAIT_MS } from "../../lib/client/line-voice";
import type { Line } from "../../lib/lesson/loop";
import type { SpeechStreamEvent } from "../../lib/types";
import { liveVoice, sound } from "./voice-events";

let wanted: { line: Line; from: number } | null = null;
vi.mock("../../lib/lesson/loop", async (real) => ({
  ...(await real<typeof import("../../lib/lesson/loop")>()),
  linesAhead: () => [],
  voiceNow: () => wanted,
}));
vi.mock("../../lib/client/session-store", () => ({ shownNodes: () => [] }));
let away: string | null = null;
vi.mock("../../lib/client/away", async (real) => ({ ...(await real<object>()), awayNow: () => away }));
const { createSpeech } = await import("../../lib/client/speech");

class FakeAudio {
  static made: FakeAudio[] = [];
  paused = true; currentTime = 0; volume = 1; playbackRate = 1; preservesPitch = true;
  onended: (() => void) | null = null;
  constructor(public src: string) { FakeAudio.made.push(this); }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  removeAttribute() { this.src = ""; }
  load() {}
}
/** What was put into it, and whether it was told that that's all. */
class FakeMedia extends EventTarget {
  static made: FakeMedia[] = [];
  static isTypeSupported = (type: string) => type === "audio/mpeg";
  readyState = "closed"; got = 0;
  buffer = Object.assign(new EventTarget(), { updating: false, appendBuffer: (b: Uint8Array) => {
    if (this.buffer.updating) throw new Error("still busy");
    this.buffer.updating = true;
    this.got += b.length;
    setTimeout(() => { this.buffer.updating = false; this.buffer.dispatchEvent(new Event("updateend")); }, 1);
  } });
  constructor() {
    super();
    FakeMedia.made.push(this);
    setTimeout(() => { this.readyState = "open"; this.dispatchEvent(new Event("sourceopen")); }, 1);
  }
  addSourceBuffer() { return this.buffer; }
  endOfStream() { this.readyState = "ended"; }
}

const line: Line = { nodeId: "n1", lessonId: "l1", stepId: "s1", part: "say", text: "One two. Three four." };
const clips = [0, 2].map((from) => ({ from, words: [{ start: 0, end: 0.3 }, { start: 0.4, end: 0.7 }], duration: 0.9 }));
const voice: SpeechStreamEvent = { type: "voice", lang: "en", voice: "aura-2-hermes-en", clips };
let listener: () => void = () => {};
const dispatch = vi.fn();
const store = { getState: () => ({ loop: { play: true, nodeId: "n1", targets: { n1: 1 } } }), subscribe: (l: () => void) => { listener = l; return () => {}; }, dispatch };
const told = () => dispatch.mock.calls.map(([a]) => a.what.word as number | "done");
const tick = (ms = 5) => vi.advanceTimersByTimeAsync(ms);
let live: ReturnType<typeof liveVoice>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] });
  FakeAudio.made = [];
  FakeMedia.made = [];
  dispatch.mockClear();
  wanted = { line, from: 0 };
  live = liveVoice();
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("MediaSource", FakeMedia);
  vi.spyOn(URL, "createObjectURL").mockImplementation((x) => (x instanceof FakeMedia ? "blob:growing" : "blob:whole"));
  vi.stubGlobal("fetch", vi.fn(async () => live.response));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function play() {
  const speech = createSpeech(store as never, "sess");
  speech.start();
  live.send(voice);
  await tick();
  return speech;
}

describe("Play: a sentence that is still being recorded", () => {
  it("starts once a little of its sound is here, and gets the rest while it plays", async () => {
    const speech = await play();
    live.send(sound(0, 1000));
    await tick();
    expect(FakeAudio.made).toHaveLength(0);
    expect(speech.getState()).toMatchObject({ word: -1, speaking: false });
    live.send(sound(0, 1000));
    await tick();
    expect(FakeAudio.made[0]).toMatchObject({ src: "blob:growing", paused: false });
    expect(speech.getState()).toMatchObject({ word: 0, speaking: true });
    expect(FakeMedia.made[0].got).toBe(2000);
    live.send(sound(0, 500), sound(0, 700), { type: "whole", clip: 0 });
    await tick(20);
    expect(FakeMedia.made[0]).toMatchObject({ got: 3200, readyState: "ended" });
    // The second sentence is made ready while the first is said, and goes on without a gap.
    live.send(sound(1, 2000));
    await tick();
    expect(FakeAudio.made).toHaveLength(2);
    FakeAudio.made[0].onended!();
    await tick();
    expect(FakeAudio.made[1].paused).toBe(false);
    expect(speech.getState()).toMatchObject({ word: 2, speaking: true });
    FakeAudio.made[1].onended!();
    await tick();
    expect(told()).toEqual(["done"]);
  });

  it("takes the real times of the words when they come, and the light never goes back", async () => {
    const speech = await play();
    live.send(sound(0, 2000));
    await tick();
    FakeAudio.made[0].currentTime = 0.45;
    await tick(60);
    expect(speech.getState().word).toBe(1);
    // The second word is really said later than that.
    live.send({ type: "times", clip: 0, words: [{ start: 0.1, end: 0.5 }, { start: 0.6, end: 0.9 }], duration: 1 });
    await tick(60);
    expect(speech.getState().word).toBe(1);
  });

  it("waits in the middle of a line for a sentence that isn't here yet, without lighting its words", async () => {
    const speech = await play();
    live.send(sound(0, 2000), { type: "whole", clip: 0 });
    await tick();
    FakeAudio.made[0].onended!();
    await tick(1000);
    expect(speech.getState()).toMatchObject({ word: 0, speaking: false });
    live.send(sound(1, 2000));
    await tick();
    expect(speech.getState()).toMatchObject({ word: 2, speaking: true });
  });

  it("says the line in words only when no sound came in time, or it failed", async () => {
    const speech = await play();
    await tick(WAIT_MS - 100);
    expect(speech.getState().word).toBe(-1);
    await tick(100 + 4 * 280 + 1300);
    expect(told()).toEqual(["done"]);

    dispatch.mockClear();
    live = liveVoice();
    wanted = { line: { ...line, stepId: "s2" }, from: 0 };
    listener();
    await tick();
    live.send(voice, { type: "failed", clip: 0 });
    await tick(4 * 280 + 1300);
    expect(told()).toEqual(["done"]);
    expect(FakeAudio.made).toHaveLength(0);
  });

  it("tells the loop nothing when he's stopped before he has said anything", async () => {
    await play();
    wanted = null;
    listener();
    await tick();
    expect(told()).toEqual([]);
  });
});

describe("a line that is only on the page, about an outage", () => {
  const own: Line = { ...line, lessonId: "here:away:ask:1", stepId: "away:ask:1" };
  const asked = () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init!.body)));
  it("is asked for by its words, because it's in no lesson", async () => {
    wanted = { line: own, from: 0 };
    away = "refused";
    await play();
    expect(asked()).toEqual([{ own: line.text, voice: "hermes" }]);
  });
  it("isn't asked for when the server is what he can't reach: he says it in words", async () => {
    wanted = { line: own, from: 0 };
    away = "offline";
    const speech = await play();
    expect(asked()).toEqual([]);
    await tick(2 * 280 + 20);
    expect(speech.getState()).toMatchObject({ word: 2, speaking: false });
    away = null;
  });
});

describe("the board: a sentence that is still being recorded", () => {
  const said: BoardLine = { key: "board t1.1", sayId: "t1.1", text: "One two. Three four.", at: null, face: "attentive", source: { board: "b1", sayId: "t1.1" } };
  it("starts early, and says the line in words only when its sound never comes", async () => {
    const board = createBoardVoice(1);
    const words: number[] = [];
    let ended = false;
    board.say(said, 0, { word: (n) => words.push(n), end: () => { ended = true; } });
    live.send(voice, sound(0, 2000));
    await tick();
    expect(FakeAudio.made[0]).toMatchObject({ src: "blob:growing", paused: false });
    expect(board.timings()[0]).toMatchObject({ silent: false, stalled: null });
    FakeAudio.made[0].onended!();
    await tick(WAIT_MS + 3 * 280 + 1300);
    expect(ended).toBe(true);
    expect(words).toEqual([0, 1, 2, 3]);
  });
});

describe("a sound", () => {
  it("can only start once all of it is here in a browser that can't play a growing mp3", async () => {
    vi.stubGlobal("MediaSource", undefined);
    const s = new Sound();
    s.add(new Uint8Array(9000));
    expect(s.playable).toBe(false);
    s.end();
    expect(s.playable).toBe(true);
    expect(s.open().src).toBe("blob:whole");
  });

  it("is ready as soon as it can start, and not when it fails or takes too long", async () => {
    const [early, late, broken] = [new Sound(), new Sound(), new Sound()];
    const got = Promise.all([early.ready(), late.ready(100), broken.ready()]);
    early.add(new Uint8Array(2000));
    broken.fail();
    await tick(200);
    expect(await got).toEqual([true, false, false]);
  });
});
