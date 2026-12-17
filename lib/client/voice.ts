// The microphone, and the words that come back for it. The sound goes to our own server in pieces of a tenth of a second
// (app/api/voice), which passes it on. A piece waits here until the server has it, so what's said before the connection is
// there, or while a broken one is made again, isn't lost.
import type { VoiceEvent } from "@/lib/types";
import { postForEvents } from "./ask-stream";

const RATE = 16_000;
const PIECE = RATE / 10;
/** Pieces in one request. */
const MOST = 40;
const LONGEST_MS = 11 * 60_000;
/** A connection that breaks is made again. After this long without one, it gives up and says so. */
const PATIENCE_MS = 10_000;
/** Sound has waited this long for the server, so nobody hears it yet. Longer than making a connection again takes. */
const LATE_MS = 2000;
const AGAIN_MS = 1000;
/** An open microphone gives pieces all the time, silence too. None for this long means it's gone. */
const DEAF_MS = 3000;
/** Nobody has said a word for this long, so the microphone doesn't stay open. */
const QUIET_MS = 5 * 60_000;
const STEP_MS = 500;
/** People let go of the key on their last word. */
const TAIL_MS = 200;

export interface VoiceOptions {
  courseId: string | null;
  /** Every sentence that begins here is also "done" here, whatever happens to the connection. */
  onWords: (words: Extract<VoiceEvent, { type: "words" }>) => void;
  /** How loud it is right now, from 0 to 1, ten times a second. The first one means that the microphone is open. */
  onLevel: (level: number) => void;
  /** The sound isn't getting to the server right now. It's kept, and heard once it does. */
  onLate?: (late: boolean) => void;
  /** Once, however it ended. */
  onEnd: (why: "stopped" | "quiet" | "noMicrophone" | "failed") => void;
}
export interface Voice {
  /** The last words still come after this. */
  stop(): void;
}

/** Runs in the browser's audio thread: 16-bit samples, a tenth of a second at a time. */
const COLLECT = `registerProcessor("collect", class extends AudioWorkletProcessor {
  piece = new Int16Array(${PIECE}); n = 0;
  process([[samples]]) {
    for (const x of samples ?? []) {
      this.piece[this.n++] = Math.max(-1, Math.min(1, x)) * 32767;
      if (this.n === ${PIECE}) { this.port.postMessage(this.piece.buffer, [this.piece.buffer]); this.piece = new Int16Array(${PIECE}); this.n = 0; }
    }
    return true;
  }
});`;

/** Returns what closes it. Throws when there is none, or when it isn't allowed. */
async function openMicrophone(onPiece: (sound: ArrayBuffer) => void, onGone: () => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  // Without a place to play sound: else its clock is the loudspeaker's, and when that one hangs, so does our listening.
  const audio = new AudioContext({ sampleRate: RATE, sinkId: { type: "none" } } as AudioContextOptions);
  const close = () => {
    for (const track of stream.getTracks()) track.stop();
    void audio.close().catch(() => {});
  };
  try {
    // Unplugged, or no longer allowed. Our own stop() doesn't come here.
    for (const track of stream.getTracks()) track.onended = onGone;
    const code = URL.createObjectURL(new Blob([COLLECT], { type: "text/javascript" }));
    await audio.audioWorklet.addModule(code);
    URL.revokeObjectURL(code);
    const collect = new AudioWorkletNode(audio, "collect", { numberOfOutputs: 0 });
    collect.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => onPiece(data);
    audio.createMediaStreamSource(stream).connect(collect);
    return close;
  } catch (e) {
    close();
    throw e;
  }
}

const loudness = (samples: Int16Array) => Math.min(1, Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) / 4000);

export function startVoice({ courseId, onWords, onLevel, onLate, onEnd }: VoiceOptions, microphone = openMicrophone): Voice {
  const waiting: ArrayBuffer[] = [];
  let line = new AbortController();
  let id: string | null = null;
  let worked = false;
  let sending = false;
  let stopping = false;
  let stopped = false;
  let ended = false;
  /** The sentence that isn't over yet. */
  let sentence = "";
  let closeMic = () => {};
  let micOpen = false;
  let late = false;
  /** How long ago the last piece came, the server last took one, and there last were words, since the microphone is open. */
  const ago = { piece: 0, taken: 0, words: 0 };

  function finishSentence() {
    const text = sentence;
    sentence = "";
    if (text) onWords({ type: "words", text, stage: "done" });
  }
  function end(why: Parameters<VoiceOptions["onEnd"]>[0]) {
    if (ended) return;
    ended = true;
    clearInterval(watch);
    closeMic();
    line.abort();
    finishSentence();
    onEnd(why);
  }
  /** One request at a time, so the pieces arrive in order. While one is on its way, the next ones join up. */
  async function pass() {
    if (sending) return;
    sending = true;
    while (id && waiting.length && !ended) {
      const [to, over] = [id, line];
      const some = waiting.slice(0, MOST);
      const res = await fetch(`/api/voice/${to}`, { method: "POST", body: await new Blob(some).arrayBuffer(), signal: over.signal }).catch(() => null);
      if (res?.ok) {
        waiting.splice(0, some.length);
        ago.taken = 0;
      } else {
        // Nobody is listening there any more. The pieces stay for the next connection.
        over.abort();
        if (id === to) id = null;
      }
    }
    sending = false;
    if (stopped && id && !ended) void fetch(`/api/voice/${id}`, { method: "DELETE" }).catch(() => {});
  }

  const mic = microphone((sound) => {
    if (stopped || ended) return;
    micOpen = true;
    ago.piece = 0;
    if (!stopping) onLevel(loudness(new Int16Array(sound)));
    waiting.push(sound);
    void pass();
  }, () => end("noMicrophone")).then((close) => {
    if (stopped || ended) return close();
    closeMic = close;
    micOpen = true;
  }, () => end("noMicrophone"));

  // Counted in short steps, so that time in which this page was busy or asleep doesn't count against anyone.
  const watch = setInterval(() => {
    if (!micOpen) return;
    for (const what of ["piece", "taken", "words"] as const) ago[what] += STEP_MS;
    if ((waiting.length || stopped) && ago.taken > PATIENCE_MS) end(waiting.length ? "failed" : "stopped");
    else if (!stopped && ago.piece > DEAF_MS) end("noMicrophone");
    else if (ago.words > QUIET_MS) end("quiet");
    else if (late !== (waiting.length > 0 && ago.taken > LATE_MS)) onLate?.(late = !late);
  }, STEP_MS);

  void (async () => {
    while (!ended) {
      line = new AbortController();
      await postForEvents("/api/voice", { courseId }, {
        signal: line.signal, silenceMs: LONGEST_MS,
        onMessage: ({ data }) => {
          const e = JSON.parse(data) as VoiceEvent;
          if (e.type === "open") {
            id = e.id;
            worked = true;
            void pass();
          } else if (e.type === "words") {
            sentence = e.stage === "done" ? "" : e.text;
            ago.words = 0;
            onWords(e);
          }
          return e.type === "failed";
        },
      }).catch(() => {});
      line.abort();
      id = null;
      // The next connection knows nothing of this sentence, so what there is of it counts.
      finishSentence();
      if (stopped && !waiting.length) return end("stopped");
      if (!worked) return end("failed");
      await Promise.all([mic, new Promise((again) => setTimeout(again, AGAIN_MS))]);
    }
  })();

  return {
    stop() {
      if (stopping) return;
      stopping = true;
      setTimeout(() => {
        stopped = true;
        closeMic();
        void pass();
      }, TAIL_MS);
    },
  };
}
