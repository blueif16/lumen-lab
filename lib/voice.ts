// The only place that knows our Deepgram key for listening. Server-side only.
//
// The browser talks to Deepgram itself (lib/client/voice.ts). The key must not reach it, so for each connection it gets a
// pass from here: it lasts 30 seconds, is only needed to connect (the connection then stays open as long as it's used), and
// can't do anything with our account. Deepgram makes passes only with a key that has the Member role or higher.
// Flux is made for conversation: it says when a sentence has begun, when it's probably over, and when it's surely over.
import type { VoicePass } from "./types";

const GRANT = "https://api.deepgram.com/v1/auth/grant";
const URL_BASE = "wss://api.deepgram.com/v2/listen";
export const SAMPLE_RATE = 16_000;
/** English, Spanish, French, German, Hindi, Russian, Portuguese, Japanese, Italian and Dutch, and it hears which. */
const MODEL = "flux-general-multi";
/** How sure it has to be that a sentence is over: probably, and surely. */
const SURE = { maybe: 0.5, done: 0.7 };
/** After this much silence it's over in any case. Else a "next" that comes later would count as the rest of the sentence. */
const SILENCE_MS = 1500;
const MAX_TERMS = 60;
/** Deepgram's own default, and its advice: as short as it can be. The browser connects right away. */
const PASS_SECONDS = 30;

/** Where the browser connects, and what it asks for there. `terms`: words of the course that are hard to hear right. */
export function listenUrl(terms: string[]): string {
  const query = new URLSearchParams({
    model: MODEL, encoding: "linear16", sample_rate: String(SAMPLE_RATE), eager_eot_threshold: String(SURE.maybe), eot_threshold: String(SURE.done), eot_timeout_ms: String(SILENCE_MS),
  });
  for (const term of terms.slice(0, MAX_TERMS)) query.append("keyterm", term);
  return `${URL_BASE}?${query}`;
}

/** A pass for one connection. Throws when Deepgram won't give one. */
export async function voicePass(terms: string[]): Promise<VoicePass> {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error("DEEPGRAM_API_KEY is not set (see .env.example)");
  const res = await fetch(GRANT, {
    method: "POST",
    headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ttl_seconds: PASS_SECONDS }),
    signal: AbortSignal.timeout(5000),
  });
  if (res.status === 403) throw new Error("Deepgram makes no passes with DEEPGRAM_API_KEY (403): that needs a key with the Member role or higher (console.deepgram.com, API Keys).");
  if (!res.ok) throw new Error(`Deepgram answered ${res.status} when asked for a pass`);
  const { access_token: token, expires_in: expiresIn } = await res.json() as { access_token: string; expires_in?: number };
  return { url: listenUrl(terms), token, expiresIn: expiresIn ?? PASS_SECONDS };
}

// Passes in the last minute for each person, across route bundles and hot reloads. A press of V takes one, and so does
// connecting again.
const passes = ((globalThis as unknown as { __learneasePasses?: Map<string, number[]> }).__learneasePasses ??= new Map<string, number[]>());
const PASSES_PER_MINUTE = 20;

/** Counts a pass, or says this person has had too many in the last minute. */
export function takePass(who: string, now = Date.now()): boolean {
  const recent = (passes.get(who) ?? []).filter((t) => now - t < 60_000);
  const free = recent.length < PASSES_PER_MINUTE;
  if (free) recent.push(now);
  passes.set(who, recent);
  return free;
}
