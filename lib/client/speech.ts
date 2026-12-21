// His voice in Play mode (docs/TEACHING.md, "Play mode"). What he's about to say is asked for as soon as its words are here,
// so the voice is ready when it's needed. It plays one sentence after the other at the student's speed, and stops at once
// (a fade of 60 ms) whenever the loop says he shouldn't be talking, which is whenever the student does something. Where it
// stopped goes to the loop, and the loop says where he goes on (lib/lesson/loop.ts, voiceNow).
import { useSyncExternalStore } from "react";
import { lineKey, linesAhead, voiceNow, type Line } from "../lesson/loop";
import { tokensOf, wordAt, type Timed } from "../lesson/timing";
import type { Spoken, SpeechRequest } from "../types";
import { DEFAULT_VOICE, voiceIdOf, type VoiceId } from "../voices";
import { shownNodes, type SessionStore } from "./session-store";
import { watchStall, type StallWatch } from "./stall";

/* ---------- the student's choices, kept in this browser ---------- */

export type Pause = "short" | "normal" | "long";
export type Speed = "slower" | "normal" | "faster";
/** voice: whose voice he speaks in (lib/voices.ts). */
export interface PlayPrefs { play: boolean; pause: Pause; speed: Speed; voice: VoiceId }
export const PAUSE_MS: Record<Pause, number> = { short: 500, normal: 1500, long: 3000 };
export const SPEED: Record<Speed, number> = { slower: 0.85, normal: 1, faster: 1.2 };
/** Play is on unless they turned it off: he talks, and he answers out loud (user, Dec 20: "The default should be him talking back to me"). */
export const DEFAULT_PLAY: PlayPrefs = { play: true, pause: "normal", speed: "normal", voice: DEFAULT_VOICE };

const PLAY_KEY = "learnease:play";
/**
 * One session that has Play or Step of its own, whatever they chose for the others: the tour's, which opens in Play
 * (docs/design/tour.md). The pause, the speed and the voice are still the ones they chose for every session.
 */
const SESSION_KEY = "learnease:play:session";

function ownPlay(sessionId: string | undefined): boolean | null {
  if (!sessionId) return null;
  try {
    const own = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as { id?: unknown; play?: unknown } | null;
    return own?.id === sessionId && typeof own.play === "boolean" ? own.play : null;
  } catch {
    return null;
  }
}

/** This session runs in Play (or Step) from now on, and the others keep what they had. Only one session has its own. */
export function playInSession(sessionId: string, play = true) {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ id: sessionId, play })); } catch { /* private mode */ }
}

/** `sessionId`: the session being opened, which may have Play or Step of its own. */
export function readPlay(sessionId?: string): PlayPrefs {
  try {
    const kept = JSON.parse(localStorage.getItem(PLAY_KEY) ?? "null") as Partial<PlayPrefs> | null;
    return {
      play: ownPlay(sessionId) ?? kept?.play !== false,
      pause: kept?.pause && kept.pause in PAUSE_MS ? kept.pause : DEFAULT_PLAY.pause,
      speed: kept?.speed && kept.speed in SPEED ? kept.speed : DEFAULT_PLAY.speed,
      voice: voiceIdOf(kept?.voice),
    };
  } catch {
    return DEFAULT_PLAY;
  }
}
/** In a session with its own Play or Step, a switch between the two stays in that session. */
export function savePlay(prefs: PlayPrefs, sessionId?: string) {
  try {
    if (sessionId && ownPlay(sessionId) !== null) {
      playInSession(sessionId, prefs.play);
      localStorage.setItem(PLAY_KEY, JSON.stringify({ ...prefs, play: readPlay().play }));
      return;
    }
    localStorage.setItem(PLAY_KEY, JSON.stringify(prefs));
  } catch { /* private mode: they count for this visit */ }
}

/* ---------- the voice of a line ---------- */

/** One sentence of a line. url null: there's no recording, so its words come at reading pace. */
interface Clip {
  url: string | null; from: number; words: Timed[]; duration: number;
  /** How loud the recording is, 0 to 1, in steps of 1/LOUD_RATE s, once it has been read. The companion moves with it. */
  loud?: Float32Array;
}

/** Steps per second of a clip's loudness. */
const LOUD_RATE = 100;
let reader: OfflineAudioContext | null = null;
/**
 * The loudness of a recording, read from its own bytes, so his mouth and the rings around him follow the real voice without
 * routing the sound through Web Audio. Decibels map to 0–1 as (dB + 48) / 34, as in Freefall's buddy.
 */
async function loudnessOf(bytes: Uint8Array): Promise<Float32Array | undefined> {
  if (typeof OfflineAudioContext === "undefined") return undefined;
  reader ??= new OfflineAudioContext(1, 1, 44100);
  const sound = await reader.decodeAudioData(bytes.slice().buffer);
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
interface Voice { clips: Clip[] }

/** Stopping takes this long, so it doesn't click. */
const FADE_MS = 60;
/** The line he's to say now waits this long for its voice. After that he says it in words only, at reading pace. */
const WAIT_MS = 6000;
const TICK_MS = 30;
/** Voices asked for at the same time, so slides and questions still have connections of their own. */
const AT_ONCE = 2;
const MOST_KEPT = 150;
/** Words without a voice: as long as each word takes to read in Step mode, and a moment after the last one. */
const READ_S = 0.28;
const TAIL_S = 1.2;
/** His voice can still come back through the microphone this long after it stopped. */
const ECHO_MS = 1500;

/**
 * Lets go of a sound that's over. A browser keeps every audio element that has a source ready to play, and with a few dozen
 * of those held the ones that are playing begin to stall (measured in Chromium, Dec 20: a sentence stopped at 0.8 s and
 * never went on).
 */
function release(audio: HTMLAudioElement) {
  audio.onended = null;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}

/** The words of a line at reading pace, one sentence after the other. */
function silentVoice(text: string): Voice {
  const tokens = tokensOf(text);
  if (!tokens.length) return { clips: [] };
  const words = tokens.map((_, i) => ({ start: i * READ_S, end: (i + 1) * READ_S }));
  return { clips: [{ url: null, from: 0, words, duration: tokens.length * READ_S + TAIL_S }] };
}

/** The same sentences in words only, at reading pace: for a sound that froze, so where each sentence starts stays known. */
function silentLike(voice: Voice): Voice {
  const last = voice.clips.length - 1;
  return {
    clips: voice.clips.map((c, i) => ({
      url: null, from: c.from,
      words: c.words.map((_, k) => ({ start: k * READ_S, end: (k + 1) * READ_S })),
      duration: c.words.length * READ_S + (i === last ? TAIL_S : 0),
    })),
  };
}

function voiceOf(spoken: Spoken, text: string): Voice {
  const total = tokensOf(text).length;
  const words = spoken.clips.reduce((n, c) => n + c.words.length, 0);
  // A language without a voice, or words that don't add up: the words alone.
  if (!spoken.voice || !spoken.clips.length || words !== total) return silentVoice(text);
  return {
    clips: spoken.clips.map((c) => {
      const bytes = Uint8Array.from(atob(c.audio), (ch) => ch.charCodeAt(0));
      const clip: Clip = { url: URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" })), from: c.from, words: c.words, duration: c.duration };
      // Until it's read, he moves with the beat of the words as before.
      loudnessOf(bytes).then((loud) => { clip.loud = loud; }, () => {});
      return clip;
    }),
  };
}

/* ---------- what the page sees ---------- */

export interface SpeechState {
  /** The line whose words light up (lineKey), also after he has stopped. */
  key: string | null;
  /** The word he's saying, counted in the whole line. -1 before the first, the number of words once all of it is said. */
  word: number;
  /** The sound is playing now. */
  speaking: boolean;
}
const QUIET: SpeechState = { key: null, word: -1, speaking: false };

export interface Speech {
  getState(): SpeechState;
  subscribe(listener: () => void): () => void;
  /** Follows the loop from now on. Returns what stops it. */
  start(): () => void;
  setSpeed(rate: number): void;
  /** What he's saying, or said a moment ago: a microphone may still hear it from the speakers. */
  saying(): string | null;
  /** How loud his voice is right now, 0 to 1; undefined when it isn't known (no sound, or not read yet). */
  level?(): number | undefined;
}

/** Play mode's own voice, which also takes the student's choice of voice. */
export interface PlaySpeech extends Speech {
  /** From the next line he says on. What was asked for ahead in the voice before is dropped and asked for again. */
  setVoice(voice: VoiceId): void;
}

interface Playing {
  key: string;
  line: Line;
  /** The entry its voice comes from. */
  entry: Entry | null;
  from: number;
  voice: Voice | null;
  clip: number;
  audio: HTMLAudioElement | null;
  /** The next sentence's sound, made ahead so it starts without a gap. */
  ahead: HTMLAudioElement | null;
  /** Without sound: when this sentence began, and how far into it that was. */
  began: number;
  offset: number;
  timer: ReturnType<typeof setInterval> | null;
  /** Notices a sound that says it plays while its clock stands still (lib/client/stall.ts). */
  stall: StallWatch;
}

/** One line's voice, in one of the voices they can choose. */
type Entry = {
  key: string; line: Line; speaker: VoiceId; state: "queued" | "loading" | "ready"; promise: Promise<Voice>; resolve: (v: Voice) => void;
  voice?: Voice; abort: AbortController;
};

export function createSpeech(store: SessionStore, sessionId: string, initialSpeed = 1, initialVoice: VoiceId = DEFAULT_VOICE): PlaySpeech {
  const path = `/api/sessions/${encodeURIComponent(sessionId)}/speech`;
  let state = QUIET;
  let rate = initialSpeed;
  let speaker = initialVoice;
  let stopped = true;
  let now: Playing | null = null;
  let last: { text: string; at: number } | null = null;
  const listeners = new Set<() => void>();
  const set = (changes: Partial<SpeechState>) => {
    const next = { ...state, ...changes };
    if (next.key === state.key && next.word === state.word && next.speaking === state.speaking) return;
    state = next;
    for (const l of listeners) l();
  };
  /** Told to the loop after the store has finished telling everyone about the change that caused it. */
  const tell = (key: string, word: number | "done") => queueMicrotask(() => { if (!stopped) store.dispatch({ type: "teach", what: { type: "voiced", key, word } }); });

  /* asking for voices */

  const entries = new Map<string, Entry>();
  let queue: Entry[] = [];
  let running = 0;

  const revoke = (entry: Entry) => { for (const c of entry.voice?.clips ?? []) if (c.url) URL.revokeObjectURL(c.url); };

  function entryOf(line: Line): Entry {
    // With its words, since a lesson that was rewritten may say something else under the same step, and the voice it's in.
    const key = `${speaker}\n${lineKey(line)}\n${line.text}`;
    const had = entries.get(key);
    if (had) {
      // The most recently wanted ones are kept longest.
      entries.delete(key);
      entries.set(key, had);
      return had;
    }
    const { promise, resolve } = Promise.withResolvers<Voice>();
    const entry: Entry = { key, line, speaker, state: "queued", promise, resolve, abort: new AbortController() };
    entries.set(key, entry);
    for (const [k, old] of entries) {
      if (entries.size <= MOST_KEPT) break;
      if (old.state !== "ready" || old === now?.entry) continue;
      entries.delete(k);
      revoke(old);
    }
    return entry;
  }

  async function load(entry: Entry) {
    entry.state = "loading";
    running++;
    const { lessonId, stepId, part } = entry.line;
    const body: SpeechRequest = { lessonId, stepId, part, voice: entry.speaker };
    const { signal } = entry.abort;
    let voice: Voice | null = null;
    for (let tries = 0; tries < 2 && !voice && !signal.aborted; tries++) {
      const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }).catch(() => null);
      if (res?.ok) voice = await res.json().then((spoken: Spoken) => voiceOf(spoken, entry.line.text), () => null);
      // A step that has only just been written may not be on the server's disk yet.
      else if (res?.status === 404 && !tries) await new Promise((next) => setTimeout(next, 800));
      else break;
    }
    entry.voice = voice ?? silentVoice(entry.line.text);
    entry.state = "ready";
    entry.resolve(entry.voice);
    // Dropped while it was on its way (another voice was chosen), and nobody is saying it.
    if (entries.get(entry.key) !== entry && entry !== now?.entry) revoke(entry);
    running--;
    pump();
  }

  function pump() {
    while (!stopped && running < AT_ONCE && queue.length) {
      const entry = queue.shift()!;
      if (entry.state === "queued") void load(entry);
    }
  }

  /** These lines will be said soon, the first first. */
  function want(lines: Line[]) {
    queue = lines.map(entryOf).filter((e) => e.state === "queued");
    pump();
  }
  /** This one is needed now. */
  function urgent(line: Line): Entry {
    const entry = entryOf(line);
    if (entry.state === "queued") {
      queue = queue.filter((e) => e !== entry);
      void load(entry);
    }
    return entry;
  }

  /* playing */

  /** The sound froze: the rest of the line in words only, from the next word, as for a voice that never came. */
  function goQuiet(p: Playing) {
    if (p.audio) release(p.audio);
    if (p.ahead) release(p.ahead);
    p.audio = p.ahead = null;
    const from = p.voice!.clips[p.clip].from;
    p.voice = silentLike(p.voice!);
    p.began = performance.now();
    p.offset = Math.max(0, state.word + 1 - from) * READ_S;
    set({ speaking: false });
  }

  function update(p: Playing) {
    if (now !== p || !p.voice) return;
    if (p.audio && !p.audio.paused && p.stall.stalled(p.audio.currentTime, performance.now())) goQuiet(p);
    const clip = p.voice.clips[p.clip];
    const t = p.audio ? p.audio.currentTime : ((performance.now() - p.began) / 1000) * rate + p.offset;
    const at = wordAt(clip.words, t);
    set({ word: at < 0 ? clip.from - 1 : clip.from + at });
    if (!p.audio && t >= clip.duration) playClip(p, p.clip + 1);
  }

  function playClip(p: Playing, i: number) {
    const clips = p.voice!.clips;
    if (p.audio) release(p.audio);
    p.audio = null;
    if (i >= clips.length) return finish(p);
    const clip = clips[i];
    p.clip = i;
    p.began = performance.now();
    p.offset = 0;
    p.stall = watchStall();
    const ready = p.ahead;
    if (clip.url && ready?.src === clip.url) p.audio = ready;
    else {
      if (ready) release(ready);
      p.audio = clip.url ? new Audio(clip.url) : null;
    }
    p.ahead = clips[i + 1]?.url ? new Audio(clips[i + 1].url!) : null;
    const audio = p.audio;
    if (audio) {
      audio.preservesPitch = true;
      audio.playbackRate = rate;
      audio.onended = () => { if (now === p && p.audio === audio) playClip(p, i + 1); };
      audio.play().then(
        () => { if (now === p && p.audio === audio) set({ speaking: true }); },
        // The browser didn't let it play: he says this sentence in words only, and tries the sound again with the next one.
        () => { if (now === p && p.audio === audio) { release(audio); p.audio = null; p.began = performance.now(); } },
      );
    } else set({ speaking: false });
    update(p);
  }

  async function begin(line: Line, from: number) {
    const key = lineKey(line);
    const p: Playing = { key, line, entry: null, from, voice: null, clip: -1, audio: null, ahead: null, began: 0, offset: 0, timer: null, stall: watchStall() };
    now = p;
    set({ key, word: from - 1, speaking: false });
    p.entry = urgent(line);
    const voice = await Promise.race([p.entry.promise, new Promise<Voice>((done) => setTimeout(() => done(silentVoice(line.text)), WAIT_MS))]);
    if (now !== p) return;
    p.voice = voice;
    p.timer = setInterval(() => update(p), TICK_MS);
    // He always goes on at the start of a sentence, and each sentence is one recording.
    const i = voice.clips.findIndex((c) => c.from + c.words.length > from);
    if (i < 0) return finish(p);
    playClip(p, i);
  }

  /** A line said in a voice they no longer want: its sounds go once nothing plays them. */
  function letGo(p: Playing) {
    const entry = p.entry;
    if (entry && entries.get(entry.key) !== entry && entry.state === "ready") setTimeout(() => revoke(entry), FADE_MS * 2);
  }

  function finish(p: Playing) {
    if (p.timer) clearInterval(p.timer);
    for (const audio of [p.audio, p.ahead]) if (audio) release(audio);
    p.audio = p.ahead = null;
    now = null;
    letGo(p);
    last = { text: p.line.text, at: performance.now() };
    set({ key: p.key, word: tokensOf(p.line.text).length, speaking: false });
    tell(p.key, "done");
  }

  function fade(audio: HTMLAudioElement) {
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

  /** cut: the student stopped him, so the loop hears where. seek: the loop asked for another place in the same line. */
  function halt(why: "cut" | "seek") {
    const p = now;
    if (!p) return;
    now = null;
    if (p.timer) clearInterval(p.timer);
    if (p.audio) fade(p.audio);
    if (p.ahead) release(p.ahead);
    letGo(p);
    if (p.audio || p.voice) last = { text: p.line.text, at: performance.now() };
    set({ speaking: false });
    if (why === "cut" && p.voice && p.clip >= 0) tell(p.key, p.voice.clips[p.clip].from);
  }

  /** After every change in the store: is he to say something else now, or nothing? */
  function sync() {
    if (stopped) return;
    const s = store.getState();
    const { loop } = s;
    want(loop.play ? linesAhead(loop, { nodes: shownNodes(s), now: Date.now() }) : []);
    // He begins once the cursor can be where it belongs, as the reading time does.
    const wanted = loop.nodeId && loop.nodeId in loop.targets ? voiceNow(loop) : null;
    const key = wanted && lineKey(wanted.line);
    if (now && key === now.key && wanted!.from === now.from) return;
    if (now) halt(key === now.key ? "seek" : "cut");
    if (wanted) void begin(wanted.line, wanted.from);
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      stopped = false;
      const off = store.subscribe(sync);
      sync();
      return () => {
        off();
        halt("seek");
        stopped = true;
        queue = [];
      };
    },
    setSpeed(next) {
      const p = now;
      if (p && !p.audio && p.voice) {
        // Without sound, the time so far is counted at the old speed.
        p.offset += ((performance.now() - p.began) / 1000) * rate;
        p.began = performance.now();
      }
      rate = next;
      if (p?.audio) p.audio.playbackRate = next;
    },
    setVoice(next) {
      if (next === speaker) return;
      speaker = next;
      // The line he's saying goes on in the voice it began in. Everything else asked for in the old voice is let go: what's on
      // its way is called off, so the new voice's requests don't wait behind it.
      for (const [k, entry] of entries) {
        if (entry.speaker === next || entry === now?.entry) continue;
        entries.delete(k);
        if (entry.state === "loading") entry.abort.abort();
        else if (entry.state === "ready") revoke(entry);
      }
      queue = [];
      sync();
    },
    saying() {
      if (now?.voice && state.speaking) return now.line.text;
      return last && performance.now() - last.at < ECHO_MS ? last.text : null;
    },
    level() {
      const audio = now?.audio;
      if (!audio || audio.paused || !state.speaking) return 0;
      const loud = now?.voice?.clips[now.clip]?.loud;
      return loud ? loud[Math.min(loud.length - 1, Math.floor(audio.currentTime * LOUD_RATE))] : undefined;
    },
  };
}

/** Read a slice of the voice's state, as useStore does for the session. */
export function useSpeech<T>(speech: Speech, select: (s: SpeechState) => T): T {
  return useSyncExternalStore(speech.subscribe, () => select(speech.getState()), () => select(QUIET));
}
