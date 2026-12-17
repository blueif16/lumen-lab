// Our side of Deepgram, against a pretend one.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { VoiceEvent } from "../../lib/types";
import { hear, hush, listen } from "../../lib/voice";

class Deepgram extends EventTarget {
  static OPEN = 1;
  static last: Deepgram;
  readyState = 0;
  sent: unknown[] = [];
  onopen = () => {}; onclose = () => {}; onmessage: (m: { data: string }) => void = () => {};
  constructor(readonly url: string) { super(); Deepgram.last = this; }
  open() { this.readyState = 1; this.onopen(); this.dispatchEvent(new Event("open")); }
  send(data: unknown) { this.sent.push(typeof data === "string" ? JSON.parse(data).type : data); }
  says(event: string, transcript = "") { this.onmessage({ data: JSON.stringify({ type: "TurnInfo", event, transcript }) }); }
  close() { this.readyState = 3; this.onclose(); }
}

let told: VoiceEvent[];
let leave: AbortController;
const start = () => {
  void listen({ terms: ["VLA"], signal: leave.signal, send: (e) => told.push(e) });
  Deepgram.last.open();
  return (told[0] as Extract<VoiceEvent, { type: "open" }>).id;
};
const words = () => told.flatMap((e) => (e.type === "words" ? [`${e.text} (${e.stage})`] : []));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Deepgram);
  vi.stubEnv("DEEPGRAM_API_KEY", "x");
  [told, leave] = [[], new AbortController()];
});
afterEach(() => {
  Deepgram.last.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("a sentence stays probably over until it's taken back or surely over", () => {
  start();
  const { last: d } = Deepgram;
  d.says("Update", "What"); // a guess, before anyone has begun
  d.says("StartOfTurn", "What"); d.says("Update", "What is it"); d.says("EagerEndOfTurn", "What is it?"); d.says("Update", "What is it?");
  d.says("TurnResumed", "What is it?"); d.says("Update", "What is it for"); d.says("EagerEndOfTurn", "What is it for?"); d.says("EndOfTurn", "What is it for?");
  expect(words()).toEqual(["What (hearing)", "What is it (hearing)", "What is it? (maybe)", "What is it? (maybe)", "What is it? (hearing)", "What is it for (hearing)", "What is it for? (maybe)", "What is it for? (done)"]);
});

it("the end of the sentence is asked for, also when no word of it has come yet", () => {
  hush(start());
  expect(Deepgram.last.sent).toEqual(["ForceEndTurn", "CloseStream"]);
});

it("ten minutes end between two sentences, and silence from the browser ends at once", async () => {
  const id = start();
  const { last: d } = Deepgram;
  const sound = async (seconds: number) => { for (let i = 0; i < seconds; i++) { hear(id, new ArrayBuffer(2)); await vi.advanceTimersByTimeAsync(1000); } };
  const isOver = () => d.sent.includes("CloseStream");
  await sound(595);
  d.says("StartOfTurn", "And");
  await sound(20);
  expect(isOver()).toBe(false);
  d.says("EndOfTurn", "And why?");
  await sound(2);
  expect(isOver()).toBe(true);
  d.close();

  told = [];
  start();
  await vi.advanceTimersByTimeAsync(12_000);
  expect(Deepgram.last.sent).toContain("CloseStream");
});
