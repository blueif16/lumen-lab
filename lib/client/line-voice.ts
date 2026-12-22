// The voice of one line as the page gets it (lib/speech.ts sends it while it is still being recorded), for both of his voices:
// Play's (lib/client/speech.ts) and the board's (components/guide/board-voice.ts). A sentence can start as soon as a little of
// its sound is here, and the rest is added while it plays. A browser that can't play an mp3 that is still growing (Firefox)
// starts once all of it is here.
import { tokensOf, type Timed } from "../lesson/timing";
import type { SpeechStreamEvent } from "../types";
import { postForEvents, type SseMessage } from "./ask-stream";

/** Stopping takes this long, so it doesn't click. */
export const FADE_MS = 60;
/** The line he's to say now waits this long for its sound. After that he says it in words only, at reading pace. */
export const WAIT_MS = 6000;
export const TICK_MS = 30;
/** Voices asked for at the same time, so slides and questions still have connections of their own. */
export const AT_ONCE = 2;
/** Words without a voice: as long as each word takes to read in Step mode, and a moment after the last one. */
export const READ_S = 0.28;
export const TAIL_S = 1.2;
/** His voice can still come back through the microphone this long after it stopped. */
export const ECHO_MS = 1500;

const MP3 = "audio/mpeg";
/** Deepgram's mp3 comes at 48 kbit/s. */
const BYTES_A_SECOND = 6000;
/** A sentence starts with this much of its sound here. More comes faster than it plays, but not evenly: measured Dec 21, a
 *  player that starts with the very first piece runs dry for up to 0.05 s. */
const HEAD_START_BYTES = 0.3 * BYTES_A_SECOND;

/**
 * Lets go of a sound that's over. A browser keeps every audio element that has a source ready to play, and with a few dozen
 * of those held the ones that are playing begin to stall (measured in Chromium, Dec 20: a sentence stopped at 0.8 s and
 * never went on).
 */
export function release(audio: HTMLAudioElement) {
  audio.onended = null;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}

/** Stops a sound without a click, and lets go of it. */
export function fade(audio: HTMLAudioElement) {
  audio.onended = null;
  const from = audio.volume;
  const t0 = performance.now();
  const timer = setInterval(() => {
    const k = (performance.now() - t0) / FADE_MS;
    if (k < 1) audio.volume = from * (1 - k);
    else {
      clearInterval(timer);
      release(audio);
    }
  }, 10);
}

/* ---------- a recording that is still growing ---------- */

/** iPhones only have the managed one. */
function mediaSource(): typeof MediaSource | null {
  const g = globalThis as { MediaSource?: typeof MediaSource; ManagedMediaSource?: typeof MediaSource };
  const Media = g.MediaSource ?? g.ManagedMediaSource;
  return Media?.isTypeSupported(MP3) ? Media : null;
}

/** Steps per second of a recording's loudness. */
const LOUD_RATE = 100;
let reader: OfflineAudioContext | null = null;
/**
 * The loudness of a recording, 0 to 1, read from its own bytes, so his mouth and the rings around him follow the real voice
 * without routing the sound through Web Audio. Decibels map to 0–1 as (dB + 48) / 34, as in Freefall's buddy.
 */
async function loudnessOf(bytes: ArrayBuffer): Promise<Float32Array> {
  reader ??= new OfflineAudioContext(1, 1, 44100);
  const sound = await reader.decodeAudioData(bytes);
  const samples = sound.getChannelData(0);
  const step = Math.max(1, Math.round(sound.sampleRate / LOUD_RATE));
  const loud = new Float32Array(Math.ceil(samples.length / step));
  for (let i = 0; i < loud.length; i++) {
    let sum = 0;
    const end = Math.min(samples.length, (i + 1) * step);
    for (let j = i * step; j < end; j++) sum += samples[j] * samples[j];
    const db = 20 * Math.log10(Math.sqrt(sum / Math.max(1, end - i * step)) || 1e-6);
    loud[i] = Math.min(1, Math.max(0, (db + 48) / 34));
  }
  return loud;
}

/** One sentence's sound, which can be played while the rest of it is still coming, and more than once. */
export class Sound {
  private pieces: Uint8Array<ArrayBuffer>[] = [];
  private size = 0;
  private state: "coming" | "whole" | "failed" = "coming";
  /** The address of all of it, once it's here. */
  private url: string | null = null;
  private readonly watching = new Set<() => void>();
  private loud: Float32Array | null = null;
  private readAt = HEAD_START_BYTES;

  /** withLoudness: loudAt will be asked for. */
  constructor(private readonly withLoudness = false) {}

  private changed() {
    for (const f of [...this.watching]) f();
  }
  private bytes(from = 0): Uint8Array<ArrayBuffer> {
    const pieces = this.pieces.slice(from);
    const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of pieces) { out.set(p, at); at += p.length; }
    return out;
  }
  /** Reads how loud it is, as far as it's here: at the start, each time there's twice as much, and at the end. */
  private readLoudness() {
    if (!this.withLoudness || typeof OfflineAudioContext === "undefined") return;
    if (this.state !== "whole" && this.size < this.readAt) return;
    this.readAt = this.size * 2;
    // Until it's read, he moves with the beat of the words.
    loudnessOf(this.bytes().buffer).then((loud) => { if (loud.length > (this.loud?.length ?? 0)) this.loud = loud; }, () => {});
  }

  add(piece: Uint8Array<ArrayBuffer>) {
    if (this.state !== "coming") return;
    this.pieces.push(piece);
    this.size += piece.length;
    this.readLoudness();
    this.changed();
  }
  /** That was all of it. */
  end() {
    if (this.state !== "coming") return;
    this.state = "whole";
    this.url = URL.createObjectURL(new Blob(this.pieces, { type: MP3 }));
    this.readLoudness();
    this.changed();
  }
  /** No more of it will come. One that is playing runs dry, which is noticed as any sound that stops moving (./stall.ts). */
  fail() {
    if (this.state !== "coming") return;
    this.state = "failed";
    this.changed();
  }

  /** There's enough of it to start. */
  get playable(): boolean {
    return this.state === "whole" || (this.state === "coming" && this.size >= HEAD_START_BYTES && !!mediaSource());
  }
  /** Resolves to true once it can start, and to false when it can't: it failed, or that took longer than `ms`. */
  ready(ms = Infinity): Promise<boolean> {
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const settle = (ok: boolean) => {
        clearTimeout(timer);
        this.watching.delete(look);
        resolve(ok);
      };
      const look = () => { if (this.playable || this.state === "failed") settle(this.playable); };
      this.watching.add(look);
      if (ms < Infinity) timer = setTimeout(() => settle(false), ms);
      look();
    });
  }

  /** A player of it from its start. Only once it's playable. */
  open(): HTMLAudioElement {
    if (this.url) return new Audio(this.url);
    const media = new (mediaSource()!)();
    const url = URL.createObjectURL(media);
    const audio = new Audio(url);
    audio.disableRemotePlayback = true; // the managed one doesn't open without it
    media.addEventListener("sourceopen", () => {
      URL.revokeObjectURL(url);
      const buffer = media.addSourceBuffer(MP3);
      let next = 0;
      const feed = () => {
        if (media.readyState !== "open") return void this.watching.delete(feed);
        if (buffer.updating) return;
        if (next < this.pieces.length) {
          const more = this.bytes(next);
          next = this.pieces.length;
          buffer.appendBuffer(more);
        } else if (this.state === "whole") {
          this.watching.delete(feed);
          media.endOfStream();
        }
      };
      buffer.addEventListener("updateend", feed);
      this.watching.add(feed);
      feed();
    }, { once: true });
    return audio;
  }

  /** How loud it is `t` seconds in, 0 to 1. undefined: not read that far yet. */
  loudAt(t: number): number | undefined {
    if (!this.loud) return undefined;
    const at = Math.floor(t * LOUD_RATE);
    return this.loud[at] ?? (this.state === "whole" ? this.loud.at(-1) : undefined);
  }

  /** Nobody will play it again. */
  drop() {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.pieces = [];
    this.state = "failed";
    this.changed();
  }
}

/* ---------- a line ---------- */

/** One sentence of a line. sound null: there's no recording, so its words come at reading pace. */
export interface Clip { sound: Sound | null; from: number; words: Timed[]; duration: number }
export interface Voice { clips: Clip[] }

/** The words of a line at reading pace, one sentence after the other. */
export function silentVoice(text: string): Voice {
  const tokens = tokensOf(text);
  if (!tokens.length) return { clips: [] };
  const words = tokens.map((_, i) => ({ start: i * READ_S, end: (i + 1) * READ_S }));
  return { clips: [{ sound: null, from: 0, words, duration: tokens.length * READ_S + TAIL_S }] };
}

function voiceOf({ voice, clips }: Extract<SpeechStreamEvent, { type: "voice" }>, text: string, withLoudness: boolean): Voice {
  const words = clips.reduce((n, c) => n + c.words.length, 0);
  // A language without a voice, or words that don't add up: the words alone.
  if (!voice || !clips.length || words !== tokensOf(text).length) return silentVoice(text);
  return { clips: clips.map((c) => ({ ...c, sound: new Sound(withLoudness) })) };
}

export const dropVoice = (voice: Voice | undefined) => { for (const c of voice?.clips ?? []) c.sound?.drop(); };

export interface VoiceRequest {
  url: string;
  body: unknown;
  /** The line's words, as the page shows them. */
  text: string;
  signal: AbortSignal;
  withLoudness?: boolean;
}
/**
 * Asks for a line's voice. `onVoice` gets it once, as soon as its sentences are known: their sound and the real times of their
 * words are still coming then, and are added to it. Without a voice from the server it gets the words alone. Resolves when
 * nothing more will come.
 */
export async function loadVoice({ url, body, text, signal, withLoudness = false }: VoiceRequest, onVoice: (voice: Voice) => void): Promise<void> {
  const got: { voice?: Voice } = {};
  const give = (voice: Voice) => { got.voice = voice; onVoice(voice); };
  const onMessage = (m: SseMessage): boolean => {
    const e = JSON.parse(m.data) as SpeechStreamEvent;
    if (e.type === "done") return true;
    if (e.type === "voice") {
      if (!got.voice) give(voiceOf(e, text, withLoudness));
      return false;
    }
    const clip = got.voice?.clips[e.clip];
    if (!clip?.sound) return false;
    if (e.type === "sound") clip.sound.add(Uint8Array.from(atob(e.audio), (ch) => ch.charCodeAt(0)));
    else if (e.type === "whole") clip.sound.end();
    else if (e.type === "failed") clip.sound.fail();
    else Object.assign(clip, { words: e.words, duration: e.duration });
    return false;
  };
  for (let tries = 0; tries < 2 && !got.voice && !signal.aborted; tries++) {
    const { status } = await postForEvents(url, body, { onMessage, signal }).catch(() => ({ status: 0 }));
    // A step that has only just been written may not be on the server's disk yet.
    if (status !== 404 || tries) break;
    await new Promise((next) => setTimeout(next, 800));
  }
  if (!got.voice) return give(silentVoice(text));
  // The connection broke: what hasn't come won't.
  for (const c of got.voice.clips) c.sound?.fail();
}
