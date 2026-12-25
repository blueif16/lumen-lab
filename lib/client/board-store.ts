// The board on the page (docs/design/board.md): what's on it, its layout, the turns that are sent and read, and what the
// student did on it since the last turn. Things change only when the player says so, which is when his voice reaches them
// (board-player.ts), so this store carries out his items and keeps the board's events until they go to the server: with the
// next turn, or on their own (POST /api/boards/:id/events) once nothing has happened for a moment.
//
// Jobs (docs/design/board.md, "Jobs"): a widget he asks a job for, and a picture he puts up, are made in a request of their
// own (POST /api/boards/:id/jobs/:jobId), started the moment their item comes. A job's place shows its card, with what the job
// has written so far, until its widget is in. A job's widget that fails in its frame goes back to its job, which rewrites it
// once. When a job's widget says ready, or a job or a picture couldn't be made, he gets a turn of his own (source "job") once
// he has finished what he was saying; several of those go as one.
import { useSyncExternalStore } from "react";
import { copy } from "../copy";
import { LATE_MS } from "../lesson/loop";
import { createSseParser, readAll } from "./ask-stream";
import { awayNow, boardNotice, heardAway, look, onceBack, type Notice } from "./away";
import { createBoardPlayer, type BoardPlayer, type Line, type PlayerVoice } from "./board-player";
import { afterPen } from "../board/ink";
import { changedBy, newSketch, splitPart } from "../board/sketch";
import type {
  AnyThing, Board, BoardEvent, BoardLayout, BoardStreamEvent, BoardThing, BoardTurn, BoardView, JobStreamEvent, SaidLine, StreamItem, Thing,
  WidgetSpec,
} from "../board/types";
import { needsImage } from "../images/schema";
import { createMarkTurns, createWidgetHub, markText, type WidgetHub } from "../widgets/live";
import { createTries, postTries } from "./tries";

export interface BoardState {
  status: "loading" | "ready" | "failed";
  board: Board | null;
  /** In the order he wrote them, also those built ahead of his voice. */
  things: BoardThing[];
  said: SaidLine[];
  layout: BoardLayout;
  /** A turn has been sent and isn't over yet. */
  writing: boolean;
  /** What he says in place of an answer: that he can't think now, or can again, that they've asked all they may, or that it went wrong. */
  notice: Notice | null;
  /** The thing opened large. */
  focus: string | null;
  /** He or the student closed the board. */
  closed: boolean;
  /** What the student said or typed last, kept in view until the next thing they say. */
  asked: string | null;
  /**
   * Widgets built ahead of his voice: on the board from the moment they come, unplaced and unseen, so they are ready when his
   * voice reaches them. Then they leave this list, get their place and show.
   */
  early: string[];
  /** Widgets a job is still writing: their place shows the card only, with no frame, until the widget is in. */
  making: string[];
  /** What a job has written so far of each widget it's writing: its controls, questions or cards, by their labels. */
  parts: Record<string, string[]>;
}

export interface BoardStore {
  getState(): BoardState;
  subscribe(listener: () => void): () => void;
  readonly player: BoardPlayer;
  /** Step 2: the widgets' state, his set and call, and their marks (lib/widgets/live.ts). Give it to BoardView. */
  readonly widgets: WidgetHub;
  /**
   * Loads what's on it and sends the turn that opens it. `intro`: the step's sentence, said first. `again`: they come back to it,
   * so it's there as they left it, and nothing is said and nothing asked of him.
   */
  open(topic: string, intro?: Line, again?: boolean): void;
  /** The student said, typed or picked something: the next turn. */
  send(input: Omit<BoardTurn["input"], "cut">): void;
  /** Something happened on the board: it goes with the next turn, or on its own soon. */
  event(e: BoardEvent): void;
  /** They touched the thing `id`, or the board (null): he stops, unless what he's saying is about what they've just done in this very widget. */
  touched(id: string | null): void;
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
/** They came back while he was still writing: what has come since is looked for this often. */
const LOOK_AGAIN_MS = 1500;
/** The board didn't come: it's asked for again this soon. */
const LOAD_AGAIN_MS = 4000;

const STREAM_TYPES: Record<BoardStreamEvent["type"], true> = { accepted: true, item: true, "item.rejected": true, error: true, done: true };
const JOB_TYPES: Record<JobStreamEvent["type"], true> = { progress: true, widget: true, failed: true, error: true, done: true };
/** A job's stream that broke off before it said how it ended is asked again with {} this many times, after this long. */
const JOB_RETRIES = 1;
const JOB_RETRY_MS = 1000;
// COPY: what he is told in his own turn about a job or a picture that couldn't be made (the log says why).
const NOT_MADE = "couldn't be made";
// COPY: a job's request that broke off, twice.
const JOB_LOST = "The connection to it broke.";

function parseOf<T extends { type: string }>(types: Record<T["type"], true>) {
  return (data: string): T | null => {
    try {
      const value = JSON.parse(data) as { type?: unknown };
      return typeof value?.type === "string" && Object.hasOwn(types, value.type) ? (value as T) : null;
    } catch {
      return null;
    }
  };
}
const parseEvent = parseOf<BoardStreamEvent>(STREAM_TYPES);
const parseJobEvent = parseOf<JobStreamEvent>(JOB_TYPES);
/** The widget a job item reserves the place of, until the job's widget is in. */
const placeholderOf = (item: Extract<StreamItem, { type: "job" }>): Extract<Thing, { type: "widget" }> =>
  ({ type: "widget", id: item.id, place: item.place, widget: { kind: item.kind, title: item.title, data: {} } });

/** The item as it stays on the board, without its place in the turn. */
function thingOf(item: Extract<StreamItem, { type: "write" | "widget" | "sketch" }>): AnyThing {
  if (item.type === "sketch") return newSketch(item);
  const { turn, seq, sayId, ...thing } = item;
  void [turn, seq, sayId];
  return thing as Thing;
}

/** The newest of each: where a thing is, and what is selected. Everything else is kept in order. */
function coalesce(queue: BoardEvent[], e: BoardEvent): BoardEvent[] {
  if (e.type === "placed" || e.type === "moved") return [...queue.filter((x) => !((x.type === "placed" || x.type === "moved") && x.id === e.id && x.type === e.type)), e];
  if (e.type === "selected") return [...queue.filter((x) => x.type !== "selected"), e];
  if (e.type === "widget") return [...queue.filter((x) => !(x.type === "widget" && x.id === e.id)), e];
  // A line drawn and rubbed out again before anyone heard of it never was, unless it made its drawing bigger.
  if (e.type === "rubbed") {
    const drew = queue.find((x) => x.type === "drew" && x.id === e.id && x.stroke.id === e.stroke);
    if (drew?.type === "drew" && !drew.rect) return queue.filter((x) => x !== drew);
  }
  return [...queue, e];
}

export function createBoardStore(boardId: string, deps: BoardStoreDeps): BoardStore {
  const http = deps.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const later = deps.setTimeout ?? ((f, ms) => setTimeout(f, ms));
  const cancel = deps.clearTimeout ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const path = `/api/boards/${encodeURIComponent(boardId)}`;
  let state: BoardState = { status: "loading", board: null, things: [], said: [], layout: "full", writing: false, notice: null, focus: null, closed: false, asked: null, early: [], making: [], parts: {} };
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
  /** What they answered goes by itself, and isn't lost when it doesn't get there. */
  const answered = createTries<Extract<BoardEvent, { type: "answered" }>>(postTries(`${path}/events`, (events) => ({ events }), http), later);
  function event(e: BoardEvent) {
    if (disposed) return;
    if (e.type === "answered") return answered(e);
    queue = coalesce(queue, e);
    schedule();
  }

  /* his items */

  /** The student went ahead: what he is still writing or drawing is done at once. */
  function finishWriting() {
    if (state.things.some((t) => t.pace)) set({ things: state.things.map((t) => (t.pace ? { ...t, pace: 0 } : t)) });
  }

  function upsert(id: string, make: (old: BoardThing | undefined) => BoardThing | null) {
    const at = state.things.findIndex((t) => t.id === id);
    const next = make(at < 0 ? undefined : state.things[at]);
    const things = [...state.things];
    if (!next) {
      if (at >= 0) things.splice(at, 1);
    } else if (at < 0) {
      // Whatever was built ahead comes later in what he wrote, though it's here already.
      const ahead = things.findIndex((t) => state.early.includes(t.id));
      things.splice(ahead < 0 ? things.length : ahead, 0, next);
    } else things[at] = next;
    set({ things });
  }

  let wrote = 0;
  /** It gets a place on the board now, after everything he put up before it. */
  const toPlace = () => ({ rect: null, wrote: ++wrote });
  /** The turn of something built ahead has come. */
  function showEarly(id: string) {
    set({ early: state.early.filter((x) => x !== id), things: state.things.map((t) => (t.id === id ? { ...t, ...toPlace() } : t)) });
  }

  /** A new widget is built the moment it comes, unseen, so it is ready when his voice reaches it. One written again under an
   *  id that's on the board waits for his voice, so the one in view isn't replaced before he gets there. */
  function buildAhead(item: Extract<StreamItem, { type: "widget" }>) {
    if (state.things.some((t) => t.id === item.id)) return;
    deps.onTiming?.(`building ${item.id}`, item.turn);
    set({
      things: [...state.things, { id: item.id, item: thingOf(item), rect: null, status: "building", error: null, turn: item.turn }],
      early: [...state.early, item.id],
    });
  }

  /** `pace`: the seconds his hand takes over it (board-player.ts). */
  function carry(item: StreamItem, pace: number) {
    deps.onTiming?.(`carried ${item.type}${"id" in item && item.id ? ` ${item.id}` : ""}`, item.turn);
    switch (item.type) {
      case "say":
        return;
      case "widget":
        // Built ahead: it's there already, and only now gets its place.
        if (state.early.includes(item.id)) return showEarly(item.id);
        return upsert(item.id, () => {
          // The same widget written again (asked for what is already there): its frame is kept and never says ready a second
          // time, so it keeps the state it has. Marked "building", it stayed so for good.
          const there = thingAt(item.id);
          const same = there?.item.type === "widget" && JSON.stringify(there.item.widget) === JSON.stringify(item.widget);
          return { id: item.id, item: thingOf(item), ...toPlace(), status: same ? there.status : "building", error: same ? there.error : null, turn: item.turn };
        });
      case "write":
      case "sketch":
        // Written or drawn again: it's placed again, where it is now said to go.
        return upsert(item.id, () => ({ id: item.id, item: thingOf(item), ...toPlace(), status: "ready", error: null, turn: item.turn, pace }));
      case "draw":
      case "rub":
      case "mark":
        return upsert(splitPart(item.id).id, (old) => (old ? { ...old, item: changedBy(old.item, item), pace } : null));
      case "job":
        return carryJob(item);
      case "move":
        return upsert(item.id, (old) => (old ? { ...old, item: { ...old.item, place: item.place }, ...toPlace() } : null));
      case "size":
        return upsert(item.id, (old) => (old ? { ...old, item: { ...old.item, size: item.size } } : null));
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

  /* jobs: widgets and pictures made in a request of their own */

  /** The request on its way for each widget, and whether it is a job's or a picture he put up himself. */
  const asking = new Map<string, { ctl: AbortController; job: boolean }>();
  /** A job's widget that came before its item was carried, when something else still had its id. */
  const waitingWidget = new Map<string, WidgetSpec>();
  /** A job's widget that came on this page: when its frame says ready, he hears of it. */
  const fromJob = new Set<string>();
  /** What his next turn of his own says: the ids of jobs' widgets that are ready, and of what couldn't be made. */
  let toTell: string[] = [];

  const thingAt = (id: string) => state.things.find((t) => t.id === id);
  const update = (id: string, change: (t: BoardThing) => BoardThing) =>
    set({ things: state.things.map((t) => (t.id === id ? change(t) : t)) });
  const setMaking = (id: string, on: boolean) => {
    if (on !== state.making.includes(id)) set({ making: on ? [...state.making, id] : state.making.filter((x) => x !== id) });
  };

  /** A job item came: its request starts now. A new id is on the board at once, unplaced and unseen like a widget built ahead. */
  function arriveJob(item: Extract<StreamItem, { type: "job" }>) {
    if (!thingAt(item.id)) {
      deps.onTiming?.(`building ${item.id}`, item.turn);
      set({
        things: [...state.things, { id: item.id, item: placeholderOf(item), rect: null, status: "building", error: null, turn: item.turn, job: { state: "waiting", stage: null, attempts: 0 } }],
        early: [...state.early, item.id],
        making: [...state.making, item.id],
      });
    }
    ask(item.id, { brief: item.brief }, true);
  }

  /** His voice reached the job item. */
  function carryJob(item: Extract<StreamItem, { type: "job" }>) {
    if (state.early.includes(item.id)) return showEarly(item.id);
    const there = thingAt(item.id);
    // The same job with a new brief: its widget stays until the new one is in, in the place he now gives.
    if (there?.job && there.item.type === "widget" && there.item.widget.kind === item.kind) {
      if (JSON.stringify(there.item.place) !== JSON.stringify(item.place)) update(item.id, (t) => ({ ...t, item: { ...t.item, place: item.place }, ...toPlace() }));
      return;
    }
    // Anything else under its id makes way for the job's widget, or for its card until that's in.
    const came = waitingWidget.get(item.id);
    waitingWidget.delete(item.id);
    upsert(item.id, () => ({
      id: item.id, item: came ? { ...placeholderOf(item), widget: came } : placeholderOf(item), ...toPlace(), status: "building", error: null, turn: item.turn,
      job: { state: came ? "ready" : "waiting", stage: null, attempts: 0 },
    }));
    if (came) fromJob.add(item.id);
    setMaking(item.id, !came);
  }

  /** Asks for a widget to be written ({brief}), repaired ({error}) or made ({}), and follows its request to the end. */
  function ask(id: string, body: { brief: string } | { error: string } | Record<string, never>, job: boolean, tries = 0) {
    asking.get(id)?.ctl.abort();
    const mine = { ctl: new AbortController(), job };
    asking.set(id, mine);
    deps.onTiming?.(`job ${id} asked`, null);
    void (async () => {
      let ended = false;
      const current = () => asking.get(id) === mine && !disposed;
      try {
        const res = await http(`${path}/jobs/${encodeURIComponent(id)}`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: mine.ctl.signal,
        });
        if (!res.ok || !res.body) {
          const answer = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          ended = true;
          if (current()) notMade(id, answer?.error?.message ?? `The job answered ${res.status}`);
          return;
        }
        const parser = createSseParser((m) => {
          const e = parseJobEvent(m.data);
          if (!e || !current()) return;
          if (e.type === "progress") return progress(id, e);
          if (e.type === "widget") { ended = true; return widgetCame(id, e.widget, job); }
          if (e.type === "failed") { ended = true; return notMade(id, e.error); }
          if (e.type === "error") { ended = true; return notMade(id, e.message); }
        });
        await readAll(res.body, parser.push);
        parser.end();
      } catch {
        // Broken off: below.
      } finally {
        if (asking.get(id) === mine) asking.delete(id);
        // The work goes on on the server whatever the page does: a stream that broke off asks for what is there.
        if (!ended && !mine.ctl.signal.aborted && !disposed && thingAt(id)) {
          if (tries < JOB_RETRIES) later(() => { if (!disposed && !asking.has(id)) ask(id, {}, job, tries + 1); }, JOB_RETRY_MS);
          else notMade(id, JOB_LOST);
        }
      }
    })();
  }

  function progress(id: string, e: Extract<JobStreamEvent, { type: "progress" }>) {
    deps.onTiming?.(`job ${id} ${e.job.state}${e.job.stage ? ` ${e.job.stage}` : ""}`, null);
    const making = state.making.includes(id);
    update(id, (t) => ({
      ...t, ...(t.job && { job: e.job }),
      // Only a card shows the title as it's written; a widget in view keeps its own until the new one is in.
      ...(making && e.title && t.item.type === "widget" && { item: { ...t.item, widget: { ...t.item.widget, title: e.title } } }),
    }));
    if (e.controls) set({ parts: { ...state.parts, [id]: e.controls } });
  }

  function widgetCame(id: string, widget: WidgetSpec, job: boolean) {
    deps.onTiming?.(`job ${id} widget`, null);
    const there = thingAt(id);
    if (!there || there.item.type !== "widget") return;
    if (job && !there.job) return void waitingWidget.set(id, widget);
    const { [id]: _, ...parts } = state.parts;
    void _;
    set({ parts });
    setMaking(id, false);
    // Not yet ready in its frame (new, or being repaired): he hears of it when it is. The frame comes back with the card gone.
    if (job && there.status !== "ready") fromJob.add(id);
    // The same widget again (asked for what is there, or a rewrite that came out the same): nothing else changes.
    if (JSON.stringify(there.item.widget) === JSON.stringify(widget)) return;
    update(id, (t) => ({
      ...t, item: { ...(t.item as Extract<Thing, { type: "widget" }>), widget }, status: "building", error: null,
      ...(t.job && { job: { ...t.job, state: "ready" as const, stage: null } }),
    }));
  }

  function notMade(id: string, error: string) {
    deps.onTiming?.(`job ${id} failed`, null);
    if (!thingAt(id)) return;
    setMaking(id, false);
    fromJob.delete(id);
    update(id, (t) => ({ ...t, status: "failed", error, ...(t.job && { job: { ...t.job, state: "failed" as const, stage: null } }) }));
    player.settled(id);
    tell(`${id} ${NOT_MADE}`);
  }

  /** The frame of a widget said how it went. A job's widget that failed goes back to its job, which rewrites it once. */
  function framed(id: string, ready: boolean, error: string | null): boolean {
    const there = thingAt(id);
    if (ready && fromJob.delete(id)) tell(id);
    if (!ready && there?.job && there.job.state === "ready") {
      fromJob.delete(id);
      update(id, (t) => ({ ...t, status: "building", error: null, job: { ...t.job!, state: "writing", stage: null } }));
      setMaking(id, true);
      ask(id, { error: error?.trim().slice(0, 300) || "It failed in its frame." }, true);
      return true;
    }
    return false;
  }

  /** He hears of it in a turn of his own, once he has finished what he's saying. */
  function tell(what: string) {
    if (!toTell.includes(what)) toTell = [...toTell, what];
    tellIfFree();
  }
  function tellIfFree() {
    if (!toTell.length || disposed || state.closed || running || player.isBusy()) return;
    const text = toTell.join(", ");
    toTell = [];
    void turn({ source: "job", text });
  }

  /** What was on the board before this page still being made: its requests are taken up again. */
  function askAgain(things: BoardThing[]) {
    for (const t of things) {
      if (t.item.type !== "widget" || asking.has(t.id)) continue;
      if (t.job && (t.job.state === "waiting" || t.job.state === "writing")) {
        if (!Object.keys(t.item.widget.data).length) setMaking(t.id, true);
        ask(t.id, {}, true);
      } else if (!t.job && t.status !== "failed" && needsImage(t.item.widget)) ask(t.id, {}, false);
    }
  }

  const player = createBoardPlayer(boardId, {
    voice: deps.voice, carry,
    heard: (sayId, words) => event({ type: "heard", sayId, words }),
    isSettled: (id) => state.things.find((t) => t.id === id)?.status !== "building",
    setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout,
  });
  // He has finished what he was saying: what he is to hear of jobs can go now.
  player.subscribe(() => tellIfFree());

  /* the widgets: what's happening inside them, and the marks that start a turn of their own */

  const widgets = createWidgetHub();
  const onBoard = () => state.things.filter((t) => t.item.type === "widget").map((t) => t.id);
  const marks = createMarkTurns({
    busy: () => running > 0 || player.isBusy() || state.closed,
    start: (fired) => void turn({ source: "mark", text: markText(fired) }, fired.map((m) => m.id)),
    setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout,
  });
  widgets.onMark((m) => marks.push(m));
  player.subscribe(() => marks.poke());

  /* turns */

  /** The first turn this page sent, once the server has numbered it. What the board had before it shows at once. */
  let firstTurn: number | null = null;
  let loaded: BoardView | null = null;
  let running = 0;
  /** They came back, and he is still writing what he had begun before. */
  let writes = false;
  /** What was put on the board before this page's first turn. */
  const old = new Set<string>();
  /** They come back to it, and don't see it yet. */
  let isReturning = false;
  const setWriting = () => set({ writing: running > 0 || writes });
  const isGone = () => disposed || state.closed;

  function showLoaded() {
    if (!loaded || (running && firstTurn === null)) return;
    const before = (turn: number) => firstTurn === null || turn < firstTurn;
    const view = loaded;
    loaded = null;
    const from = view.things.filter((t) => before(t.turn) && !old.has(t.id) && !thingAt(t.id));
    const said = view.said.filter((s) => before(s.turn) && !state.said.some((x) => x.sayId === s.sayId));
    // Between what came with an earlier look and what this page's own turns have put up.
    const at = state.things.filter((t) => old.has(t.id)).length, saidAt = state.said.filter((s) => before(s.turn)).length;
    for (const t of from) old.add(t.id);
    set({ status: "ready", board: view.board, things: state.things.toSpliced(at, 0, ...from), said: state.said.toSpliced(saidAt, 0, ...said) });
    askAgain(from);
    writes = (firstTurn ?? view.board.turns + 1) - 1 > view.done;
    setWriting();
    if (writes) return void later(() => void load(), LOOK_AGAIN_MS);
    // Nothing ever came of it. He doesn't ask for it by himself: it would count as a question of theirs.
    if (isReturning && firstTurn === null && !state.notice && !state.things.length && !state.said.length) say({ text: copy.away.boardEmpty, failed: false });
    isReturning = false;
  }

  async function load() {
    if (isGone()) return;
    let isFinal = false;
    try {
      const res = await http(path, { cache: "no-store" });
      isFinal = res.status >= 400 && res.status < 500;
      if (!res.ok) throw new Error(`${path} answered ${res.status}`);
      loaded = (await res.json()) as BoardView;
      if (!state.board) set({ layout: loaded.board.layout });
      if (state.notice?.text === copy.away.boardWaits) set({ notice: null });
      showLoaded();
    } catch {
      if (isGone()) return;
      set({ status: state.board ? "ready" : "failed" });
      if (isFinal) return;
      if (isReturning && !running && !state.notice) set({ notice: { text: copy.away.boardWaits, failed: false } });
      later(() => void load(), LOAD_AGAIN_MS);
    }
  }

  let waiting = () => {};
  /** He says it in place of an answer. That he can't think isn't left there once he can. */
  function say(notice: Notice) {
    if (disposed) return;
    set({ notice });
    waiting();
    waiting = awayNow() ? onceBack(() => { if (state.notice === notice) set({ notice: { text: copy.away.boardBack, failed: false } }); }) : () => {};
  }

  /** The widgets whose marks called for a turn, by its number. */
  const calledBy = new Map<number, string[]>();
  let latest = 0;

  /** `by`: the widgets whose marks called for it. */
  async function turn(input: BoardTurn["input"], by: string[] = []) {
    const mine = ++latest;
    let isWaitedFor = true;
    /** They asked for it. What a mark calls for they never did, so when that comes to nothing he says nothing about it. */
    const isAsked = !by.length;
    /** In place of an answer, unless they've asked for something else since. */
    const instead = (notice: Notice) => { if (isAsked && mine === latest) say(notice); };
    let failure: Promise<void> | null = null;
    const failed = (message: string) => { failure = boardNotice(message).then(instead); };
    // As on a slide: if he can't think at all he says so by now, not when the last try has run out. What still comes is shown.
    const late = later(() => void look().then((away) => { if (away && isWaitedFor) failed(copy.error.unexpected); }), LATE_MS);
    const events = queue.slice(0, MAX_EVENTS);
    queue = queue.slice(MAX_EVENTS);
    if (queue.length) flush();
    if (timer !== null) cancel(timer);
    timer = null;
    running++;
    if (isAsked) {
      waiting();
      set({ notice: null });
    }
    set({ writing: true });
    let n: number | null = null;
    deps.onTiming?.(`sent ${input.source}`, null);
    try {
      const snapshot = widgets.snapshot(onBoard());
      const body: BoardTurn = { input, events, ...(snapshot && { state: snapshot }) };
      const res = await http(`${path}/turn`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        // The server's own words to the student: they've asked all they may for now.
        if (res.status === 429 && body?.error) return instead({ text: body.error, failed: false });
        return failed(body?.error ?? copy.error.unexpected);
      }
      const parser = createSseParser((m) => {
        const e = parseEvent(m.data);
        if (!e || disposed) return;
        switch (e.type) {
          case "accepted":
            n = e.turn;
            firstTurn ??= e.turn;
            if (by.length) calledBy.set(e.turn, by);
            deps.onTiming?.("accepted", e.turn);
            player.accepted(e.turn);
            showLoaded();
            return;
          case "item":
            deps.onTiming?.(`item ${e.item.type}`, e.item.turn);
            isWaitedFor = false;
            if (mine === latest && state.notice) set({ notice: null });
            // Where help is stands there in full ink until they go on: he doesn't say it aloud, and nothing takes its place by itself.
            if (e.item.type === "say" && e.item.help) return void (mine === latest && set({ notice: { text: e.item.text, failed: false } }));
            if (e.item.type === "say") set({ said: [...state.said.filter((s) => s.sayId !== e.item.sayId), { sayId: e.item.sayId!, turn: e.item.turn, text: e.item.text, at: e.item.at, heard: null }] });
            if (e.item.type === "widget") buildAhead(e.item);
            if (e.item.type === "job") arriveJob(e.item);
            if (e.item.type === "widget" && needsImage(e.item.widget)) ask(e.item.id, {}, false);
            player.item(e.item);
            return;
          case "item.rejected":
            return;
          case "error":
            if (e.away) heardAway(e.away);
            failed(e.message);
            return;
          case "done":
            if (n !== null) player.ended(n);
            return;
        }
      });
      await readAll(res.body, parser.push);
      parser.end();
    } catch {
      failed(copy.error.unexpected);
    } finally {
      isWaitedFor = false;
      cancel(late);
      // A connection that broke ends the turn here too. What the server finished of it comes with the board next time.
      if (n !== null) player.ended(n);
      // Until he knows what to say about it, he is still thinking.
      await failure;
      running--;
      if (!disposed) {
        setWriting();
        showLoaded();
        tellIfFree();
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
    open(topic, intro, again = false) {
      isReturning = again;
      if (!again) {
        if (intro) player.intro(intro);
        void turn({ source: "open", text: topic });
      }
      void load();
    },
    send(input) {
      if (state.closed || disposed) return;
      const text = input.text?.trim() || null;
      // An empty message isn't worth a turn.
      if (!text && input.source !== "open") return;
      const cut = player.interrupt();
      finishWriting();
      // What he was to hear of jobs goes with this turn: its events say which widgets are ready, and the log what failed.
      toTell = [];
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
        const repairing = framed(e.id, e.state === "ready", e.error);
        if (!repairing) set({ things: state.things.map((t) => (t.id === e.id ? { ...t, status: e.state, error: e.error } : t)) });
        player.settled(e.id);
      }
      if (e.type === "drew" || e.type === "rubbed") set({ things: afterPen(state.things, e, state.board?.turns ?? 0) });
      if (e.type === "sized") update(e.id, (t) => ({ ...t, item: { ...t.item, size: e.size } }));
      if (e.type === "pressed" && e.button === "save" && e.id) deps.onSave?.(e.id);
      if (e.type === "pressed" && e.button === "focus") set({ focus: e.id });
      event(e);
    },
    touched(id) {
      const on = player.on();
      if (id && on !== null && calledBy.get(on)?.includes(id)) return;
      player.hold();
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
      waiting();
      if (timer !== null) cancel(timer);
      // The server finishes them anyway; the page that comes back asks for what is there.
      for (const { ctl } of asking.values()) ctl.abort();
      asking.clear();
    },
  };
}

/** A slice of the board, as useStore does for the session. */
export function useBoard<T>(store: BoardStore, select: (s: BoardState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.getState()), () => select(store.getState()));
}
