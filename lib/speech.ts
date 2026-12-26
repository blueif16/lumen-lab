// His voice: each sentence he says is spoken by Deepgram (text to speech), and then heard back by Deepgram (speech to text),
// because the voice comes without times and the caption needs the moment each word is said. Server-side only. The page asks
// for a step by its id (app/api/sessions/[id]/speech), so our key never speaks words that aren't his.
//
// The page gets the sound while it is still being made: Deepgram's first piece comes after about 0.2 s and the whole of an
// average sentence after 1.7 s, and it is made two to three times as fast as it is said (measured Dec 21). Until the
// recording has been heard back, the words go by about when they're said (guessTimes).
//
// Every sentence is kept in our storage (lib/storage) under its voice and its words, so saying it again costs nothing.
import { createHash } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { alignWords, guessTimes, partsOf, speakable, tokensOf, type Heard, type Timed } from "./lesson/timing";
import { failed, worked, type ServiceName } from "./service";
import { getText, storage } from "./storage";
import { mark, note } from "./timing";
import type { SpeechStreamEvent } from "./types";
import { DEFAULT_VOICE, SPOKEN, voiceFor, type VoiceId } from "./voices";

// Which voice: the student's choice (Settings → Play), one of ours in every language (lib/voices.ts). A language that isn't
// there has no voice: the page then shows his words at reading pace.
export { DEFAULT_VOICE, VOICE_IDS, VOICES, voiceFor, voiceIdOf, type VoiceId } from "./voices";

/** What hears the recording back. It knows all the languages that have a voice. */
const LISTEN_MODEL = "nova-3";
const API = "https://api.deepgram.com";
/** One request to the voice holds at most this much text. Our sentences are far shorter. */
const MAX_CHARS = 2000;
/** A sentence begins to come after 0.2 s and is heard back within a second or two, so an answer that hasn't begun by now isn't coming. */
const BEGIN_MS = 20_000;
/** Deepgram's mp3 comes at 48 kbit/s: what a recording lasts, when nobody could say. */
const MP3_BYTES_A_SECOND = 6000;

/* ---------- which language a line is in ---------- */

/** Short words that are in nearly every sentence of one language and rarely in the others. */
const COMMON: Record<string, string[]> = {
  en: ["the", "and", "is", "of", "to", "it", "that", "this", "you", "what", "with", "are", "for", "here"],
  es: ["el", "la", "los", "las", "es", "que", "y", "de", "en", "un", "una", "por", "con", "para", "esto", "aquí"],
  de: ["der", "die", "das", "und", "ist", "nicht", "ein", "eine", "mit", "auf", "den", "dem", "hier", "sich"],
  fr: ["le", "la", "les", "est", "et", "des", "une", "un", "du", "que", "pour", "avec", "dans", "ici", "ce"],
  it: ["il", "lo", "gli", "è", "e", "che", "di", "una", "un", "per", "con", "questo", "qui", "della"],
  nl: ["de", "het", "een", "en", "is", "van", "dat", "niet", "met", "op", "hier", "dit", "voor"],
  pt: ["o", "os", "as", "é", "e", "que", "de", "um", "uma", "não", "com", "para", "isso", "aqui"],
  pl: ["jest", "nie", "się", "to", "na", "że", "w", "z", "i", "tak", "ten", "do"],
  tr: ["bir", "ve", "bu", "da", "de", "ile", "için", "çok", "ne", "olan"],
};

/**
 * The language a line is in. The script says it for most: Japanese has kana, Korean hangul, Chinese only Han characters. In
 * the Latin alphabet it's the language whose common little words it has most of, and the slide's own when that isn't clear.
 */
export function languageOf(text: string, slideLang: string | null): string {
  const slide = slideLang?.toLowerCase().split("-")[0] ?? null;
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "ja";
  if (/\p{Script=Hangul}/u.test(text)) return "ko";
  if (/\p{Script=Han}/u.test(text)) return "zh";
  if (/\p{Script=Cyrillic}/u.test(text)) return slide === "uk" || slide === "bg" ? slide : "ru";
  if (/\p{Script=Devanagari}/u.test(text)) return "hi";
  if (/[ơưđăạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/iu.test(text)) return "vi";
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const counts = Object.entries(COMMON).map(([lang, list]) => [lang, words.filter((w) => list.includes(w)).length] as const).sort((a, b) => b[1] - a[1]);
  const [best, second] = counts;
  if (best[1] >= 2 && best[1] > second[1]) return best[0];
  if (slide && (SPOKEN as readonly string[]).includes(slide)) return slide;
  return best[1] > second[1] ? best[0] : slide ?? "en";
}

/* ---------- one sentence ---------- */

interface Kept {
  /** How many bytes the sound has that these times were heard in. Two servers may record a line at the same moment, and then the one's sound could lie beside the other's times. Missing: from before Dec 25. */
  bytes?: number;
  voice: string;
  text: string;
  /** Seconds. */
  duration: number;
  /** What was heard in it, with times. */
  heard: Heard[];
  ms: { tts: number; stt: number };
}

const hashOf = (text: string, voice: string) => createHash("sha256").update(`${voice}\n${text}`).digest("hex").slice(0, 32);
const fileOf = (hash: string, ext: "mp3" | "json") => `speech/${hash}.${ext}`;

/** One sentence's recording. Anyone can listen from its start while it is still being made. */
class Recording {
  private pieces: Uint8Array[] = [];
  private over: "whole" | { error: unknown } | null = null;
  private more = Promise.withResolvers<void>();
  private heard = Promise.withResolvers<{ kept: Kept; isNew: boolean }>();
  /** What was heard in it, once it has been heard back. Rejects when it couldn't be made. */
  readonly times = this.heard.promise;

  constructor() {
    this.times.catch(() => {}); // whoever waits for it is told; nobody waiting is no crash
  }
  private ring() {
    this.more.resolve();
    this.more = Promise.withResolvers();
  }
  private isCounted = false;
  /** True once: for whoever is counted for making it, when several ask for the same sentence at once. */
  count(): boolean { return !this.isCounted && (this.isCounted = true); }
  add(piece: Uint8Array) { this.pieces.push(piece); this.ring(); }
  whole(): Buffer { this.over = "whole"; this.ring(); return Buffer.concat(this.pieces); }
  hear(kept: Kept, isNew: boolean) { this.heard.resolve({ kept, isNew }); }
  fail(error: unknown) {
    this.over ??= { error };
    this.heard.reject(error);
    this.ring();
  }
  async *listen(): AsyncGenerator<Uint8Array> {
    for (let i = 0; ;) {
      while (i < this.pieces.length) yield this.pieces[i++];
      if (this.over === "whole") return;
      if (this.over) throw this.over.error;
      await this.more.promise;
    }
  }
}

// Route bundles and hot reloads can load this module more than once.
const making: Map<string, Recording> = ((globalThis as unknown as { __lumenRecordings?: Map<string, Recording> }).__lumenRecordings ??= new Map());

/** One request to Deepgram. How it went is kept (lib/service.ts), so an outage is known at once. */
async function ask(service: ServiceName, what: string, route: string, init: { headers: Record<string, string>; body: BodyInit }): Promise<Response> {
  const key = process.env.DEEPGRAM_API_KEY;
  // Without a key the answer is no until somebody sets one, as if Deepgram had said it.
  if (!key) throw (await failed(service, { status: 401, text: "DEEPGRAM_API_KEY is not set (see .env.example)" }))!;
  const over = new AbortController();
  const timer = setTimeout(() => over.abort(new Error(`no answer in ${BEGIN_MS / 1000} s`)), BEGIN_MS);
  const res = await fetch(`${API}${route}`, { method: "POST", ...init, headers: { Authorization: `Token ${key}`, ...init.headers }, signal: over.signal })
    .finally(() => clearTimeout(timer))
    .catch(async (e: unknown) => { throw (await failed(service, { text: e instanceof Error ? e.message : "" }, { cause: e })) ?? e; });
  if (res.ok && res.body) return res;
  const text = (await res.text()).slice(0, 200);
  const wait = res.headers.get("retry-after");
  throw (await failed(service, { status: res.status, text, retryAfterMs: wait === null ? null : Number(wait) * 1000 })) ?? new Error(`Deepgram ${what} answered ${res.status}: ${text}`);
}

/** The voice's mp3, piece by piece as it is made. */
async function* say(text: string, voice: string): AsyncGenerator<Uint8Array> {
  const version = voice.startsWith("flux-") ? "v2" : "v1";
  const began = Date.now(), t0 = performance.now();
  const res = await ask("speechOut", "speak", `/${version}/speak?model=${encodeURIComponent(voice)}`, { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text.slice(0, MAX_CHARS) }) });
  let any = false;
  // Node's streams can be read like this; the browser's types don't say so.
  for await (const piece of res.body as unknown as AsyncIterable<Uint8Array>) {
    if (!piece.length) continue;
    if (!any) worked("speechOut", began, performance.now() - t0);
    any = true;
    yield piece;
  }
  if (!any) throw new Error("Deepgram speak sent no sound");
}

async function hear(audio: Buffer, lang: string): Promise<{ heard: Heard[]; duration: number | null }> {
  const query = new URLSearchParams({ model: LISTEN_MODEL, language: lang, punctuate: "false", smart_format: "false" });
  const began = Date.now(), t0 = performance.now();
  const res = await ask("speechIn", "listen", `/v1/listen?${query}`, { headers: { "Content-Type": "audio/mpeg" }, body: new Uint8Array(audio) });
  worked("speechIn", began, performance.now() - t0);
  const body = (await res.json()) as { metadata?: { duration?: number }; results?: { channels?: { alternatives?: { words?: Heard[] }[] }[] } };
  const words = body.results?.channels?.[0]?.alternatives?.[0]?.words ?? [];
  return { heard: words.map(({ word, start, end }) => ({ word, start, end })), duration: body.metadata?.duration ?? null };
}

/** The recording of one sentence, kept from before or being made now. It is finished and kept also when nobody listens any more. */
function sentence(text: string, voice: string, lang: string): Recording {
  const hash = hashOf(text, voice);
  const running = making.get(hash);
  if (running) return running;
  const recording = new Recording();
  making.set(hash, recording);
  const work = (async () => {
    const [audio, json] = await Promise.all([storage().get(fileOf(hash, "mp3")).catch(() => null), getText(fileOf(hash, "json")).catch(() => null)]);
    const known = audio && json ? (JSON.parse(json) as Kept) : null;
    if (audio && known && (known.bytes ?? audio.length) === audio.length) {
      recording.hear(known, false);
      recording.add(audio);
      recording.whole();
      return;
    }
    // performance.now(): the wall clock can step back while we wait (it did, under WSL), and a time can't be negative.
    const t0 = performance.now();
    for await (const piece of say(text, voice)) recording.add(piece);
    const spoken = recording.whole();
    const t1 = performance.now();
    // Without what was heard, the words still get times, spread over the recording.
    const back = await hear(spoken, lang).catch((e: unknown) => {
      console.error("speech: listening back failed:", e instanceof Error ? e.message : e);
      return { heard: [], duration: null };
    });
    const kept: Kept = { voice, text, bytes: spoken.length, duration: back.duration ?? spoken.length / MP3_BYTES_A_SECOND, heard: back.heard, ms: { tts: Math.round(t1 - t0), stt: Math.round(performance.now() - t1) } };
    note("tts", kept.ms.tts);
    note("stt", kept.ms.stt);
    recording.hear(kept, true);
    // A reader takes the sentence only when it finds both. Keeping it is for next time: if that fails, he still speaks now.
    await Promise.all([storage().put(fileOf(hash, "mp3"), spoken, { type: "audio/mpeg" }), storage().put(fileOf(hash, "json"), JSON.stringify(kept), { type: "application/json" })])
      .catch((e: unknown) => console.error("speech: keeping a sentence failed:", e instanceof Error ? e.message : e));
  })().catch((e: unknown) => recording.fail(e)).finally(() => making.delete(hash));
  // On Vercel the answer is over before the sentence is kept, and the server may only stop after that.
  waitUntil(work);
  return recording;
}

/* ---------- a whole line ---------- */

const round = (times: Timed[]) => times.map((w) => ({ start: Math.round(w.start * 1000) / 1000, end: Math.round(w.end * 1000) / 1000 }));

/**
 * A line he says, recorded one sentence at a time and all of them at once, and sent while it is recorded (SpeechStreamEvent).
 * Each of our words gets the time it's said, counted in its own sentence's recording. choice: the student's voice; anything
 * that isn't one of ours is the default, so nothing is ever said in a voice we didn't choose. Resolves when all of it is
 * sent, and never rejects: a sentence that can't be made is said to have failed.
 *
 * Gives back how much of the line had to be recorded for this, 0 to 1: what was kept from before costs nothing (lib/say.ts).
 */
export async function speak(text: string, lang: string, send: (e: SpeechStreamEvent) => void, choice: VoiceId = DEFAULT_VOICE): Promise<number> {
  // They may have left. The recording is still finished and kept.
  const tell = (e: SpeechStreamEvent) => { try { send(e); } catch { /* nobody listens */ } };
  const voice = voiceFor(lang, choice);
  if (!voice) {
    tell({ type: "voice", lang, voice: null, clips: [] });
    tell({ type: "done" });
    return 0;
  }
  const tokens = tokensOf(text);
  const parts = partsOf(text).map((part) => ({ ...part, words: tokens.slice(part.from, part.to).map((t) => text.slice(t.from, t.to)) }));
  tell({ type: "voice", lang, voice, clips: parts.map(({ from, words }) => {
    const { times, duration } = guessTimes(words);
    return { from, words: round(times), duration };
  }) });
  let made = 0;
  await Promise.all(parts.map(async (part, clip) => {
    const said = speakable(part.text);
    const recording = sentence(said, voice, lang);
    const sound = async () => {
      for await (const piece of recording.listen()) {
        mark("sound");
        tell({ type: "sound", clip, audio: Buffer.from(piece).toString("base64") });
      }
      tell({ type: "whole", clip });
    };
    const times = async () => {
      const { kept, isNew } = await recording.times;
      if (isNew && recording.count()) made += part.text.length;
      const { times: at, matched } = alignWords(part.words, kept.heard, kept.duration);
      tell({ type: "times", clip, words: round(at), duration: kept.duration });
      if (isNew) console.log(`speech: ${voice} tts ${kept.ms.tts} ms, stt ${kept.ms.stt} ms, ${matched}/${part.words.length} words matched, last word ends ${(at.at(-1)?.end ?? 0).toFixed(2)} s of ${kept.duration.toFixed(2)} s: "${said.slice(0, 60)}"`);
    };
    await Promise.all([sound(), times()]).catch((e: unknown) => {
      console.error("speech:", e instanceof Error ? e.message : e);
      tell({ type: "failed", clip });
    });
  }));
  tell({ type: "done" });
  return made / Math.max(1, parts.reduce((n, p) => n + p.text.length, 0));
}

/** Whether all of a line is kept in this voice, or being recorded for somebody just now, so that saying it costs nothing. */
export async function isRecorded(text: string, lang: string, choice: VoiceId = DEFAULT_VOICE): Promise<boolean> {
  const voice = voiceFor(lang, choice);
  if (!voice) return true;
  const there = await Promise.all(partsOf(text).map(async (part) => {
    const hash = hashOf(speakable(part.text), voice);
    if (making.has(hash)) return true;
    const files = await Promise.all((["mp3", "json"] as const).map((ext) => storage().stat(fileOf(hash, ext)).catch(() => null)));
    return files.every(Boolean);
  }));
  return there.every(Boolean);
}
