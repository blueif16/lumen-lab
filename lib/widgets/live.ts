// The widgets on a board as the page sees them while they run (docs/design/board.md, step 2, "The widget's state, marks and
// tools"): the latest state of each, kept in memory only; his `set` and `call` passed on to its frame; and the marks that fire.
// Nothing here knows about React or the network. The board store (lib/client/board-store.ts) owns one per board: it sends
// `snapshot()` with every turn, carries his set and call through `command()`, and starts a turn for the marks (createMarkTurns).
// WidgetFrame reaches it through components/widget/channel.ts.
import type { PartRect, StateValue, WidgetEvent, WrittenItem } from "../board/types";

/** What the frame said it has when it was ready. */
export interface Offers { state: string[]; actions: string[]; marks: string[] }
/** What the page passes on to a frame: his tools. */
export type FrameCommand = { type: "set"; values: Record<string, StateValue> } | { type: "call"; action: string };
export interface FramePort { send: (command: FrameCommand) => void }
/** A mark that fired in widget `id`, with its note filled in by the frame. */
export interface FiredMark { id: string; mark: string; note: string }
export type WidgetSnapshot = Record<string, Record<string, StateValue>>;

/** Kept small: he reads this in every turn's message. The widgets changed last come first. */
export const SNAPSHOT_LIMITS = { widgets: 6, values: 12, text: 60, digits: 4 } as const;
/** His tools that come before the frame is ready wait for it, but only so many. */
const MAX_WAITING = 8;

interface Live {
  port: FramePort | null;
  ready: boolean;
  offers: Offers | null;
  values: Record<string, StateValue>;
  parts: Record<string, PartRect>;
  /** When its state last changed: the widget they're using comes first in the snapshot. */
  changed: number;
  waiting: FrameCommand[];
}

export interface WidgetHub {
  /** A frame for widget `id` is there (WidgetFrame). A new frame starts from nothing: the widget may have been written again. */
  attach(id: string, port: FramePort): () => void;
  /** What its frame said: ready (with its offers), failed, state, mark or parts. */
  event(id: string, e: WidgetEvent): void;
  /** His `set` or `call`: to its frame now, or once it's ready. */
  command(item: Extract<WrittenItem, { type: "set" | "call" }>): void;
  /** The state of the widgets `ids` (those on the board now), cut to SNAPSHOT_LIMITS. undefined when there is none. */
  snapshot(ids: readonly string[]): WidgetSnapshot | undefined;
  onMark(listener: (m: FiredMark) => void): () => void;
  /** What it has, its state now and where its parts are, for the page (pointing at "w3.angle"). */
  get(id: string): { offers: Offers | null; values: Record<string, StateValue>; parts: Record<string, PartRect> } | null;
}

const round = (n: number, digits: number) => (Number.isInteger(n) ? n : Number(n.toPrecision(digits)));
const short = (v: StateValue): StateValue =>
  typeof v === "number" ? round(v, SNAPSHOT_LIMITS.digits)
    : typeof v === "string" && v.length > SNAPSHOT_LIMITS.text ? `${v.slice(0, SNAPSHOT_LIMITS.text - 1)}…` : v;

export function createWidgetHub(now: () => number = () => Date.now()): WidgetHub {
  const widgets = new Map<string, Live>();
  const listeners = new Set<(m: FiredMark) => void>();
  const live = (id: string): Live => {
    let w = widgets.get(id);
    if (!w) {
      w = { port: null, ready: false, offers: null, values: {}, parts: {}, changed: 0, waiting: [] };
      widgets.set(id, w);
    }
    return w;
  };

  return {
    attach(id, port) {
      const w = live(id);
      Object.assign(w, { port, ready: false, offers: null, values: {}, parts: {} });
      return () => {
        if (w.port === port) Object.assign(w, { port: null, ready: false });
      };
    },
    event(id, e) {
      const w = live(id);
      switch (e.type) {
        case "ready": {
          w.ready = true;
          w.offers = e.offers ?? null;
          const waiting = w.waiting.splice(0);
          for (const c of waiting) w.port?.send(c);
          return;
        }
        case "failed":
          w.ready = false;
          w.waiting = [];
          return;
        case "state":
          Object.assign(w.values, e.values);
          w.changed = now();
          return;
        case "parts":
          w.parts = e.parts;
          return;
        case "mark":
          for (const l of listeners) l({ id, mark: e.mark, note: e.note });
          return;
        case "touch":
        case "answer": // the page's own (components/board/BoardView.tsx)
          return;
      }
    },
    command(item) {
      const w = live(item.id);
      const c: FrameCommand = item.type === "set" ? { type: "set", values: item.values } : { type: "call", action: item.action };
      if (w.port && w.ready) w.port.send(c);
      else if (w.waiting.length < MAX_WAITING) w.waiting.push(c);
    },
    snapshot(ids) {
      const on = ids
        .map((id) => [id, widgets.get(id)] as const)
        .filter((x): x is readonly [string, Live] => !!x[1]?.ready && Object.keys(x[1].values).length > 0)
        .sort((a, b) => b[1].changed - a[1].changed)
        .slice(0, SNAPSHOT_LIMITS.widgets);
      if (!on.length) return undefined;
      const out: WidgetSnapshot = {};
      for (const [id, w] of on) {
        // What it offered first, in its own order, then what its script reported later.
        const order = [...new Set([...(w.offers?.state ?? []), ...Object.keys(w.values)])].filter((n) => n in w.values);
        out[id] = Object.fromEntries(order.slice(0, SNAPSHOT_LIMITS.values).map((n) => [n, short(w.values[n])]));
      }
      return out;
    },
    onMark(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get(id) {
      const w = widgets.get(id);
      return w ? { offers: w.offers, values: { ...w.values }, parts: { ...w.parts } } : null;
    },
  };
}

/* ---------- marks start turns ---------- */

export interface MarkTurnDeps {
  /** He is in the middle of a turn (saying it, or it's still being written): a mark waits for it to end. */
  busy: () => boolean;
  /** Starts a turn for these marks (source "mark"). */
  start: (marks: FiredMark[]) => void;
  /** Marks this close together become one turn. */
  gatherMs?: number;
  setTimeout?: (f: () => void, ms: number) => unknown;
  clearTimeout?: (timer: unknown) => void;
}

export interface MarkTurns {
  /** A mark fired. */
  push(m: FiredMark): void;
  /** Something changed that may have ended his turn: waiting marks start theirs now if he's free. */
  poke(): void;
  /** The student's own turn goes first and takes the waiting marks along, as events: no turn of their own then. */
  take(): FiredMark[];
  dispose(): void;
}

export const GATHER_MS = 400;

/** The text of a mark turn: what he hears in the user message and the log. */
export const markText = (marks: FiredMark[]) => marks.map((m) => `${m.id}: ${m.note}`).join("\n").slice(0, 2000);

export function createMarkTurns(deps: MarkTurnDeps): MarkTurns {
  const later = deps.setTimeout ?? ((f, ms) => setTimeout(f, ms));
  const cancel = deps.clearTimeout ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  let waiting: FiredMark[] = [];
  let timer: unknown = null;
  let gone = false;

  const go = () => {
    if (gone || timer !== null || !waiting.length || deps.busy()) return;
    deps.start(waiting.splice(0));
  };
  return {
    push(m) {
      if (gone) return;
      // The same mark of the same widget twice before it went: the newer note says it.
      waiting = [...waiting.filter((x) => !(x.id === m.id && x.mark === m.mark)), m];
      if (timer !== null) return;
      timer = later(() => {
        timer = null;
        go();
      }, deps.gatherMs ?? GATHER_MS);
    },
    poke: go,
    take() {
      if (timer !== null) cancel(timer);
      timer = null;
      return waiting.splice(0);
    },
    dispose() {
      gone = true;
      if (timer !== null) cancel(timer);
      timer = null;
      waiting = [];
    },
  };
}
