// His voice in Play mode (docs/TEACHING.md, "Play mode"). What he's about to say is asked for as soon as its words are here,
// so the voice is ready when it's needed, and a sentence starts while the rest of it is still being recorded
// (./line-voice.ts). It plays one sentence after the other at the student's speed, and stops at once
// (a fade of 60 ms) whenever the loop says he shouldn't be talking, which is whenever the student does something. Where it
// stopped goes to the loop, and the loop says where he goes on (lib/lesson/loop.ts, voiceNow).
import { useSyncExternalStore } from "react";
import { isLocal, lineKey, linesAhead, voiceNow, type Line } from "../lesson/loop";
import { tokensOf, wordAt } from "../lesson/timing";
import type { SpeechRequest } from "../types";
import { DEFAULT_VOICE, voiceIdOf, type VoiceId } from "../voices";
import { awayNow } from "./away";
import { AT_ONCE, dropVoice, ECHO_MS, fade, FADE_MS, loadVoice, READ_S, release, silentVoice, TAIL_S, TICK_MS, WAIT_MS, type Voice } from "./line-voice";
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
/** What is kept says since when it is: before 2 (Dec 25, 2026) Hermes was the default and was written along with every other choice, so there he is nobody's choice. */
const KEPT_SINCE = 2;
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
    const kept = JSON.parse(localStorage.getItem(PLAY_KEY) ?? "null") as (Partial<PlayPrefs> & { since?: number }) | null;
    return {
      play: ownPlay(sessionId) ?? kept?.play !== false,
      pause: kept?.pause && kept.pause in PAUSE_MS ? kept.pause : DEFAULT_PLAY.pause,
      speed: kept?.speed && kept.speed in SPEED ? kept.speed : DEFAULT_PLAY.speed,
      voice: kept?.voice === "hermes" && !((kept.since ?? 1) >= KEPT_SINCE) ? DEFAULT_VOICE : voiceIdOf(kept?.voice),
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
      localStorage.setItem(PLAY_KEY, JSON.stringify({ ...prefs, play: readPlay().play, since: KEPT_SINCE }));
      return;
    }
    localStorage.setItem(PLAY_KEY, JSON.stringify({ ...prefs, since: KEPT_SINCE }));
  } catch { /* private mode: they count for this visit */ }
}

/** That they have started him once in this browser, so they know how. */
const STARTED_KEY = "learnease:play:started";
export function hasStarted(): boolean {
  // In private mode it can't be kept, and then nobody hears it again on every slide.
  try { return localStorage.getItem(STARTED_KEY) !== null; } catch { return true; }
}
export function noteStarted() {
  try { localStorage.setItem(STARTED_KEY, "1"); } catch { /* private mode */ }
}

/* ---------- the voice of a line ---------- */

const MOST_KEPT = 150;

/** The same sentences in words only, at reading pace: for a sound that froze or never came, so where each sentence starts stays known. */
function silentLike(voice: Voice): Voice {
  const last = voice.clips.length - 1;
  return {
    clips: voice.clips.map((c, i) => ({
      sound: null, from: c.from,
      words: c.words.map((_, k) => ({ start: k * READ_S, end: (k + 1) * READ_S })),
      duration: c.words.length * READ_S + (i === last ? TAIL_S : 0),
    })),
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
  /** This sentence's sound isn't here yet, and he's needed to say it: until `by`. */
  waiting: boolean;
  by: number;
  /** He has said something of it, with or without sound. */
  begun: boolean;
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

/** One line's voice, in one of the voices they can choose. ready: its sentences are known, and their sound is here or on its way. */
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

  const drop = (entry: Entry) => { entry.abort.abort(); dropVoice(entry.voice); };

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
      drop(old);
    }
    return entry;
  }

  async function load(entry: Entry) {
    entry.state = "loading";
    running++;
    const { lessonId, stepId, part, text } = entry.line;
    const onVoice = (voice: Voice) => {
      entry.voice = voice;
      entry.state = "ready";
      entry.resolve(voice);
    };
    // What he says about an outage or a used-up day is only on the page, so its words go along (lib/own-lines.ts). When it's the
    // server he can't reach, nobody can say it.
    const isOwn = isLocal(lessonId);
    const body: SpeechRequest = isOwn ? { own: text, voice: entry.speaker } : { lessonId, stepId, part, voice: entry.speaker };
    if (isOwn && awayNow() === "offline") onVoice(silentVoice(text));
    else await loadVoice({ url: path, body, text, signal: entry.abort.signal, withLoudness: true }, onVoice);
    // Dropped while it was on its way (another voice was chosen), and nobody is saying it.
    if (entries.get(entry.key) !== entry && entry !== now?.entry) drop(entry);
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

  /** The sound froze or didn't come: the rest of the line in words only, from the next word. */
  function goQuiet(p: Playing) {
    if (p.audio) release(p.audio);
    if (p.ahead) release(p.ahead);
    p.audio = p.ahead = null;
    p.waiting = false;
    p.begun = true;
    const from = p.voice!.clips[p.clip].from;
    p.voice = silentLike(p.voice!);
    p.began = performance.now();
    p.offset = Math.max(0, state.word + 1 - from) * READ_S;
    set({ speaking: false });
  }

  function update(p: Playing) {
    if (now !== p || !p.voice || p.waiting) return;
    if (p.audio && !p.audio.paused && p.stall.stalled(p.audio.currentTime, performance.now())) goQuiet(p);
    const clip = p.voice.clips[p.clip];
    const t = p.audio ? p.audio.currentTime : ((performance.now() - p.began) / 1000) * rate + p.offset;
    const at = wordAt(clip.words, t);
    // Never back: the real times of the words may come while he's saying them, and be a little later than the first ones.
    set({ word: Math.max(state.word, at < 0 ? clip.from - 1 : clip.from + at) });
    if (!p.audio && t >= clip.duration) goOn(p);
  }

  function goOn(p: Playing) {
    p.by = performance.now() + WAIT_MS;
    playClip(p, p.clip + 1);
  }

  function playClip(p: Playing, i: number) {
    const clips = p.voice!.clips;
    if (p.audio) release(p.audio);
    p.audio = null;
    if (i >= clips.length) return finish(p);
    p.clip = i;
    const { sound } = clips[i];
    if (!sound || p.ahead || sound.playable) return startClip(p);
    p.waiting = true;
    set({ speaking: false });
    void sound.ready(Math.max(0, p.by - performance.now())).then((ok) => {
      if (now !== p || p.clip !== i || !p.waiting) return;
      if (ok) startClip(p);
      else goQuiet(p);
    });
  }

  function startClip(p: Playing) {
    const { clips } = p.voice!;
    const i = p.clip;
    p.waiting = false;
    p.begun = true;
    p.began = performance.now();
    p.offset = 0;
    p.stall = watchStall();
    p.audio = p.ahead ?? clips[i].sound?.open() ?? null;
    p.ahead = null;
    const next = clips[i + 1]?.sound;
    if (next?.playable) p.ahead = next.open();
    else void next?.ready().then((ok) => { if (ok && now === p && p.voice!.clips === clips && p.clip === i && !p.ahead) p.ahead = next.open(); });
    const audio = p.audio;
    if (audio) {
      audio.preservesPitch = true;
      audio.playbackRate = rate;
      audio.onended = () => { if (now === p && p.audio === audio) goOn(p); };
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
    const p: Playing = { key, line, entry: null, from, voice: null, clip: -1, waiting: false, by: performance.now() + WAIT_MS, begun: false, audio: null, ahead: null, began: 0, offset: 0, timer: null, stall: watchStall() };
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
    if (entry && entries.get(entry.key) !== entry && entry.state === "ready") setTimeout(() => drop(entry), FADE_MS * 2);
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

  /** cut: the student stopped him, so the loop hears where. seek: the loop asked for another place in the same line. */
  function halt(why: "cut" | "seek") {
    const p = now;
    if (!p) return;
    now = null;
    if (p.timer) clearInterval(p.timer);
    if (p.audio) fade(p.audio);
    if (p.ahead) release(p.ahead);
    letGo(p);
    if (p.begun) last = { text: p.line.text, at: performance.now() };
    set({ speaking: false });
    if (why === "cut" && p.begun) tell(p.key, p.voice!.clips[p.clip].from);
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
        drop(entry);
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
      return now?.voice?.clips[now.clip]?.sound?.loudAt(audio.currentTime);
    },
  };
}

/** Read a slice of the voice's state, as useStore does for the session. */
export function useSpeech<T>(speech: Speech, select: (s: SpeechState) => T): T {
  return useSyncExternalStore(speech.subscribe, () => select(speech.getState()), () => select(QUIET));
}
