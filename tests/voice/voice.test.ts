// The way from the microphone to the server when something on it breaks. The microphone and the server are pretend ones.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startVoice, type Voice } from "../../lib/client/voice";
import type { VoiceEvent } from "../../lib/types";

interface Line { send: (e: VoiceEvent) => void; close: () => void; got: number[]; hushed: boolean; ok: boolean }
let lines: Line[];
let up: boolean;
let hears: string[];
let end: string | null;
let late: boolean[];
let mic: { piece: (n: number) => void; gone: () => void; open: boolean };
let voice: Voice;

beforeEach(() => {
  vi.useFakeTimers();
  [lines, up, hears, end, late] = [[], true, [], null, []];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (!up) throw new TypeError("refused");
    const id = /voice\/(\d+)/.exec(url)?.[1];
    if (id) {
      const line = lines[Number(id)];
      if (init.method === "DELETE") { line.hushed = true; line.close(); return new Response(null, { status: 204 }); }
      if (!line.ok) return new Response("{}", { status: 410 });
      line.got.push(...new Int16Array(init.body as ArrayBuffer));
      return new Response(null, { status: 204 });
    }
    const line: Line = { send: () => {}, close: () => {}, got: [], hushed: false, ok: true };
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        line.send = (e) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`));
        line.close = () => { line.ok = false; try { c.close(); } catch { /* closed already */ } };
        init.signal!.addEventListener("abort", () => { line.ok = false; try { c.error(new DOMException("aborted", "AbortError")); } catch { /* closed already */ } });
      },
    });
    lines.push(line);
    line.send({ type: "open", id: String(lines.length - 1) });
    return new Response(body);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ms = (n: number) => vi.advanceTimersByTimeAsync(n);
async function start(microphone?: () => Promise<() => void>) {
  voice = startVoice({
    courseId: null, onLevel: () => {}, onLate: (is) => late.push(is), onEnd: (why) => { end = why; },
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

describe("the sound", () => {
  it("arrives whole and in order, and the last of it before the end", async () => {
    await start();
    await talk(5);
    voice.stop();
    await talk(3);
    expect(lines[0].got).toEqual([1, 2, 3, 4, 5, 6, 7]); // people let go of the key on their last word
    expect([lines[0].hushed, mic.open, end]).toEqual([true, false, "stopped"]);
  });

  it("goes on by itself when the server restarts, and nothing said meanwhile is lost", async () => {
    await start();
    await talk(3);
    lines[0].send({ type: "words", text: "What is", stage: "hearing" });
    await ms(0);
    up = false;
    lines[0].close();
    await talk(30);
    expect(hears).toEqual(["What is (hearing)", "What is (done)"]);
    expect(late).toEqual([true]); // and it says so
    up = true;
    await talk(20);
    expect(lines[0].got.concat(lines[1].got)).toEqual(upTo(1, 53));
    expect([end, late]).toEqual([null, [true, false]]);
  });

  it("goes on when only the server's ear is gone, as after ten minutes", async () => {
    await start();
    await talk(3);
    lines[0].ok = false;
    await talk(20);
    expect(lines[0].got.concat(lines[1].got)).toEqual(upTo(1, 23));
    expect(late).toEqual([]); // making it again is too quick to mention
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
});

describe("the microphone", () => {
  it("refused, taken away, or silent as if it were off", async () => {
    await start(async () => { throw new DOMException("no", "NotAllowedError"); });
    expect(end).toBe("noMicrophone");

    end = null;
    await start();
    await talk(2);
    lines.at(-1)!.send({ type: "words", text: "Why is", stage: "hearing" });
    await ms(0);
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
    lines[0].close(); // the server has heard nothing for a while
    await ms(60_000);
    expect([end, lines.length]).toEqual([null, 1]);
    allow();
    await ms(1000);
    expect([end, lines.length]).toEqual([null, 2]);
  });

  it("closes after five minutes without a word", async () => {
    await start();
    await talk(2900);
    lines[0].send({ type: "words", text: "Next.", stage: "done" });
    await talk(2900);
    expect(end).toBe(null);
    await talk(150);
    expect([end, mic.open]).toEqual(["quiet", false]);
  });
});
