// The turn player of a board (docs/design/board.md, "The board follows his voice" and "Talking over him"). Items come far
// faster than he can say them, so they're played in order. A `say` is spoken. What he puts on the board right after it
// (writing, a widget, moving or taking a thing away) is put up while he says it, one thing after another, started so that
// the last is done about as he finishes the line: he talks while he writes. Anything else (the buttons: return, layout,
// save, focus) and the next line wait until the line before them has been spoken. When the student talks over him, his
// voice stops at once, what he hadn't said yet is dropped, and everything else of that turn lands at once, in order.
//
// Nothing here knows about React, sound or the network: the voice, the board and the timers are handed in, so the tests drive
// it with a voice of their own.
import { sentenceStart, tokensOf } from "../lesson/timing";
import { BOARD_COLUMNS, BOARD_WIDTH_PX, type StreamItem } from "../board/types";
import type { Face } from "../types";

/** Where the voice of a line comes from: a line he said on the board, or the sentence of the step that opened it. */
export type LineSource = { board: string; sayId: string } | { session: string; lessonId: string; stepId: string };

/** A line he says. */
export interface Line {
  /** For captions and the voice's own bookkeeping: unique among the lines of a board. */
  key: string;
  /** The board's id for it ("t3.2"), which `heard` is about. null: the step's sentence, which isn't the board's. */
  sayId: string | null;
  text: string;
  /** The thing on the board he points at while he says it. */
  at: string | null;
  face: Face;
  source: LineSource;
}

/** What says his lines out loud. The page's one plays sound; the tests' one is driven by hand. */
export interface PlayerVoice {
  /** This line will be said soon: get its voice ready. Called in the order lines come, so the first line is asked for first. */
  want(line: Line): void;
  /**
   * Says the line from word `from` (counted in the whole line). `word` is told each word as it begins, with the seconds of
   * the line still to say from then on at the speed he talks (null if it can't tell); `end` once all of it is said. When
   * there's no sound for it, the voice says it in words only, at reading pace, and still calls both.
   */
  say(line: Line, from: number, on: { word: (n: number, left: number | null) => void; end: () => void }): void;
  /** Stops at once (play mode's fade). Nothing is called back after this for the line that was playing. */
  stop(): void;
}

export interface PlayerDeps {
  voice: PlayerVoice;
  /** Carries out an item that isn't spoken: writes it on the board, moves or removes a thing, presses one of the buttons. */
  carry: (item: StreamItem) => void;
  /** How much of one of the board's lines they heard: a number of words, or all of it. */
  heard: (sayId: string, words: number | "all") => void;
  /** Whether a widget on the board has said ready or failed. A line right after a widget waits for it (WIDGET_WAIT_MS). */
  isSettled?: (id: string) => boolean;
  setTimeout?: (f: () => void, ms: number) => unknown;
  clearTimeout?: (timer: unknown) => void;
}

/**
 * idle:     nothing more is coming from him: it's the student's move.
 * saying:   he's on a line (its voice may still be on its way).
 * waiting:  his voice has reached everything that has come, and the turn is still being written. He's thinking.
 * building: the next line is about the widget just put up, which isn't ready yet.
 * held:     the student paused him, or did something that stops his voice. He goes on when they let him.
 */
export type Doing = "idle" | "saying" | "waiting" | "building" | "held";

export interface PlayerState {
  doing: Doing;
  /** The line he's on, or the last one he said. */
  line: Line | null;
  /** The word of it he's saying, counted in the whole line. -1 before the first, the number of words once all of it is said. */
  word: number;
}

export interface BoardPlayer {
  getState(): PlayerState;
  subscribe(listener: () => void): () => void;
  /** The sentence of the step that opened the board. It's said before anything of the first turn. */
  intro(line: Line): void;
  /** The server took a turn. Its items come with `item`. */
  accepted(turn: number): void;
  item(item: StreamItem): void;
  /** That turn's stream is over: done, an error, or the connection broke. */
  ended(turn: number): void;
  /** A widget's frame has said ready or failed. */
  settled(id: string): void;
  /** The student did something: his voice stops at once, and nothing more is carried out until `goOn` or `interrupt`. */
  hold(): void;
  /** He goes on, at the start of the sentence he was in. */
  goOn(): void;
  /**
   * The student's words go to him as a new turn. What he hadn't said yet is dropped, and the rest of every turn so far lands at
   * once, in order. Returns whether he was cut off, which the new turn says (`cut`).
   */
  interrupt(): boolean;
  /** He still has something of a turn to say or carry out, or a turn is still being written. */
  isBusy(): boolean;
  /** The board is closed. */
  stop(): void;
}

/** The line after a widget is the one that says "try it", so it waits until there is something to try, but not longer than this. */
export const WIDGET_WAIT_MS = 3000;

/* ---------- how long putting a thing up takes ---------- */

// As components/board/writeIn.ts writes text in: line by line at SPEED board pixels a second behind a SOFT pen edge, a PAUSE
// between lines, never longer than LONGEST. The lines aren't laid out yet when this is needed, so they're counted from the
// text, the width of its place and the size of its kind's type (board.css); a glyph is about this much of the type's size.
const WRITE = { SPEED: 1900, SOFT: 36, PAUSE: 0.07, LONGEST: 2.4, PADDING: 28, GLYPH: 0.55 };
const TYPE_PX = { heading: 44, text: 28, note: 24, formula: 34 } as const;
/** A widget or a thing taken away fades, a moved thing glides: about this long. */
const FADE_S = 0.45;

/** The things put up while he says the line before them. Everything else waits until he has said it. */
const PUT_UP: ReadonlySet<StreamItem["type"]> = new Set(["write", "widget", "job", "move", "size", "remove"]);

/** About how long the board takes to put this up, in seconds. */
export function putUpSeconds(item: StreamItem): number {
  if (item.type !== "write") return FADE_S;
  // What shows of the text: no ** marks or $ signs, a maths command about one glyph.
  const glyphs = item.text.replace(/\*\*/g, "").replace(/\\[a-zA-Z]+/g, "x").replace(/[$\\{}^_]/g, "").length;
  const width = Math.max(1, (item.place.w * BOARD_WIDTH_PX) / BOARD_COLUMNS - WRITE.PADDING);
  const ink = glyphs * TYPE_PX[item.kind] * WRITE.GLYPH;
  const lines = Math.max(1, Math.ceil(ink / width));
  return Math.min(WRITE.LONGEST, (ink + lines * WRITE.SOFT) / WRITE.SPEED + lines * WRITE.PAUSE);
}

type Entry = ({ kind: "say"; line: Line } | { kind: "do"; item: StreamItem; done?: boolean }) & { seq: number };
interface Turn {
  n: number;
  /** In the order of the turn (seq). */
  entries: Entry[];
  /** The first entry not carried out yet. */
  next: number;
  ended: boolean;
  /** The student talked over this turn: what's left lands at once and its lines are dropped. */
  cut: boolean;
}

/** A line of the board as the player says it. */
export function lineOf(item: Extract<StreamItem, { type: "say" }>, boardId: string): Line {
  const sayId = item.sayId ?? `t${item.turn}.${item.seq}`;
  return { key: `board ${sayId}`, sayId, text: item.text, at: item.at, face: item.face, source: { board: boardId, sayId } };
}

export function createBoardPlayer(boardId: string, deps: PlayerDeps): BoardPlayer {
  const { voice, carry } = deps;
  const later = deps.setTimeout ?? ((f, ms) => setTimeout(f, ms));
  const cancel = deps.clearTimeout ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let state: PlayerState = { doing: "idle", line: null, word: -1 };
  const listeners = new Set<() => void>();
  const set = (changes: Partial<PlayerState>) => {
    const next = { ...state, ...changes };
    if (next.doing === state.doing && next.line === state.line && next.word === state.word) return;
    state = next;
    for (const l of listeners) l();
  };

  /** Oldest first. Turn 0 is the step's sentence. */
  const turns: Turn[] = [];
  /** The last turn that's over and gone from `turns`. */
  let over = -1;
  let stopped = false;
  let held = false;
  /** The line being said. */
  let now: { turn: Turn; line: Line } | null = null;
  /** The line he was stopped in by `hold`, and the word: he goes on from the start of that sentence. */
  let paused: { turn: Turn; line: Line; word: number } | null = null;
  /** The furthest word of each line they heard begin, and the lines whose hearing has been told. */
  const reached = new Map<string, number>();
  const told = new Set<string>();
  /** The widget the next line waits for. */
  let gate: { id: string; timer: unknown; passed: boolean } | null = null;

  function tell(line: Line, words: number | "all") {
    if (!line.sayId || told.has(line.key)) return;
    told.add(line.key);
    deps.heard(line.sayId, words);
  }
  const heardSoFar = (line: Line) => (reached.get(line.key) ?? -1) + 1;

  function turnOf(n: number): Turn {
    let t = turns.find((x) => x.n === n);
    if (!t) {
      t = { n, entries: [], next: 0, ended: false, cut: false };
      turns.push(t);
      turns.sort((a, b) => a.n - b.n);
    }
    return t;
  }

  function clearGate() {
    if (gate) cancel(gate.timer);
    gate = null;
  }

  const put = (e: Extract<Entry, { kind: "do" }>) => {
    if (e.done) return;
    e.done = true;
    carry(e.item);
  };

  /**
   * While he says the line at `at` in the turn: the things after it are put up one after another, each once the time left in
   * the line is no more than what is still to be put up, so the last is done as he finishes. If the voice can't tell the time
   * left, all of them at half the line.
   */
  function putUpDuring(turn: Turn, at: number, line: Line, word: number, left: number | null) {
    const todo: Extract<Entry, { kind: "do" }>[] = [];
    for (let i = at + 1; i < turn.entries.length; i++) {
      const e = turn.entries[i];
      if (e.kind === "say" || !PUT_UP.has(e.item.type)) break;
      if (!e.done) todo.push(e);
    }
    if (!todo.length) return;
    if (left == null) {
      if (word + 1 >= tokensOf(line.text).length / 2) todo.forEach(put);
      return;
    }
    let need = todo.reduce((sum, e) => sum + putUpSeconds(e.item), 0);
    for (const e of todo) {
      if (left > need) return;
      put(e);
      need -= putUpSeconds(e.item);
    }
  }

  function begin(turn: Turn, line: Line) {
    const from = paused?.line === line ? sentenceStart(line.text, Math.max(0, paused.word)) : 0;
    paused = null;
    const mine = { turn, line };
    now = mine;
    const at = turn.next;
    set({ doing: "saying", line, word: from - 1 });
    voice.say(line, from, {
      word: (n, left) => {
        if (now !== mine) return;
        reached.set(line.key, Math.max(reached.get(line.key) ?? -1, n));
        set({ word: n });
        putUpDuring(turn, at, line, n, left);
      },
      end: () => {
        if (now !== mine) return;
        now = null;
        turn.next++;
        tell(line, "all");
        set({ word: tokensOf(line.text).length });
        pump();
      },
    });
  }

  /** Carries the turns forward as far as they can go now. */
  function pump() {
    if (stopped) return;
    for (;;) {
      const t = turns[0];
      if (!t) return set({ doing: held ? "held" : "idle" });
      if (t.cut) {
        while (t.next < t.entries.length) {
          const e = t.entries[t.next++];
          if (e.kind === "say") tell(e.line, heardSoFar(e.line));
          else put(e);
        }
        // What's still being written lands as it comes, before anything of a later turn.
        if (!t.ended) return set({ doing: "waiting" });
        over = turns.shift()!.n;
        continue;
      }
      if (held) return set({ doing: "held" });
      if (now) return;
      if (t.next >= t.entries.length) {
        if (!t.ended) return set({ doing: "waiting" });
        over = turns.shift()!.n;
        continue;
      }
      const e = t.entries[t.next];
      if (e.kind === "do") {
        t.next++;
        put(e);
        continue;
      }
      // "Try it" waits until there is something to try.
      const before = t.entries[t.next - 1];
      const widget = before?.kind === "do" && before.item.type === "widget" ? before.item.id : null;
      if (widget && !(deps.isSettled?.(widget) ?? true)) {
        if (gate?.id !== widget) {
          clearGate();
          const mine = { id: widget, passed: false, timer: null as unknown };
          mine.timer = later(() => { if (gate === mine) { mine.passed = true; pump(); } }, WIDGET_WAIT_MS);
          gate = mine;
        }
        if (!gate!.passed) return set({ doing: "building" });
      }
      clearGate();
      return begin(t, e.line);
    }
  }

  const isBusy = () => !!now || !!paused || turns.some((t) => !t.ended || t.next < t.entries.length);

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    intro(line) {
      const t = turnOf(0);
      if (t.entries.length) return;
      t.entries.push({ kind: "say", line, seq: 0 });
      t.ended = true;
      voice.want(line);
      pump();
    },
    accepted(turn) {
      if (stopped || turn <= over) return;
      turnOf(turn);
      pump();
    },
    item(item) {
      if (stopped) return;
      const t = turns.find((x) => x.n === item.turn) ?? (item.turn > over ? turnOf(item.turn) : null);
      // A turn that's over already: whatever of it was missed is on the server, and comes with the board next time.
      if (!t || t.ended) return;
      const entry: Entry = item.type === "say" ? { kind: "say", line: lineOf(item, boardId), seq: item.seq } : { kind: "do", item, seq: item.seq };
      const at = t.entries.findIndex((x) => x.seq > item.seq);
      if (at < 0) t.entries.push(entry);
      else t.entries.splice(Math.max(at, t.next), 0, entry);
      // The voice is asked for the moment the line is here, unless it will never be said.
      if (entry.kind === "say" && !t.cut) voice.want(entry.line);
      pump();
    },
    ended(turn) {
      const t = turns.find((x) => x.n === turn);
      if (!t || t.ended) return;
      t.ended = true;
      pump();
    },
    settled(id) {
      if (gate?.id === id) {
        clearGate();
        pump();
      }
    },

    hold() {
      if (held || stopped) return;
      held = true;
      if (now) {
        paused = { turn: now.turn, line: now.line, word: state.word };
        now = null;
        voice.stop();
      }
      pump();
    },
    goOn() {
      if (!held || stopped) return;
      held = false;
      pump();
    },
    interrupt() {
      if (stopped) return false;
      const busy = isBusy();
      const cutIn = now ?? paused;
      if (now) voice.stop();
      now = null;
      paused = null;
      held = false;
      clearGate();
      // The line he was in is over at the word they heard. Everything after it lands at once.
      if (cutIn) {
        tell(cutIn.line, heardSoFar(cutIn.line));
        cutIn.turn.next++;
      }
      for (const t of turns) t.cut = true;
      pump();
      return busy;
    },
    isBusy,
    stop() {
      if (now) voice.stop();
      now = null;
      paused = null;
      stopped = true;
      clearGate();
      turns.length = 0;
      set({ doing: "idle" });
    },
  };
}
