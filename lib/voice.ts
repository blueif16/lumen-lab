// The only place that talks to Deepgram, which turns speech into words. Server-side only.
//
// The browser sends its sound here in small pieces and gets the words back as events. It never talks to Deepgram itself,
// because our key may not hand out short-lived passes, and the key must not reach the browser.
// Flux is made for conversation: it says when a sentence has begun, when it's probably over, and when it's surely over.
import type { VoiceEvent } from "./types";

const URL_BASE = "wss://api.deepgram.com/v2/listen";
export const SAMPLE_RATE = 16_000;
/** English, Spanish, French, German, Hindi, Russian, Portuguese, Japanese, Italian and Dutch, and it hears which. */
const MODEL = "flux-general-multi";
/** How sure it has to be that a sentence is over: probably, and surely. */
const SURE = { maybe: 0.5, done: 0.7 };
/** After this much silence it's over in any case. Else a "next" that comes later would count as the rest of the sentence. */
const SILENCE_MS = 1500;
const MAX_TERMS = 60;
/** After this, and between two sentences, the browser has to connect again. */
const LONGEST_MS = 10 * 60_000;
/** The browser sends all the time while it listens, silence too. Nothing for this long means it's gone. */
const GONE_MS = 10_000;

interface Ear { socket: WebSocket; heard: number; /** Someone is in the middle of a sentence. */ speaking: boolean; /** Of that one: it's probably over. */ over: boolean }
// Route bundles and hot reloads can load this module more than once.
const ears: Map<string, Ear> = ((globalThis as unknown as { __learneaseEars?: Map<string, Ear> }).__learneaseEars ??= new Map());

/** Listens until the browser stops or goes away. `terms`: words of the course that are hard to hear right. */
export function listen({ terms, signal, send }: { terms: string[]; signal: AbortSignal; send: (e: VoiceEvent) => void }): Promise<void> {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error("DEEPGRAM_API_KEY is not set (see .env.example)");
  const query = new URLSearchParams({
    model: MODEL, encoding: "linear16", sample_rate: String(SAMPLE_RATE), eager_eot_threshold: String(SURE.maybe), eot_threshold: String(SURE.done), eot_timeout_ms: String(SILENCE_MS),
  });
  for (const term of terms.slice(0, MAX_TERMS)) query.append("keyterm", term);

  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const socket = new WebSocket(`${URL_BASE}?${query}`, ["token", key]);
    const ear: Ear = { socket, heard: Date.now(), speaking: false, over: false };
    ears.set(id, ear);
    const tell = (e: VoiceEvent) => { try { send(e); } catch { socket.close(); } };
    const started = Date.now();
    const watch = setInterval(() => {
      if (Date.now() - ear.heard > GONE_MS || (Date.now() - started > LONGEST_MS && !ear.speaking)) hush(id);
    }, 1000);
    const leave = () => socket.close();
    signal.addEventListener("abort", leave);

    socket.onopen = () => tell({ type: "open", id });
    socket.onmessage = ({ data }) => {
      const m = JSON.parse(String(data)) as { type: string; event?: string; transcript?: string; code?: string; description?: string };
      if (m.type === "TurnInfo") {
        const done = m.event === "EndOfTurn";
        ear.speaking = !done && (ear.speaking || m.event === "StartOfTurn");
        // More updates come after "probably over". Only "TurnResumed" takes that back.
        ear.over = ear.speaking && (m.event === "EagerEndOfTurn" || (ear.over && m.event === "Update"));
        // Before a sentence has begun, its guesses come and go.
        if (m.transcript && (ear.speaking || done)) tell({ type: "words", text: m.transcript, stage: done ? "done" : ear.over ? "maybe" : "hearing" });
      } else if (m.type === "Error") {
        console.error("deepgram:", m.code, m.description);
        tell({ type: "failed" });
      }
    };
    let opened = false;
    socket.addEventListener("open", () => { opened = true; });
    socket.onclose = () => {
      if (!opened) tell({ type: "failed" });
      clearInterval(watch);
      signal.removeEventListener("abort", leave);
      ears.delete(id);
      resolve();
    };
  });
}

/** Sound from the browser: 16-bit samples, one channel. False when nobody is listening under this id. */
export function hear(id: string, sound: ArrayBuffer): boolean {
  const ear = ears.get(id);
  if (!ear || ear.socket.readyState !== WebSocket.OPEN) return false;
  ear.heard = Date.now();
  ear.socket.send(sound);
  return true;
}

/** Ends the sentence now, lets the last words come, and closes. */
export function hush(id: string) {
  const ear = ears.get(id);
  if (ear?.socket.readyState !== WebSocket.OPEN) return;
  // Also when we know of no sentence: it may be in the sound that Deepgram hasn't got to yet. Without one, this does nothing.
  ear.socket.send(JSON.stringify({ type: "ForceEndTurn" }));
  ear.socket.send(JSON.stringify({ type: "CloseStream" }));
}
