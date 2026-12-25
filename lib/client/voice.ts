// The microphone, and the words that come back for it. The sound goes straight to Deepgram over a WebSocket, a tenth of a
// second at a time, with a pass from our server for each connection (app/api/voice/token, lib/voice.ts). A piece waits
// here until there is a connection, so what's said before it's there, or while a broken one is made again, isn't lost.
import type { VoiceEvent, VoicePass } from "@/lib/types";
import { notNowWords } from "./ask-stream";

const RATE = 16_000;
const PIECE = RATE / 10;
/**
 * After this, and between two sentences, it connects again. It has to be less than what our server gives a connection
 * (`listening.longestMs` in lib/voice.ts): when the server ends one, what is said until the next one is there is lost.
 */
export const LONGEST_MS = 4 * 60_000;
/** A connection that breaks is made again. After this long without one, it gives up and says so. */
const PATIENCE_MS = 10_000;
/** Sound has waited this long for a connection, so nobody hears it yet. Longer than making a connection again takes. */
const LATE_MS = 2000;
const AGAIN_MS = 1000;
/** An open microphone gives pieces all the time, silence too. None for this long means it's gone. */
const DEAF_MS = 3000;
/** Nobody has said a word for this long, so the microphone doesn't stay open. */
const QUIET_MS = 5 * 60_000;
const STEP_MS = 500;
/** People let go of the key on their last word. */
const TAIL_MS = 200;
/** Sound the connection hasn't sent on yet, in bytes: half a second of it, and the network is too slow for it. */
const BACKLOG = RATE;

export interface VoiceOptions {
  courseId: string | null;
  /** Every sentence that begins here is also "done" here, whatever happens to the connection. */
  onWords: (words: VoiceEvent) => void;
  /** How loud it is right now, from 0 to 1, ten times a second. The first one means that the microphone is open. */
  onLevel: (level: number) => void;
  /** The sound isn't getting to Deepgram right now. It's kept, and heard once it does. */
  onLate?: (late: boolean) => void;
  /** Once, however it ended. usedUp: no more may be spent on them for now, and `words` say so and until when. */
  onEnd: (why: "stopped" | "quiet" | "noMicrophone" | "failed" | "usedUp", words?: string) => void;
}
export interface Voice {
  /** The last words still come after this. */
  stop(): void;
}

/** What Deepgram knows of the sentence: someone is in the middle of one, and of that one, it's probably over. */
export interface Ear { speaking: boolean; over: boolean }
interface Said { type: string; event?: string; transcript?: string; code?: string; description?: string }

/** The sentence so far, from one of Deepgram's messages, if it has one. `ear` keeps what the ones before said. */
export function wordsIn(ear: Ear, m: Said): VoiceEvent | null {
  if (m.type !== "TurnInfo") return null;
  const done = m.event === "EndOfTurn";
  ear.speaking = !done && (ear.speaking || m.event === "StartOfTurn");
  // More updates come after "probably over". Only "TurnResumed" takes that back.
  ear.over = ear.speaking && (m.event === "EagerEndOfTurn" || (ear.over && m.event === "Update"));
  // Before a sentence has begun, its guesses come and go.
  return m.transcript && (ear.speaking || done) ? { type: "words", text: m.transcript, stage: done ? "done" : ear.over ? "maybe" : "hearing" } : null;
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

/** A pass from our server, or null when there's none to be had right now. `usedUp`: none until later, and why (lib/budget.ts). */
async function passFor(courseId: string | null, signal: AbortSignal): Promise<VoicePass | { usedUp: string } | null> {
  const res = await fetch("/api/voice/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ courseId }), signal }).catch(() => null);
  const usedUp = res && await notNowWords(res);
  if (usedUp) return { usedUp };
  return res?.ok ? res.json().catch(() => null) : null;
}

export function startVoice({ courseId, onWords, onLevel, onLate, onEnd }: VoiceOptions, microphone = openMicrophone): Voice {
  const waiting: ArrayBuffer[] = [];
  /** The connection, while it's open. `hushed`: it was asked for the last words, and gets no more sound. */
  let line: { socket: WebSocket; ear: Ear; since: number; hushed: boolean } | null = null;
  /** Gives up the connection that is being made or is open. */
  let leave = () => {};
  let worked = false;
  let stopping = false;
  let stopped = false;
  let ended = false;
  /** The sentence that isn't over yet. */
  let sentence = "";
  let closeMic = () => {};
  let micOpen = false;
  let late = false;
  /** How long ago the last piece came, the sound was last all sent on, and there last were words, since the microphone is open. */
  const ago = { piece: 0, taken: 0, words: 0 };

  function finishSentence() {
    const text = sentence;
    sentence = "";
    if (text) onWords({ type: "words", text, stage: "done" });
  }
  function end(...why: Parameters<VoiceOptions["onEnd"]>) {
    if (ended) return;
    ended = true;
    clearInterval(watch);
    closeMic();
    leave();
    finishSentence();
    onEnd(...why);
  }
  /** Sound is waiting for a connection, or the connection is slow to send it on. */
  const behind = () => waiting.length > 0 || (line?.socket.bufferedAmount ?? 0) > BACKLOG;

  /**
   * Ends the sentence now, lets the last words come, and closes. Also when we know of no sentence: it may be in the sound that
   * Deepgram hasn't got to yet. Without one, this does nothing.
   */
  function hush() {
    if (!line || line.hushed) return;
    line.hushed = true;
    line.socket.send(JSON.stringify({ type: "ForceEndTurn" }));
    line.socket.send(JSON.stringify({ type: "CloseStream" }));
  }
  /** Sends on what's waiting, in order. */
  function pass() {
    if (!line || line.hushed || line.socket.readyState !== WebSocket.OPEN || ended) return;
    for (const sound of waiting.splice(0)) line.socket.send(sound);
    if (!behind()) ago.taken = 0;
    if (stopped) hush();
  }

  /** One connection, from asking our server for a pass until Deepgram closes it. */
  async function connect() {
    const quit = new AbortController();
    let socket: WebSocket | null = null;
    leave = () => {
      quit.abort();
      socket?.close();
    };
    const ticket = await passFor(courseId, quit.signal);
    if (!ticket || ended) return;
    if ("usedUp" in ticket) return end("usedUp", ticket.usedUp);
    await new Promise<void>((closed) => {
      try {
        // A browser can't send headers here, so the pass goes as the protocol, as Deepgram asks.
        socket = new WebSocket(ticket.url, ["bearer", ticket.token]);
      } catch {
        return closed();
      }
      const ws = socket;
      const ear: Ear = { speaking: false, over: false };
      ws.onopen = () => {
        line = { socket: ws, ear, since: Date.now(), hushed: false };
        worked = true;
        pass();
      };
      ws.onmessage = ({ data }) => {
        if (ended || typeof data !== "string") return;
        const m = JSON.parse(data) as Said;
        if (m.type === "Error") {
          console.warn("deepgram:", m.code, m.description);
          return ws.close();
        }
        const words = wordsIn(ear, m);
        if (!words) return;
        sentence = words.stage === "done" ? "" : words.text;
        ago.words = 0;
        onWords(words);
      };
      ws.onclose = () => {
        if (line?.socket === ws) line = null;
        closed();
      };
    });
  }

  const mic = microphone((sound) => {
    if (stopped || ended) return;
    micOpen = true;
    ago.piece = 0;
    if (!stopping) onLevel(loudness(new Int16Array(sound)));
    waiting.push(sound);
    pass();
  }, () => end("noMicrophone")).then((close) => {
    if (stopped || ended) return close();
    closeMic = close;
    micOpen = true;
  }, () => end("noMicrophone"));

  // Counted in short steps, so that time in which this page was busy or asleep doesn't count against anyone.
  const watch = setInterval(() => {
    if (!micOpen) return;
    for (const what of ["piece", "taken", "words"] as const) ago[what] += STEP_MS;
    if (!stopped && !behind()) ago.taken = 0;
    if ((behind() || stopped) && ago.taken > PATIENCE_MS) end(behind() ? "failed" : "stopped");
    else if (!stopped && ago.piece > DEAF_MS) end("noMicrophone");
    else if (ago.words > QUIET_MS) end("quiet");
    else {
      if (line && !line.ear.speaking && Date.now() - line.since > LONGEST_MS) hush();
      if (late !== (behind() && ago.taken > LATE_MS)) onLate?.(late = !late);
    }
  }, STEP_MS);

  void (async () => {
    while (!ended) {
      await connect();
      leave = () => {};
      // The next connection knows nothing of this sentence, so what there is of it counts.
      finishSentence();
      if (ended) return;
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
        pass();
      }, TAIL_MS);
    },
  };
}
