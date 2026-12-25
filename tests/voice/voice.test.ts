// The way from the microphone to Deepgram, and what comes back, also when something on it breaks. The microphone, our server
// that hands out passes, and Deepgram are pretend ones.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONGEST_MS, startVoice, wordsIn, type Ear, type Voice } from "../../lib/client/voice";
import { listening } from "../../lib/voice";

/** A pretend Deepgram connection. It opens at once, and closes when it's asked for the last words, as the real one does. */
class Deepgram {
  static OPEN = 1;
  readyState = 0;
  bufferedAmount = 0;
  /** The sound it got, numbered as it was said. */
  got: number[] = [];
  /** What it was asked for besides sound. */
  asked: string[] = [];
  onopen = () => {};
  onclose = () => {};
  onmessage: (m: { data: unknown }) => void = () => {};
  constructor(readonly url: string, readonly protocols: string[]) {
    lines.push(this);
    setTimeout(() => this.open(), 0);
  }
  open() { if (this.readyState === 0) { this.readyState = 1; this.onopen(); } }
  send(data: string | ArrayBuffer) {
    if (typeof data !== "string") return void this.got.push(...new Int16Array(data));
    const { type } = JSON.parse(data) as { type: string };
    this.asked.push(type);
    if (type === "CloseStream") setTimeout(() => this.close(), 0);
  }
  says(event: string, transcript = "") { this.onmessage({ data: JSON.stringify({ type: "TurnInfo", event, transcript }) }); }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose();
  }
}

let lines: Deepgram[];
/** Our server can be reached, and gives passes. */
let up: boolean;
let passes: { courseId: string | null }[];
let hears: string[];
let end: string | null;
let why: string | undefined;
let late: boolean[];
let mic: { piece: (n: number) => void; gone: () => void; open: boolean };
let voice: Voice;

beforeEach(() => {
  vi.useFakeTimers();
  [lines, up, passes, hears, end, late, why] = [[], true, [], [], null, [], undefined];
  vi.stubGlobal("WebSocket", Deepgram);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (!up) throw new TypeError("refused");
    expect([url, init.method]).toEqual(["/api/voice/token", "POST"]);
    passes.push(JSON.parse(String(init.body)));
    return Response.json({ url: "wss://api.deepgram.com/v2/listen?model=flux-general-multi", token: `pass${passes.length}`, expiresIn: 30 });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ms = (n: number) => vi.advanceTimersByTimeAsync(n);
async function start(microphone?: () => Promise<() => void>) {
  voice = startVoice({
    courseId: "c1", onLevel: () => {}, onLate: (is) => late.push(is), onEnd: (how, words) => { [end, why] = [how, words]; },
    onWords: ({ text, stage }) => hears.push(`${text} (${stage})`),
  }, microphone ?? (async (onPiece, onGone) => {
    mic = { piece: (n) => { if (mic.open) onPiece(new Int16Array([n]).buffer); }, gone: onGone, open: true };
    return () => { mic.open = false; };
  }));
  await ms(0);
}
/** So many tenths of a second of sound, numbered on. */
let n = 0;
async function talk(pieces: number) { for (let i = 0; i < pieces; i++) { mic.piece(++n); await ms(100); } }
beforeEach(() => { n = 0; });
const upTo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const got = () => lines.flatMap((l) => l.got);

describe("what Deepgram says", () => {
  it("a sentence stays probably over until it's taken back or surely over", () => {
    const ear: Ear = { speaking: false, over: false };
    const said = [
      ["Update", "What"], // a guess, before anyone has begun
      ["StartOfTurn", "What"], ["Update", "What is it"], ["EagerEndOfTurn", "What is it?"], ["Update", "What is it?"],
      ["TurnResumed", "What is it?"], ["Update", "What is it for"], ["EagerEndOfTurn", "What is it for?"], ["EndOfTurn", "What is it for?"],
    ].flatMap(([event, transcript]) => {
      const words = wordsIn(ear, { type: "TurnInfo", event, transcript });
      return words ? [`${words.text} (${words.stage})`] : [];
    });
    expect(said).toEqual(["What (hearing)", "What is it (hearing)", "What is it? (maybe)", "What is it? (maybe)", "What is it? (hearing)", "What is it for (hearing)", "What is it for? (maybe)", "What is it for? (done)"]);
    expect(wordsIn(ear, { type: "Connected" })).toBe(null);
  });
});

describe("the sound", () => {
  it("goes to Deepgram with a pass for the course, whole and in order, and the last of it before the end", async () => {
    await start();
    expect([passes, lines[0].url, lines[0].protocols]).toEqual([[{ courseId: "c1" }], "wss://api.deepgram.com/v2/listen?model=flux-general-multi", ["bearer", "pass1"]]);
    await talk(5);
    voice.stop();
    await talk(3);
    expect(lines[0].got).toEqual([1, 2, 3, 4, 5, 6, 7]); // people let go of the key on their last word
    // The end of the sentence is asked for, also when no word of it has come yet.
    expect([lines[0].asked, mic.open, end]).toEqual([["ForceEndTurn", "CloseStream"], false, "stopped"]);
  });

  it("the last words come before the end", async () => {
    await start();
    await talk(5);
    lines[0].says("StartOfTurn", "Why");
    voice.stop();
    lines[0].says("EndOfTurn", "Why not?");
    await talk(3);
    expect([hears, end]).toEqual([["Why (hearing)", "Why not? (done)"], "stopped"]);
  });

  it("goes on by itself when the connection breaks, and nothing said meanwhile is lost", async () => {
    await start();
    await talk(3);
    lines[0].says("StartOfTurn", "What is");
    up = false;
    lines[0].close();
    await talk(30);
    expect(hears).toEqual(["What is (hearing)", "What is (done)"]);
    expect(late).toEqual([true]); // and it says so
    up = true;
    await talk(20);
    expect(got()).toEqual(upTo(1, 53));
    expect([end, late, lines[1].protocols]).toEqual([null, [true, false], ["bearer", "pass2"]]);
  });

  it("goes on when only Deepgram closed it", async () => {
    await start();
    await talk(3);
    lines[0].close();
    await talk(20);
    expect(got()).toEqual(upTo(1, 23));
    expect(late).toEqual([]); // making it again is too quick to mention
  });

  it("connects again before our server ends the connection, but only between two sentences", async () => {
    expect(LONGEST_MS).toBeLessThan(listening.longestMs - 10_000); // the two clocks don't start at the same moment
    await start();
    await talk(2300);
    lines[0].says("EndOfTurn", "One.");
    lines[0].says("StartOfTurn", "And");
    await talk(200); // past four minutes, in the middle of a sentence
    expect([lines[0].asked, lines.length]).toEqual([[], 1]);
    lines[0].says("EndOfTurn", "And why?");
    await talk(20);
    expect([lines[0].asked, lines.length, end]).toEqual([["ForceEndTurn", "CloseStream"], 2, null]);
    expect(got()).toEqual(upTo(1, 2520));
  });

  it("says so when the connection doesn't come back, or never came", async () => {
    await start();
    await talk(3);
    up = false;
    lines[0].close();
    await talk(90);
    expect(end).toBe(null);
    await talk(20);
    expect([end, mic.open]).toEqual(["failed", false]);

    end = null;
    await start();
    expect([end, mic.open]).toEqual(["failed", false]);
  });

  it("says so when our server gives no pass", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "Listening isn't available right now." }, { status: 503 }));
    await start();
    expect([end, mic.open, lines.length]).toEqual(["failed", false, 0]);
  });

  it("stops at once when they've used up what there is for them, and passes on why, also in the middle of talking", async () => {
    const words = "You've asked as much today as one person can. The lesson still goes on, and you can ask again in 5 hours.";
    const usedUp = async () => Response.json({ error: words, opensAt: Date.now() + 5 * 3600_000 }, { status: 429 });
    await start();
    await talk(3);
    lines[0].says("StartOfTurn", "What is");
    vi.stubGlobal("fetch", usedUp);
    lines[0].close(); // our server ends it when the minutes are used up
    await talk(12);
    expect([hears.at(-1), end, why, mic.open]).toEqual(["What is (done)", "usedUp", words, false]);

    [end, why] = [null, undefined];
    await start();
    expect([end, why, mic.open, lines.length]).toEqual(["usedUp", words, false, 1]);
  });

  it("goes on trying when it only connected too often in a minute", async () => {
    await start();
    await talk(3);
    const passes = globalThis.fetch;
    vi.stubGlobal("fetch", async () => Response.json({ error: "Too many connections for listening in one minute." }, { status: 429 }));
    lines[0].close();
    await talk(30);
    expect(end).toBe(null);
    vi.stubGlobal("fetch", passes);
    await talk(20);
    expect([end, got()]).toEqual([null, upTo(1, 53)]);
  });
});

describe("the microphone", () => {
  it("refused, taken away, or silent as if it were off", async () => {
    await start(async () => { throw new DOMException("no", "NotAllowedError"); });
    expect(end).toBe("noMicrophone");

    end = null;
    await start();
    await talk(2);
    lines.at(-1)!.says("StartOfTurn", "Why is");
    mic.gone();
    expect([end, hears.at(-1)]).toEqual(["noMicrophone", "Why is (done)"]);

    end = null;
    await start();
    await talk(2);
    await ms(4000);
    expect(end).toBe("noMicrophone");
  });

  it("waits for an answer to the browser's question as long as it takes", async () => {
    let allow = () => {};
    await start(() => new Promise((yes) => { allow = () => yes(() => { mic = { ...mic, open: false }; }); }));
    await ms(10_000);
    lines[0].close(); // Deepgram has heard nothing for a while
    await ms(60_000);
    expect([end, lines.length]).toEqual([null, 1]);
    allow();
    await ms(1000);
    expect([end, lines.length]).toEqual([null, 2]);
  });

  it("closes after five minutes without a word", async () => {
    await start();
    await talk(2900);
    lines[0].says("EndOfTurn", "Next.");
    await talk(2900);
    expect(end).toBe(null);
    await talk(150);
    expect([end, mic.open]).toEqual(["quiet", false]);
  });
});
