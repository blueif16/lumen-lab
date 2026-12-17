// The microphone, and the words that come back for it. The sound goes to our own server in pieces of a tenth of a second
// (app/api/voice), which passes it on. The first pieces wait here until the server listens, so the first words aren't lost.
import type { VoiceEvent } from "@/lib/types";
import { postForEvents } from "./ask-stream";

const RATE = 16_000;
const PIECE = RATE / 10;
const LONGEST_MS = 11 * 60_000;

export interface VoiceOptions {
  courseId: string | null;
  onWords: (words: Extract<VoiceEvent, { type: "words" }>) => void;
  /** How loud it is right now, from 0 to 1, ten times a second. */
  onLevel: (level: number) => void;
  /** Once, however it ended. */
  onEnd: (why: "stopped" | "noMicrophone" | "failed") => void;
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

export function startVoice({ courseId, onWords, onLevel, onEnd }: VoiceOptions): Voice {
  const waiting: ArrayBuffer[] = [];
  const abort = new AbortController();
  let id: string | null = null;
  let sending = false;
  let stopped = false;
  let ended = false;
  let closeMic = () => {};

  const end = (why: Parameters<VoiceOptions["onEnd"]>[0]) => {
    if (ended) return;
    ended = true;
    closeMic();
    abort.abort();
    onEnd(why);
  };
  /** One request at a time, so the pieces arrive in order. While one is on its way, the next ones join up. */
  async function pass() {
    if (sending || !id || ended) return;
    sending = true;
    while (waiting.length && !ended) {
      const sound = await new Blob(waiting.splice(0, 40)).arrayBuffer();
      const res = await fetch(`/api/voice/${id}`, { method: "POST", body: sound }).catch(() => null);
      if (!res?.ok) break;
    }
    sending = false;
    if (stopped && !ended) void fetch(`/api/voice/${id}`, { method: "DELETE" }).catch(() => {});
  }

  void (async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      return end("noMicrophone");
    }
    const audio = new AudioContext({ sampleRate: RATE });
    closeMic = () => {
      for (const track of stream.getTracks()) track.stop();
      void audio.close().catch(() => {});
      closeMic = () => {};
    };
    if (stopped || ended) return end("stopped");
    const code = URL.createObjectURL(new Blob([COLLECT], { type: "text/javascript" }));
    await audio.audioWorklet.addModule(code);
    URL.revokeObjectURL(code);
    if (stopped || ended) return end("stopped");
    const collect = new AudioWorkletNode(audio, "collect", { numberOfOutputs: 0 });
    collect.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      if (stopped) return;
      const samples = new Int16Array(data);
      onLevel(Math.min(1, Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) / 4000));
      waiting.push(data);
      void pass();
    };
    audio.createMediaStreamSource(stream).connect(collect);
  })().catch(() => end("failed"));

  void postForEvents("/api/voice", { courseId }, {
    signal: abort.signal, silenceMs: LONGEST_MS,
    onMessage: ({ data }) => {
      const e = JSON.parse(data) as VoiceEvent;
      if (e.type === "open") {
        id = e.id;
        void pass();
      } else if (e.type === "words") onWords(e);
      else end("failed");
      return e.type === "failed";
    },
  }).then(({ status }) => end(status === 200 ? "stopped" : "failed"), () => end("failed"));

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      closeMic();
      onLevel(0);
      void pass();
    },
  };
}
