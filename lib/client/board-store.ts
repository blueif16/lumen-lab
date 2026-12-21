// The board on the page (docs/design/board.md): what's on it, its layout, the turns that are sent and read, and what the
// student did on it since the last turn. Things change only when the player says so, which is when his voice reaches them
// (board-player.ts), so this store carries out his items and keeps the board's events until they go to the server: with the
// next turn, or on their own (POST /api/boards/:id/events) once nothing has happened for a moment.
import { useSyncExternalStore } from "react";
import { createSseParser } from "./ask-stream";
import { createBoardPlayer, type BoardPlayer, type Line, type PlayerVoice } from "./board-player";
import type {
  Board, BoardEvent, BoardLayout, BoardStreamEvent, BoardThing, BoardTurn, BoardView, SaidLine, StreamItem, Thing,
} from "../board/types";
import { createMarkTurns, createWidgetHub, markText, type WidgetHub } from "../widgets/live";

export interface BoardState {
  status: "loading" | "ready" | "failed";
  board: Board | null;
  /** In the order they were first written. */
  things: BoardThing[];
  said: SaidLine[];
  layout: BoardLayout;
  /** A turn has been sent and isn't over yet. */
  writing: boolean;
  /** What went wrong with the last turn, in the server's words. */
  problem: string | null;
  /** The thing opened large. */
  focus: string | null;
  /** He or the student closed the board. */
  closed: boolean;
  /** What the student said or typed last, kept in view until the next thing they say. */
  asked: string | null;
}

export interface BoardStore {
  getState(): BoardState;
  subscribe(listener: () => void): () => void;
  readonly player: BoardPlayer;
  /** Step 2: the widgets' state, his set and call, and their marks (lib/widgets/live.ts). Give it to BoardView. */
  readonly widgets: WidgetHub;
  /** Loads what's on it and sends the turn that opens it. `intro`: the step's sentence, said first. */
  open(topic: string, intro?: Line): void;
  /** The student said, typed or picked something: the next turn. */
  send(input: Omit<BoardTurn["input"], "cut">): void;
  /** Something happened on the board: it goes with the next turn, or on its own soon. */
  event(e: BoardEvent): void;
  setLayout(layout: BoardLayout): void;
  setFocus(id: string | null): void;
  /** The board goes back to the slide. What hasn't been sent yet goes now. */
  close(): void;
  /** Stops everything: the page is going. */
  dispose(): void;
}

export interface BoardStoreDeps {
  voice: PlayerVoice;
  fetch?: typeof fetch;
  setTimeout?: (f: () => void, ms: number) => unknown;
  clearTimeout?: (timer: unknown) => void;
  /** He saved a widget, or the student pressed its button. */
  onSave?: (id: string) => void;
  /** Timings for the board's checks: when each turn was sent and when its parts came. */
  onTiming?: (what: string, turn: number | null) => void;
}

/** What happened on the board goes on its own after this long without a turn. */
export const FLUSH_MS = 1500;
const MAX_EVENTS = 200; // of one request

const STREAM_TYPES: Record<BoardStreamEvent["type"], true> = { accepted: true, item: true, "item.rejected": true, error: true, done: true };

function parseEvent(data: string): BoardStreamEvent | null {
  try {
    const value = JSON.parse(data) as { type?: unknown };
    return typeof value?.type === "string" && Object.hasOwn(STREAM_TYPES, value.type) ? (value as BoardStreamEvent) : null;
  } catch {
    return null;
  }
}

/** The item as it stays on the board, without its place in the turn. */
function thingOf(item: Extract<StreamItem, { type: "write" | "widget" }>): Thing {
  const { turn, seq, sayId, ...thing } = item;
  void [turn, seq, sayId];
  return thing as Thing;
}

/** The newest of each: where a thing is, and what is selected. Everything else is kept in order. */
function coalesce(queue: BoardEvent[], e: BoardEvent): BoardEvent[] {
  if (e.type === "placed" || e.type === "moved") return [...queue.filter((x) => !((x.type === "placed" || x.type === "moved") && x.id === e.id && x.type === e.type)), e];
  if (e.type === "selected") return [...queue.filter((x) => x.type !== "selected"), e];
  if (e.type === "widget") return [...queue.filter((x) => !(x.type === "widget" && x.id === e.id)), e];
  return [...queue, e];
}

export function createBoardStore(boardId: string, deps: BoardStoreDeps): BoardStore {
  const http = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const later = deps.setTimeout ?? ((f, ms) => setTimeout(f, ms));
  const cancel = deps.clearTimeout ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const path = `/api/boards/${encodeURIComponent(boardId)}`;
  let state: BoardState = { status: "loading", board: null, things: [], said: [], layout: "full", writing: false, problem: null, focus: null, closed: false, asked: null };
  const listeners = new Set<() => void>();
  const set = (changes: Partial<BoardState>) => {
    state = { ...state, ...changes };
    for (const l of listeners) l();
  };
  let disposed = false;

  /* the board's events */

  let queue: BoardEvent[] = [];
  let timer: unknown = null;
  function schedule() {
    if (timer !== null) cancel(timer);
    timer = later(() => { timer = null; flush(); }, FLUSH_MS);
  }
  function flush(keepalive = false) {
    if (timer !== null) cancel(timer);
    timer = null;
    while (queue.length) {
      const events = queue.slice(0, MAX_EVENTS);
      queue = queue.slice(MAX_EVENTS);
      void http(`${path}/events`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events }), keepalive })
        .catch(() => { /* lost: the next turn tells him what matters, the layout and where things are */ });
    }
  }
  function event(e: BoardEvent) {
    if (disposed) return;
    queue = coalesce(queue, e);
    schedule();
  }

  /* his items */

  function upsert(id: string, make: (old: BoardThing | undefined) => BoardThing | null) {
    const at = state.things.findIndex((t) => t.id === id);
    const next = make(at < 0 ? undefined : state.things[at]);
    const things = [...state.things];
    if (!next) {
      if (at >= 0) things.splice(at, 1);
    } else if (at < 0) things.push(next);
    else things[at] = next;
    set({ things });
  }

  function carry(item: StreamItem) {
    deps.onTiming?.(`carried ${item.type}${"id" in item && item.id ? ` ${item.id}` : ""}`, item.turn);
    switch (item.type) {
      case "say":
        return;
      case "write":
      case "widget":
        // Written again: it's placed again, where it is now said to go.
        return upsert(item.id, () => ({ id: item.id, item: thingOf(item), rect: null, status: item.type === "widget" ? "building" : "ready", error: null, turn: item.turn }));
      case "move":
        return upsert(item.id, (old) => (old ? { ...old, item: { ...old.item, place: item.place }, rect: null } : null));
      case "remove":
        return upsert(item.id, () => null);
      case "layout":
        return set({ layout: item.layout });
      case "return":
        return close();
      case "save":
        return deps.onSave?.(item.id);
      case "focus":
        return set({ focus: item.id && state.things.some((t) => t.id === item.id) ? item.id : null });
      case "set":
      case "call":
        // When his voice reaches them, as everything else: "watch what happens at 45 degrees".
        return widgets.command(item);
    }
  }

  const player = createBoardPlayer(boardId, {
    voice: deps.voice, carry,
    heard: (sayId, words) => event({ type: "heard", sayId, words }),
    isSettled: (id) => state.things.find((t) => t.id === id)?.status !== "building",
    setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout,
  });

  /* the widgets: what's happening inside them, and the marks that start a turn of their own */

  const widgets = createWidgetHub();
  const onBoard = () => state.things.filter((t) => t.item.type === "widget").map((t) => t.id);
  const marks = createMarkTurns({
    busy: () => running > 0 || player.isBusy() || state.closed,
    start: (fired) => {
      // A tap on the widget held him, though he had nothing left to say: his answer to the mark plays.
      player.goOn();
      void turn({ source: "mark", text: markText(fired) });
    },
    setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout,
  });
  widgets.onMark((m) => marks.push(m));
  player.subscribe(() => marks.poke());

  /* turns */

  /** The first turn this page sent, once the server has numbered it. What the board had before it shows at once. */
  let firstTurn: number | null = null;
  let loaded: BoardView | null = null;
  let running = 0;

  function showLoaded() {
    if (!loaded || (running && firstTurn === null)) return;
    const before = (turn: number) => firstTurn === null || turn < firstTurn;
    const view = loaded;
    loaded = null;
    const mine = new Set(state.things.map((t) => t.id));
    set({
      status: "ready", board: view.board,
      things: [...view.things.filter((t) => before(t.turn) && !mine.has(t.id)), ...state.things],
      said: [...view.said.filter((s) => before(s.turn)), ...state.said],
      layout: firstTurn === null ? view.board.layout : state.layout,
    });
  }

  async function load() {
    try {
      const res = await http(path, { cache: "no-store" });
      if (!res.ok) throw new Error(`${path} answered ${res.status}`);
      loaded = (await res.json()) as BoardView;
      if (!state.board) set({ layout: loaded.board.layout });
      showLoaded();
    } catch {
      if (!disposed) set({ status: state.board ? "ready" : "failed" });
    }
  }

  async function turn(input: BoardTurn["input"]) {
    const events = queue.slice(0, MAX_EVENTS);
    queue = queue.slice(MAX_EVENTS);
    if (queue.length) flush();
    if (timer !== null) cancel(timer);
    timer = null;
    running++;
    set({ writing: true, problem: null });
    let n: number | null = null;
    deps.onTiming?.(`sent ${input.source}`, null);
    try {
      const snapshot = widgets.snapshot(onBoard());
      const body: BoardTurn = { input, events, ...(snapshot && { state: snapshot }) };
      const res = await http(`${path}/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string }; message?: string } | null;
        throw new Error(body?.error?.message ?? body?.message ?? `The board answered ${res.status}`);
      }
      const parser = createSseParser((m) => {
        const e = parseEvent(m.data);
        if (!e || disposed) return;
        switch (e.type) {
          case "accepted":
            n = e.turn;
            firstTurn ??= e.turn;
            deps.onTiming?.("accepted", e.turn);
            player.accepted(e.turn);
            showLoaded();
            return;
          case "item":
            deps.onTiming?.(`item ${e.item.type}`, e.item.turn);
            if (e.item.type === "say") set({ said: [...state.said.filter((s) => s.sayId !== e.item.sayId), { sayId: e.item.sayId!, turn: e.item.turn, text: e.item.text, at: e.item.at, heard: null }] });
            player.item(e.item);
            return;
          case "item.rejected":
            return;
          case "error":
            set({ problem: e.message });
            return;
          case "done":
            if (n !== null) player.ended(n);
            return;
        }
      });
      const reader = res.body.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        parser.push(value);
      }
      parser.end();
    } catch (e) {
      if (!disposed) set({ problem: e instanceof Error ? e.message : String(e) });
    } finally {
      // A connection that broke ends the turn here too. What the server finished of it comes with the board next time.
      if (n !== null) player.ended(n);
      running--;
      if (!disposed) {
        set({ writing: running > 0 });
        showLoaded();
        marks.poke();
      }
    }
  }

  function close() {
    if (state.closed) return;
    marks.dispose();
    player.stop();
    flush(true);
    set({ closed: true, focus: null });
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    player,
    widgets,
    open(topic, intro) {
      if (intro) player.intro(intro);
      void turn({ source: "open", text: topic });
      void load();
    },
    send(input) {
      if (state.closed || disposed) return;
      const text = input.text?.trim() || null;
      // An empty message isn't worth a turn.
      if (!text && input.source !== "open") return;
      const cut = player.interrupt();
      // Marks still waiting for his turn to end go with theirs, as lines of the log: theirs comes first.
      for (const m of marks.take()) queue = coalesce(queue, { type: "mark", id: m.id, mark: m.mark, note: m.note });
      set({ asked: text });
      void turn({ ...input, text, ...(cut && { cut: true }) });
    },
    event(e) {
      if (e.type === "placed" || e.type === "moved") {
        const thing = state.things.find((t) => t.id === e.id);
        if (thing) set({ things: state.things.map((t) => (t.id === e.id ? { ...t, rect: e.rect } : t)) });
      }
      if (e.type === "widget") {
        set({ things: state.things.map((t) => (t.id === e.id ? { ...t, status: e.state, error: e.error } : t)) });
        player.settled(e.id);
      }
      if (e.type === "pressed" && e.button === "save" && e.id) deps.onSave?.(e.id);
      if (e.type === "pressed" && e.button === "focus") set({ focus: e.id });
      event(e);
    },
    setLayout(layout) {
      if (layout !== state.layout) set({ layout });
    },
    setFocus(id) {
      if (id !== state.focus) set({ focus: id });
    },
    close,
    dispose() {
      if (!state.closed) close();
      marks.dispose();
      disposed = true;
      if (timer !== null) cancel(timer);
    },
  };
}

/** A slice of the board, as useStore does for the session. */
export function useBoard<T>(store: BoardStore, select: (s: BoardState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.getState()), () => select(store.getState()));
}
