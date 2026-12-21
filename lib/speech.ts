// His voice: each sentence he says is spoken by Deepgram (text to speech), and then heard back by Deepgram (speech to text),
// because the voice comes without times and the caption needs the moment each word is said. Server-side only. The page asks
// for a step by its id (app/api/sessions/[id]/speech), so our key never speaks words that aren't his.
//
// Every sentence is kept on disk under its voice and its words, so saying it again costs nothing.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { DATA_DIR } from "./db";
import { alignWords, partsOf, speakable, tokensOf, type Heard } from "./lesson/timing";
import type { Spoken, SpokenClip } from "./types";

/**
 * One voice for each language, a calm and clear man's voice where there is one, because he's "he" everywhere else. Aura-2 has
 * seven languages and is about twice as fast as Flux, which has the others (developers.deepgram.com/docs/tts-models,
 * /docs/flux-tts/voices). A language that isn't here has no voice: the page then shows his words at reading pace.
 */
export const VOICES: Record<string, string> = {
  en: "aura-2-arcas-en", es: "aura-2-nestor-es", de: "aura-2-fabian-de", fr: "aura-2-hector-fr", it: "aura-2-cesare-it",
  nl: "aura-2-sander-nl", ja: "aura-2-fujin-ja",
  zh: "flux-haoran-zh", ko: "flux-sungmin-ko", pt: "flux-leandro-pt", ru: "flux-kirill-ru", hi: "flux-nikhil-hi",
  pl: "flux-konrad-pl", tr: "flux-emre-tr", vi: "flux-minh-vi",
};
/** What hears the recording back. It knows all the languages above. */
const LISTEN_MODEL = "nova-3";
const API = "https://api.deepgram.com";
/** One request to the voice holds at most this much text. Our sentences are far shorter. */
const MAX_CHARS = 2000;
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
  if (slide && slide in VOICES) return slide;
  return best[1] > second[1] ? best[0] : slide ?? "en";
}

/* ---------- one sentence ---------- */

interface Kept {
  voice: string;
  text: string;
  /** Seconds. */
  duration: number;
  /** What was heard in it, with times. */
  heard: Heard[];
  ms: { tts: number; stt: number };
}

const folder = path.join(DATA_DIR, "speech");
const fileOf = (hash: string, ext: "mp3" | "json") => path.join(folder, `${hash}.${ext}`);
// Route bundles and hot reloads can load this module more than once.
const making: Map<string, Promise<{ audio: Buffer; kept: Kept; made: boolean }>> =
  ((globalThis as unknown as { __learneaseSpeech?: Map<string, Promise<{ audio: Buffer; kept: Kept; made: boolean }>> }).__learneaseSpeech ??= new Map());

function key(): string {
  const value = process.env.DEEPGRAM_API_KEY;
  if (!value) throw new Error("DEEPGRAM_API_KEY is not set (see .env.example)");
  return value;
}

async function say(text: string, voice: string): Promise<Buffer> {
  const version = voice.startsWith("flux-") ? "v2" : "v1";
  const res = await fetch(`${API}/${version}/speak?model=${encodeURIComponent(voice)}`, {
    method: "POST", headers: { Authorization: `Token ${key()}`, "Content-Type": "application/json" }, body: JSON.stringify({ text: text.slice(0, MAX_CHARS) }),
  });
  if (!res.ok) throw new Error(`Deepgram speak answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return Buffer.from(await res.arrayBuffer());
}

async function hear(audio: Buffer, lang: string): Promise<{ heard: Heard[]; duration: number | null }> {
  const query = new URLSearchParams({ model: LISTEN_MODEL, language: lang, punctuate: "false", smart_format: "false" });
  const res = await fetch(`${API}/v1/listen?${query}`, {
    method: "POST", headers: { Authorization: `Token ${key()}`, "Content-Type": "audio/mpeg" }, body: new Uint8Array(audio),
  });
  if (!res.ok) throw new Error(`Deepgram listen answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { metadata?: { duration?: number }; results?: { channels?: { alternatives?: { words?: Heard[] }[] }[] } };
  const words = body.results?.channels?.[0]?.alternatives?.[0]?.words ?? [];
  return { heard: words.map(({ word, start, end }) => ({ word, start, end })), duration: body.metadata?.duration ?? null };
}

/** The recording of one sentence and what was heard in it, from disk or made now. */
function sentence(text: string, voice: string, lang: string): Promise<{ audio: Buffer; kept: Kept; made: boolean }> {
  const hash = createHash("sha256").update(`${voice}\n${text}`).digest("hex").slice(0, 32);
  const running = making.get(hash);
  if (running) return running;
  const work = (async () => {
    const [audio, json] = await Promise.all([fs.readFile(fileOf(hash, "mp3")).catch(() => null), fs.readFile(fileOf(hash, "json"), "utf8").catch(() => null)]);
    if (audio && json) return { audio, kept: JSON.parse(json) as Kept, made: false };
    // performance.now(): the wall clock can step back while we wait (it did, under WSL), and a time can't be negative.
    const t0 = performance.now();
    const spoken = await say(text, voice);
    const t1 = performance.now();
    // Without what was heard, the words still get times, spread over the recording.
    const back = await hear(spoken, lang).catch((e: unknown) => {
      console.error("speech: listening back failed:", e instanceof Error ? e.message : e);
      return { heard: [], duration: null };
    });
    const kept: Kept = { voice, text, duration: back.duration ?? spoken.length / MP3_BYTES_A_SECOND, heard: back.heard, ms: { tts: Math.round(t1 - t0), stt: Math.round(performance.now() - t1) } };
    await fs.mkdir(folder, { recursive: true });
    await Promise.all([fs.writeFile(fileOf(hash, "mp3"), spoken), fs.writeFile(fileOf(hash, "json"), JSON.stringify(kept))]);
    return { audio: spoken, kept, made: true };
  })().finally(() => making.delete(hash));
  making.set(hash, work);
  return work;
}

/* ---------- a whole line ---------- */

/**
 * A line he says, recorded one sentence at a time and all of them at once, so a long step takes as long as its longest
 * sentence. Each of our words gets the time it's said, counted in its own sentence's recording.
 */
export async function speak(text: string, lang: string): Promise<Spoken> {
  const voice = VOICES[lang] ?? null;
  if (!voice) return { lang, voice: null, clips: [], made: [] };
  const tokens = tokensOf(text);
  const parts = partsOf(text);
  const made: Spoken["made"] = [];
  const clips = await Promise.all(parts.map(async (part): Promise<SpokenClip> => {
    const said = speakable(part.text);
    const { audio, kept, made: isNew } = await sentence(said, voice, lang);
    const ours = tokens.slice(part.from, part.to).map((t) => text.slice(t.from, t.to));
    const { times, matched } = alignWords(ours, kept.heard, kept.duration);
    if (isNew) {
      made.push({ ...kept.ms, matched, words: ours.length });
      const last = times.at(-1)?.end ?? 0;
      console.log(`speech: ${voice} tts ${kept.ms.tts} ms, stt ${kept.ms.stt} ms, ${matched}/${ours.length} words matched, last word ends ${last.toFixed(2)} s of ${kept.duration.toFixed(2)} s: "${said.slice(0, 60)}"`);
    }
    const round = (x: number) => Math.round(x * 1000) / 1000;
    return { audio: audio.toString("base64"), from: part.from, words: times.map((w) => ({ start: round(w.start), end: round(w.end) })), duration: round(kept.duration) };
  }));
  return { lang, voice, clips, made };
}
