// His voice on a board: play mode's voice (lib/speech.ts on the server, one recording a sentence with the time of every word),
// for the lines the board player hands it. It asks for each line's voice the moment the line arrives, two at a time and the
// first first, plays one sentence after the other at the student's speed, and stops at once with a fade of 60 ms.
//
// It is a Speech too, so play mode's Caption and the microphone's echo guard work with it as they do on a slide. The playing
// itself follows lib/client/speech.ts, and a line's voice comes to both the same way (lib/client/line-voice.ts): a sentence
// starts while the rest of it is still being recorded.
import type { Line, PlayerVoice } from "@/lib/client/board-player";
import { AT_ONCE, dropVoice, ECHO_MS, fade, loadVoice, READ_S, release, silentVoice, TICK_MS, WAIT_MS, type Voice } from "@/lib/client/line-voice";
import type { Speech, SpeechState } from "@/lib/client/speech";
import { tokensOf, wordAt } from "@/lib/lesson/timing";
import type { SpeechRequest } from "@/lib/types";
import { DEFAULT_VOICE, type VoiceId } from "@/lib/voices";
import { watchStall, type StallWatch } from "@/lib/client/stall";

function requestOf(line: Line, voice: VoiceId): { url: string; body: unknown } {
  const s = line.source;
  if ("board" in s) return { url: `/api/boards/${encodeURIComponent(s.board)}/voice`, body: { sayId: s.sayId, voice } };
  const body: SpeechRequest = { lessonId: s.lessonId, stepId: s.stepId, part: "say", voice };
  return { url: `/api/sessions/${encodeURIComponent(s.session)}/speech`, body };
}

/** When each line's voice was asked for, came (enough of it to start), started and ended, for the measurements of the board's checks. stalled: when its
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
  /** As in Play: this sentence's sound isn't here yet, he waits for it until `by`, and whether he has said anything of the line. */
  waiting: boolean;
  by: number;
  begun: boolean;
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
    await loadVoice({ url, body, text: entry.line.text, signal: entry.abort.signal }, (voice) => {
      entry.voice = voice;
      entry.state = "ready";
      const first = voice.clips[0]?.sound;
      const came = (sound: boolean) => { entry.timing.came = performance.now(); entry.timing.silent = !sound; };
      if (first) void first.ready().then(came);
      else came(false);
      entry.resolve(voice);
    });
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

  /** Its sound froze or didn't come: the rest of the line in words only, at reading pace, from the next word on. */
  function goQuiet(p: Playing) {
    if (p.audio) release(p.audio);
    if (p.ahead) release(p.ahead);
    p.audio = p.ahead = null;
    p.waiting = false;
    p.begun = true;
    p.voice = silentVoice(p.line.text);
    p.clip = 0;
    p.began = performance.now();
    p.offset = Math.max(0, state.word + 1) * READ_S;
    set({ speaking: false });
  }

  function update(p: Playing) {
    if (now !== p || !p.voice || p.waiting) return;
    if (p.audio && !p.audio.paused && p.stall.stalled(p.audio.currentTime, performance.now())) {
      p.entry.timing.stalled ??= performance.now();
      goQuiet(p);
    }
    const clip = p.voice.clips[p.clip];
    const t = p.audio ? p.audio.currentTime : ((performance.now() - p.began) / 1000) * rate + p.offset;
    const at = wordAt(clip.words, t);
    // Never back: the real times of the words may come while he's saying them, and be a little later than the first ones.
    const word = Math.max(state.word, at < 0 ? clip.from - 1 : clip.from + at);
    set({ word });
    if (word > p.told) {
      p.told = word;
      p.on.word(word, leftOf(p, t));
    }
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
      const p: Playing = { stall: watchStall(), line, entry, voice: null, clip: -1, waiting: false, by: performance.now() + WAIT_MS, begun: false, audio: null, ahead: null, began: 0, offset: 0, timer: null, on, told: from - 1 };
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
      if (p.begun) last = { text: p.line.text, at: performance.now() };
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
        entry.abort.abort();
        dropVoice(entry.voice);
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
      for (const e of entries.values()) {
        e.abort.abort();
        dropVoice(e.voice);
      }
      entries.clear();
    },
  };
}
