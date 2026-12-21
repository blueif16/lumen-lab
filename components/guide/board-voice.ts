// His voice on a board: play mode's voice (lib/speech.ts on the server, one recording a sentence with the time of every word),
// for the lines the board player hands it. It asks for each line's voice the moment the line arrives, two at a time and the
// first first, plays one sentence after the other at the student's speed, and stops at once with a fade of 60 ms.
//
// It is a Speech too, so play mode's Caption and the microphone's echo guard work with it as they do on a slide. The playing
// itself follows lib/client/speech.ts, which keeps its helpers to itself (asked for in the lane's report).
import type { Line, PlayerVoice } from "@/lib/client/board-player";
import type { Speech, SpeechState } from "@/lib/client/speech";
import { tokensOf, wordAt, type Timed } from "@/lib/lesson/timing";
import type { Spoken, SpeechRequest } from "@/lib/types";
import { DEFAULT_VOICE, type VoiceId } from "@/lib/voices";
import { watchStall, type StallWatch } from "@/lib/client/stall";

interface Clip { url: string | null; from: number; words: Timed[]; duration: number }
interface Voice { clips: Clip[] }

/** As in play mode: the fade, how long a line waits for its voice, the clock, voices asked for at once, reading pace. */
const FADE_MS = 60;
const WAIT_MS = 6000;
const TICK_MS = 30;
const AT_ONCE = 2;
const READ_S = 0.28;
const TAIL_S = 1.2;
const ECHO_MS = 1500;

function release(audio: HTMLAudioElement) {
  audio.onended = null;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}

function silentVoice(text: string): Voice {
  const tokens = tokensOf(text);
  if (!tokens.length) return { clips: [] };
  const words = tokens.map((_, i) => ({ start: i * READ_S, end: (i + 1) * READ_S }));
  return { clips: [{ url: null, from: 0, words, duration: tokens.length * READ_S + TAIL_S }] };
}

function voiceOf(spoken: Spoken, text: string): Voice {
  const total = tokensOf(text).length;
  const words = spoken.clips.reduce((n, c) => n + c.words.length, 0);
  if (!spoken.voice || !spoken.clips.length || words !== total) return silentVoice(text);
  return {
    clips: spoken.clips.map((c) => {
      const bytes = Uint8Array.from(atob(c.audio), (ch) => ch.charCodeAt(0));
      return { url: URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" })), from: c.from, words: c.words, duration: c.duration };
    }),
  };
}

function requestOf(line: Line, voice: VoiceId): { url: string; body: unknown } {
  const s = line.source;
  if ("board" in s) return { url: `/api/boards/${encodeURIComponent(s.board)}/voice`, body: { sayId: s.sayId, voice } };
  const body: SpeechRequest = { lessonId: s.lessonId, stepId: s.stepId, part: "say", voice };
  return { url: `/api/sessions/${encodeURIComponent(s.session)}/speech`, body };
}

/** When each line's voice was asked for, came, started and ended, for the measurements of the board's checks. stalled: when its
 *  sound froze. */
export interface VoiceTiming {
  key: string; asked: number; came: number | null; started: number | null; ended: number | null; silent: boolean; stalled: number | null;
}

export type BoardVoice = PlayerVoice & Speech & { timings(): VoiceTiming[];
  /** As Play's setVoice: from the next line he says on, and what was asked for ahead is asked for again in the new voice. */
  setVoice(voice: VoiceId): void;
  /** For checks in the browser: the sound he's making now, as the audio element has it. */
  sound(): { key: string; clip: number; src: string | null; paused: boolean; at: number; ready: number; network: number; error: number | null } | null; dispose(): void };

type Entry = {
  line: Line; speaker: VoiceId; state: "queued" | "loading" | "ready"; promise: Promise<Voice>; resolve: (v: Voice) => void; voice?: Voice;
  abort: AbortController; said: boolean; timing: VoiceTiming;
};
interface Playing {
  line: Line;
  /** The entry its voice comes from. */
  entry: Entry;
  voice: Voice | null;
  clip: number;
  audio: HTMLAudioElement | null;
  ahead: HTMLAudioElement | null;
  began: number;
  offset: number;
  timer: ReturnType<typeof setInterval> | null;
  on: { word: (n: number, left: number | null) => void; end: () => void };
  told: number;
  /** Whether the sound playing now has stopped moving. */
  stall: StallWatch;
}

export function createBoardVoice(initialRate = 1, initialVoice: VoiceId = DEFAULT_VOICE): BoardVoice {
  let state: SpeechState = { key: null, word: -1, speaking: false };
  let rate = initialRate;
  let speaker = initialVoice;
  let now: Playing | null = null;
  let last: { text: string; at: number } | null = null;
  const listeners = new Set<() => void>();
  const set = (changes: Partial<SpeechState>) => {
    const next = { ...state, ...changes };
    if (next.key === state.key && next.word === state.word && next.speaking === state.speaking) return;
    state = next;
    for (const l of listeners) l();
  };

  /* asking for voices */

  const entries = new Map<string, Entry>();
  let queue: Entry[] = [];
  let running = 0;
  let disposed = false;

  // One entry a line: the voice it's in now. A line asked for in another voice is asked for again.
  function entryOf(line: Line): Entry {
    const had = entries.get(line.key);
    if (had && (had.speaker === speaker || had === now?.entry)) return had;
    const { promise, resolve } = Promise.withResolvers<Voice>();
    const entry: Entry = {
      line, speaker, state: "queued", promise, resolve, abort: new AbortController(), said: false,
      timing: { key: line.key, asked: performance.now(), came: null, started: null, ended: null, silent: false, stalled: null },
    };
    entries.set(line.key, entry);
    return entry;
  }

  async function load(entry: Entry) {
    entry.state = "loading";
    entry.timing.asked = performance.now();
    running++;
    const { url, body } = requestOf(entry.line, entry.speaker);
    const { signal } = entry.abort;
    let voice: Voice | null = null;
    for (let tries = 0; tries < 2 && !voice && !disposed && !signal.aborted; tries++) {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }).catch(() => null);
      if (res?.ok) voice = voiceOf(await res.json() as Spoken, entry.line.text);
      else if (res?.status === 404 && !tries) await new Promise((next) => setTimeout(next, 800));
      else break;
    }
    entry.voice = voice ?? silentVoice(entry.line.text);
    entry.timing.came = performance.now();
    entry.timing.silent = !entry.voice.clips.some((c) => c.url);
    entry.state = "ready";
    entry.resolve(entry.voice);
    running--;
    pump();
  }

  function pump() {
    while (!disposed && running < AT_ONCE && queue.length) {
      const entry = queue.shift()!;
      if (entry.state === "queued") void load(entry);
    }
  }

  /* playing */

  /** Seconds of the line still to say, from `t` in the clip playing now to the end of its last word, at his speed. */
  function leftOf(p: Playing, t: number): number {
    const clips = p.voice!.clips;
    let left = 0;
    for (let i = p.clip; i < clips.length; i++) {
      const c = clips[i];
      const end = i === clips.length - 1 ? (c.words.at(-1)?.end ?? c.duration) : c.duration;
      left += i === p.clip ? Math.max(0, end - t) : end;
    }
    return left / rate;
  }

  /** Its sound froze: the rest of the line in words only, at reading pace, from the next word on. */
  function goQuiet(p: Playing) {
    if (p.audio) release(p.audio);
    if (p.ahead) release(p.ahead);
    p.audio = p.ahead = null;
    p.voice = silentVoice(p.line.text);
    p.clip = 0;
    p.began = performance.now();
    p.offset = Math.max(0, state.word + 1) * READ_S;
    p.entry.timing.stalled ??= performance.now();
    set({ speaking: false });
  }

  function update(p: Playing) {
    if (now !== p || !p.voice) return;
    if (p.audio && !p.audio.paused && p.stall.stalled(p.audio.currentTime, performance.now())) goQuiet(p);
    const clip = p.voice.clips[p.clip];
    const t = p.audio ? p.audio.currentTime : ((performance.now() - p.began) / 1000) * rate + p.offset;
    const at = wordAt(clip.words, t);
    const word = at < 0 ? clip.from - 1 : clip.from + at;
    set({ word });
    if (word > p.told) {
      p.told = word;
      p.on.word(word, leftOf(p, t));
    }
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
    const ready = p.ahead;
    if (clip.url && ready?.src === clip.url) p.audio = ready;
    else {
      if (ready) release(ready);
      p.audio = clip.url ? new Audio(clip.url) : null;
    }
    p.ahead = clips[i + 1]?.url ? new Audio(clips[i + 1].url!) : null;
    p.stall = watchStall();
    const audio = p.audio;
    if (audio) {
      audio.preservesPitch = true;
      audio.playbackRate = rate;
      audio.onended = () => { if (now === p && p.audio === audio) playClip(p, i + 1); };
      audio.play().then(
        () => {
          if (now !== p || p.audio !== audio) return;
          entries.get(p.line.key)!.timing.started ??= performance.now();
          set({ speaking: true });
        },
        // The browser didn't let it play: this sentence in words only, and the sound is tried again with the next one.
        () => { if (now === p && p.audio === audio) { release(audio); p.audio = null; p.began = performance.now(); } },
      );
    } else set({ speaking: false });
    update(p);
  }

  function finish(p: Playing) {
    if (p.timer) clearInterval(p.timer);
    for (const audio of [p.audio, p.ahead]) if (audio) release(audio);
    p.audio = p.ahead = null;
    now = null;
    p.entry.said = true;
    p.entry.timing.ended ??= performance.now();
    last = { text: p.line.text, at: performance.now() };
    set({ key: p.line.key, word: tokensOf(p.line.text).length, speaking: false });
    p.on.end();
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

  return {
    want(line) {
      const entry = entryOf(line);
      if (entry.state === "queued" && !queue.includes(entry)) queue.push(entry);
      pump();
    },
    say(line, from, on) {
      const entry = entryOf(line);
      if (entry.state === "queued") {
        queue = queue.filter((e) => e !== entry);
        void load(entry);
      }
      const p: Playing = { stall: watchStall(), line, entry, voice: null, clip: -1, audio: null, ahead: null, began: 0, offset: 0, timer: null, on, told: from - 1 };
      now = p;
      set({ key: line.key, word: from - 1, speaking: false });
      void Promise.race([entry.promise, new Promise<Voice>((done) => setTimeout(() => done(silentVoice(line.text)), WAIT_MS))]).then((voice) => {
        if (now !== p) return;
        p.voice = voice;
        p.timer = setInterval(() => update(p), TICK_MS);
        // He always goes on at the start of a sentence, and each sentence is one recording.
        const i = voice.clips.findIndex((c) => c.from + c.words.length > from);
        if (i < 0) return finish(p);
        playClip(p, i);
      });
    },
    stop() {
      const p = now;
      if (!p) return;
      now = null;
      if (p.timer) clearInterval(p.timer);
      if (p.audio) fade(p.audio);
      if (p.ahead) release(p.ahead);
      if (p.audio || p.voice) last = { text: p.line.text, at: performance.now() };
      set({ speaking: false });
    },

    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: () => () => {},
    setVoice(next) {
      if (next === speaker) return;
      speaker = next;
      // The line he's in goes on in the voice it began in. The lines he hasn't said yet are asked for again, in their order, and
      // what's on its way in the old voice is called off so the new requests don't wait behind it.
      const again: Line[] = [];
      for (const [key, entry] of entries) {
        if (entry.speaker === next || entry === now?.entry || entry.said) continue;
        entries.delete(key);
        if (entry.state === "loading") entry.abort.abort();
        for (const c of entry.voice?.clips ?? []) if (c.url) URL.revokeObjectURL(c.url);
        again.push(entry.line);
      }
      queue = [];
      for (const line of again) this.want(line);
    },
    setSpeed(next) {
      const p = now;
      if (p && !p.audio && p.voice) {
        p.offset += ((performance.now() - p.began) / 1000) * rate;
        p.began = performance.now();
      }
      rate = next;
      if (p?.audio) p.audio.playbackRate = next;
    },
    saying() {
      if (now?.voice && state.speaking) return now.line.text;
      return last && performance.now() - last.at < ECHO_MS ? last.text : null;
    },
    timings: () => [...entries.values()].map((e) => e.timing),
    sound() {
      const p = now;
      if (!p) return null;
      const a = p.audio;
      return { key: p.line.key, clip: p.clip, src: a?.src ?? null, paused: a ? a.paused : true, at: a ? a.currentTime : -1, ready: a ? a.readyState : -1, network: a ? a.networkState : -1, error: a?.error?.code ?? null };
    },
    dispose() {
      this.stop();
      disposed = true;
      queue = [];
      for (const e of entries.values()) for (const c of e.voice?.clips ?? []) if (c.url) URL.revokeObjectURL(c.url);
      entries.clear();
    },
  };
}
