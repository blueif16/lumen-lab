// Talking to the companion: one key, and what's heard becomes a question like any other.
import { startVoice, type Voice } from "./voice";
import { WHOLE_SLIDE, type SessionStore } from "./session-store";

export interface TalkState {
  /** It's listening. */
  on: boolean;
  /** How loud it is, from 0 to 1. */
  level: number;
  /** The sentence so far. */
  words: string;
  /** It's probably over, so the companion is thinking about it. */
  over: boolean;
  problem: "noMicrophone" | "failed" | null;
}
export const SILENT: TalkState = { on: false, level: 0, words: "", over: false, problem: null };

export interface Talk {
  getState(): TalkState;
  subscribe(listener: () => void): () => void;
  /** The key goes down: it listens, or stops listening. */
  down(): void;
  /** The key comes up. After a long press it stops listening, after a short one it goes on. */
  up(): void;
  stop(): void;
}

/** Held longer than this, the key is for holding. */
const HOLD_MS = 350;

export function createTalk(store: SessionStore): Talk {
  let state = SILENT;
  let voice: Voice | null = null;
  let pressed = 0;
  const listeners = new Set<() => void>();
  const set = (changes: Partial<TalkState>) => {
    state = { ...state, ...changes };
    for (const l of listeners) l();
  };
  function start() {
    pressed = performance.now();
    set({ ...SILENT, on: true });
    const mine = startVoice({
      courseId: store.getState().info?.courseId ?? null,
      onLevel: (level) => set({ level }),
      onWords: ({ text, stage }) => {
        if (stage !== "done") return set({ words: text, over: stage === "maybe" });
        set({ words: "", over: false });
        const nodeId = store.getState().currentId;
        if (nodeId) store.ask({ nodeId, selection: WHOLE_SLIDE, preset: null, question: text, source: "voice" });
      },
      onEnd: (why) => {
        if (voice === mine) voice = null;
        if (!voice) set({ ...SILENT, problem: why === "stopped" ? null : why });
      },
    });
    voice = mine;
  }
  function stop() {
    voice?.stop();
    voice = null;
    set({ on: false, level: 0 });
  }
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    down: () => (voice ? stop() : start()),
    up: () => { if (voice && performance.now() - pressed > HOLD_MS) stop(); },
    stop,
  };
}
