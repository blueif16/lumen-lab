// Talking to the companion: one key, and every sentence becomes a question like any other (store.ask), or one of the few
// commands that need no model (spoken.ts). How the answer comes back is the same as for a typed one.
import type { FrameSelection, Selection, VoiceEvent } from "@/lib/types";
import { drawingOf } from "../ink";
import { currentStep, isLeading, lineKey, lineNow, readingMs } from "../lesson/loop";
import { isEcho } from "../lesson/timing";
import { WHOLE_SLIDE, type SessionStore } from "./session-store";
import { answerIn, commandIn, plain } from "./spoken";
import { nextId, prevId } from "./tree";
import { startVoice, type Voice, type VoiceOptions } from "./voice";

export interface TalkState {
  /** It's listening: the microphone is open. */
  on: boolean;
  /** The key was pressed, and the microphone isn't open yet. The browser may be asking whether it may. */
  starting: boolean;
  /** How loud it is, from 0 to 1. */
  level: number;
  /** The sentence so far. */
  words: string;
  /** It's probably over, so the companion is thinking about it. */
  over: boolean;
  /** The microphone is open, but what they say doesn't get to the server right now. It's kept for when it does. */
  late: boolean;
  /** Why it stopped listening by itself. Gone with the next press. PROBLEM has the words for it. */
  problem: "noMicrophone" | "failed" | "quiet" | "usedUp" | null;
  /** usedUp: why nothing more is listened to for now, and until when, as our server says it. */
  usedUp: string | null;
}
export const SILENT: TalkState = { on: false, starting: false, level: 0, words: "", over: false, late: false, problem: null, usedUp: null };

// COPY:
export const PROBLEM: Record<Exclude<NonNullable<TalkState["problem"]>, "usedUp">, string> = {
  noMicrophone: "I can't get any sound from your microphone. Check that it's connected and that the browser may use it here, then press V again.",
  failed: "I lost the connection, so I can't hear you right now. Press V to try again.",
  quiet: "I haven't heard anything for five minutes, so I stopped listening. Press V when you want to talk.",
};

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
/** While it's held: how often we look whether the window is still the one in use. Its coming up isn't heard from another one. */
const LOOK_MS = 250;
/** Nobody has read an answer yet that came up this short a time ago. */
const UNREAD_MS = 2000;

/** One sentence, from its first word until it's surely over. */
interface Sentence {
  /** The question it goes on with, after a pause. */
  before: string;
  /** They talked over him: he hadn't finished his step. */
  cut: boolean;
  /** What it's about, once that's known. `seen`: the picture of the spot, which is made once. */
  spot: { nodeId: string; selection: Selection; seen?: Promise<Partial<Selection>> } | null;
  /** Sent already, when it was probably over. */
  asked: { question: string; key: string } | null;
}

/** The part of the store that talking needs. */
export type TalkStore = Pick<SessionStore, "getState" | "subscribe" | "dispatch" | "teach" | "ask" | "pick" | "frame" | "look">;

/**
 * `saying`: what he's saying out loud right now, or said a moment ago, in Play. The microphone may hear that from the speakers,
 * and those words aren't the student's.
 */
export function createTalk(store: TalkStore, listen: (options: VoiceOptions) => Voice = startVoice, saying: () => string | null = () => null): Talk {
  const page = globalThis.document as Document | undefined; // there is none in the tests
  let state = SILENT;
  let voice: Voice | null = null;
  /** They want to be heard. While the page is hidden it doesn't listen, and goes on when they're back. */
  let wanted = false;
  let held: { since: number; look: ReturnType<typeof setInterval> } | null = null;
  const listeners = new Set<() => void>();
  const set = (changes: Partial<TalkState>) => {
    state = { ...state, ...changes };
    for (const l of listeners) l();
  };

  /* what they say */

  let step = { id: "", since: 0 };
  /** When he last stopped thinking about a question: his answer began, or nothing came of it. */
  const thought = { asking: false, at: 0 };
  store.subscribe(() => {
    const { loop } = store.getState();
    const id = currentStep(loop)?.id ?? "";
    if (id !== step.id) step = { id, since: Date.now() };
    if (thought.asking && !loop.asking) thought.at = Date.now();
    thought.asking = loop.asking;
  });
  const isExplaining = () => {
    const { loop } = store.getState();
    // In Play he was cut off when his voice stopped in the middle of the line.
    if (loop.play) {
      const line = lineNow(loop);
      return !!line && typeof loop.voiced[lineKey(line)] === "number";
    }
    const now = currentStep(loop);
    return !!now && Date.now() - step.since < readingMs(now.say);
  };
  /** In Play the key stopped him, and since then they haven't said anything: closing the microphone lets him go on. */
  let cutOff = false;

  /** What they have picked, or drawn on the slide so far. */
  function spotNow(): Sentence["spot"] {
    const { popover, pen, currentId } = store.getState();
    if (popover) return popover;
    return currentId && pen?.length ? { nodeId: currentId, selection: drawingOf(pen) } : null;
  }

  /** The last one that was asked. */
  let last: Sentence | null = null;
  /**
   * People pause in the middle of a sentence, longer than any end of a sentence can wait. So while he's only thinking about
   * the last one, or has only just begun to answer, more words belong to it, and both are asked together.
   */
  function unanswered(): string | null {
    const { loop, asks, currentId } = store.getState();
    if (!last?.asked || asks.at(-1)?.key !== last.asked.key || last.spot?.nodeId !== currentId) return null;
    return loop.asking || Date.now() - thought.at < UNREAD_MS ? last.asked.question : null;
  }

  function ask(sentence: Sentence, words: string) {
    const nodeId = sentence.spot?.nodeId ?? store.getState().currentId;
    const question = `${sentence.before} ${words}`.trim().slice(0, 2000);
    if (!nodeId || (sentence.asked && plain(sentence.asked.question) === plain(question))) return;
    const spot = sentence.spot ??= { nodeId, selection: WHOLE_SLIDE };
    const { selection } = spot;
    const frame = selection.kind === "drawing" || (selection as FrameSelection).visual ? store.frame(nodeId) : null;
    if (frame) spot.seen ??= store.look(nodeId, selection, frame);
    const key = store.ask({ nodeId, selection, preset: null, question, source: "voice", ...(sentence.cut && { cut: true }) }, sentence.asked?.key, spot.seen);
    sentence.asked = { question, key };
    last = sentence;
  }

  /** What to do for a sentence that is a command, or one of the answers to choose from. null: it's a question. */
  function commandHere(words: string): (() => void) | null {
    const { loop, nodes, news, currentId } = store.getState();
    const act = currentStep(loop)?.act;
    // One of the answers he gives to pick from, or one of the things he offers to say: as if it had been pressed.
    if (act?.type === "choose" && loop.reply !== "right") {
      const option = answerIn(words, act.options.map((o) => o.label));
      if (option >= 0) return () => store.teach({ type: "choose", option });
    }
    if (act?.type === "offer") {
      const option = answerIn(words, act.options.map((o) => o.label));
      if (option >= 0) return () => store.pick(act.options[option]);
    }
    const command = commandIn(words);
    // He has just asked them something, so "go back" may be what they answer.
    const hasAsked = act?.type === "reply" || (act?.type === "choose" && loop.reply !== "right");
    if (hasAsked && command !== "stop" && command !== "next") return null;
    const move = (to: "next" | "back") => () => {
      if (isLeading(loop)) return store.teach({ type: to });
      const id = currentId && (to === "next" ? nextId : prevId)(nodes, currentId);
      if (id) store.dispatch({ type: "goto", nodeId: id });
    };
    switch (command) {
      case "next": return move("next");
      case "back": return move("back");
      // In the middle of the lesson there's no place to return to. After "stop", it means "go on": in Play, with what he was saying.
      case "resume":
        if (loop.home) return () => store.teach({ type: "resume" });
        return loop.play && loop.paused && currentStep(loop) ? () => store.teach({ type: "hold", on: false }) : move("next");
      case "stop": return () => {}; // he stopped at the first word
      case "open": {
        const made = act?.type === "make" ? act.nodeId : news.findLast((n) => n.kind === "slides" && n.state !== "read")?.slides[0];
        return made ? () => store.dispatch({ type: "goto", nodeId: made, teach: true }) : null;
      }
      case null: return null;
    }
  }

  function begin(): Sentence {
    const before = unanswered();
    return before !== null && last ? { ...last, before } : { before: "", cut: isExplaining(), spot: null, asked: null };
  }
  /** null: it's over. */
  function hear(current: Sentence | null, { text, stage }: Extract<VoiceEvent, { type: "words" }>): Sentence | null {
    // His own voice, heard from the speakers. Words of the student's own make it theirs.
    const his = saying();
    if (his && isEcho(text, his)) return stage === "done" ? null : current;
    cutOff = false;
    const sentence = current ?? begin();
    // He lets them speak. Also when they go on after he has begun to answer.
    if (!current || stage === "hearing") store.teach({ type: "touched", onSlide: false });
    // Asking closes the question box. A sentence that goes on after that is still about the same thing.
    sentence.spot = spotNow() ?? sentence.spot;
    if (stage === "hearing") return sentence;
    const command = commandHere(text);
    if (!command) ask(sentence, text);
    // This can't be taken back if the sentence goes on, so it waits until it's surely over.
    else if (stage === "done") command();
    return stage === "done" ? null : sentence;
  }

  /* listening */

  function open() {
    let sentence: Sentence | null = null;
    /** One that was let go still brings its last words, but a newer one has the say over what's shown. */
    const isShown = () => voice === mine || !voice;
    const mine: Voice = listen({
      courseId: store.getState().info?.courseId ?? null,
      onLevel: (level) => { if (voice === mine) set({ on: true, starting: false, level }); },
      onLate: (late) => { if (voice === mine) set({ late }); },
      onWords: (words) => {
        sentence = hear(sentence, words);
        if (isShown()) set({ words: sentence ? `${sentence.before} ${words.text}`.trim() : "", over: words.stage === "maybe" });
      },
      onEnd: (why, usedUp) => {
        if (!isShown()) return;
        if (voice) letGo();
        set({ ...SILENT, problem: why === "stopped" ? null : why, usedUp: usedUp ?? null });
      },
    });
    voice = mine;
    set({ ...SILENT, starting: true });
  }
  function close() {
    const mine = voice;
    voice = null;
    mine?.stop();
    if (mine) set({ on: false, starting: false, level: 0, late: false });
  }
  function onVisible() {
    if (!page?.hidden) { if (!voice) open(); }
    else if (held) stop();
    else close();
  }
  function release() {
    if (held) clearInterval(held.look);
    held = null;
  }
  /** Nobody wants to be heard any more. */
  function letGo() {
    release();
    wanted = false;
    voice = null;
    page?.removeEventListener("visibilitychange", onVisible);
  }
  function stop() {
    close();
    letGo();
    // In Play, the key stopped him. Nothing said and the microphone closed: he goes on.
    const { loop } = store.getState();
    if (cutOff && loop.play && loop.paused && currentStep(loop)) store.teach({ type: "hold", on: false });
    cutOff = false;
  }

  function down() {
    if (wanted) return stop();
    wanted = true;
    // In Play the key itself stops him, before a word is heard.
    const { loop } = store.getState();
    cutOff = loop.play && !loop.paused && !!currentStep(loop);
    if (cutOff) store.teach({ type: "touched", onSlide: false });
    held = { since: performance.now(), look: setInterval(() => { if (page && !page.hasFocus()) stop(); }, LOOK_MS) };
    page?.addEventListener("visibilitychange", onVisible);
    open();
  }
  function up() {
    const long = !!held && performance.now() - held.since > HOLD_MS;
    release();
    if (long) stop();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    down, up, stop,
  };
}
