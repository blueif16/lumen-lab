"use client";
// The board (docs/design/board.md): a sheet 12 columns wide that grows downwards, where the companion writes and places things
// while he talks. It places what has no place yet, measures text, lets the student drag and select, follows the newest thing,
// and tells the page all of it as BoardEvents. It knows nothing about turns or voice: the player feeds it things.
//
// For the player:
// - Apply `placed` and `moved` to the thing's rect. A thing with rect null is placed (again) and written in: use that for a new
//   thing, for a `move` (with the new place in its item) and for an id written again.
// - A widget is "building" until its frame says ready or failed; the board reports that as a `widget` event, and shows the
//   frame as soon as the frame says so. Give the ids of widgets whose turn has come before their item is complete in
//   `arriving`: they show the card, and no frame yet.
// - The student resizes a thing (`moved` with its new w and h; what it now covers moves down, as `placed`) and makes its type
//   bigger or smaller (`sized`): apply both to the thing, as for `moved`. Until you do, the board shows them itself.
// - His `size` is carried out by giving the thing's item the new size. Pass `focus` (his `focus`, or the student's "Open
//   alone", which the board reports as `pressed` focus) and the board shows that thing alone, over itself.
// - A drawing (`sketch`) and the marks on a thing are in its item: give the changed item (lib/board/sketch.ts, `changedBy`), and
//   what is new is drawn, in the seconds the thing's `pace` says. `speaking` and `pointing` may name one stroke, "s1.ball".
// - The student draws with a pen of their own: `drew` and `rubbed` (apply them with lib/board/ink.ts, `afterPen`).
// - Things in `early` (widgets built ahead of his voice) are on the board unplaced: drawn unseen, as anything is while it is
//   measured, in nobody's way, with their frame already running. Once they leave `early` they are placed like anything new.
import {
  useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type KeyboardEvent, type PointerEvent, type ReactNode, type Ref,
} from "react";
import { cellsAround, headFor, joinRects, lookOf, penLines, seenAs, thin, type Near } from "@/lib/board/ink";
import { boardRows, bottom, fitBoard, keptInView, makeRoom, placeWidth, rectPx, resizeRect, resolvePlace, revealAt, rowsFor, settle, snap, stack, stackedRows, type Placed, type Shown, type Stack } from "@/lib/board/place";
import { toolSpot, type BoardRoom } from "@/lib/board/room";
import { sizeOf, stepSize } from "@/lib/board/sizes";
import { boxOf, layoutSketch, SKETCH_PAD, splitPart, type Box, type Pt } from "@/lib/board/sketch";
import {
  BOARD_COLUMNS, COLUMN_PX, MOST_PEN_LINES, ROW_PX,
  type AnyThing, type Board, type BoardEvent, type BoardLayout, type BoardThing, type Rect, type TextSize, type WidgetEvent, type WidgetSpec,
} from "@/lib/board/types";
import type { WidgetHub } from "@/lib/widgets/live";
import { useUndoKey } from "@/components/deck/undo";
import { WidgetChannel } from "@/components/widget/channel";
import { Arrows } from "./Arrows";
import "./board.css";
import { Focused } from "./Focused";
import { BoardIcon } from "./icons";
import { labelBoxes, strokeBox } from "./Marks";
import { anchorAt, around, inkOf, wordsAt } from "./measure";
import { PenLayer } from "./PenLayer";
import { ThingBox, type ThingHandlers } from "./ThingBox";
import type { WidgetState } from "./WidgetSlot";
import { words } from "./words";

export interface BoardViewHandle {
  /** Where a thing is on the screen now, or null when it isn't on the board. */
  rectOf: (id: string) => DOMRect | null;
  /** The same for every thing on the board. */
  rects: () => Record<string, DOMRect>;
  /** Scrolls the board so the thing is in view. */
  reveal: (id: string) => void;
}

export interface BoardViewProps {
  board: Board;
  /** In the order he wrote them. */
  things: readonly BoardThing[];
  layout: BoardLayout;
  /** The slide the board was opened from, on the left in the half layout. It stays mounted in both layouts. */
  slide?: ReactNode;
  /** The thing he is talking about now, or one stroke of a sketch ("s1.ball"): marked quietly. */
  speaking?: string | null;
  /** The thing he is pointing at. */
  pointing?: string | null;
  /** Widgets whose turn has come while their item is still being written: the card only, no frame yet. */
  arriving?: readonly string[];
  /** The thing open alone, over the board (his `focus`, or the student's "Open alone"). Closing it reports `pressed` focus null. */
  focus?: string | null;
  /** Widgets built ahead of his voice: not placed, so unseen and in nobody's way, until they leave this list. */
  early?: readonly string[];
  onEvent: (e: BoardEvent) => void;
  onReturn: () => void;
  onLayout: (layout: BoardLayout) => void;
  /** Where each thing is on the screen, and the room around them, whenever that changes: layout, scrolling, dragging, a resize. */
  onRects?: (rects: Record<string, DOMRect>, room: BoardRoom) => void;
  /** How many screen pixels at the bottom of the board his words lie over. The newest thing ends above them, also when they grow. */
  covered?: number;
  /** Where the tip of his pen is on the screen while he draws a sketch, and null when he stops. */
  onPen: (at: { x: number; y: number } | null) => void;
  /** A tap on the board (id null) or on a thing, a widget included: his voice stops, as on a slide. */
  onTouch?: (id: string | null) => void;
  /** Step 2: the widgets' state, marks and his tools on them (lib/widgets/live.ts). Each widget's frame attaches itself. */
  widgets?: WidgetHub | null;
  ref?: Ref<BoardViewHandle>;
}

/** Board pixels of sheet below the last row. Around the columns: `fitBoard`. */
const PAD_BOTTOM = 72;
/** Empty rows below the last thing: room to write on and to drag things to. */
const SPARE_ROWS = 4;
/** A widget that didn't say how tall it is. */
export const WIDGET_ROWS = 8;
/** Screen pixels the pointer moves before a press on the handle becomes a drag. */
const DRAG_START = 4;
/** After the last arrow key, a thing moved with the keyboard is put down. */
const KEYS_SETTLE_MS = 700;
/** For this long after a thing's type size changed, its text growing is that change: it makes room instead of moving away. */
const SIZED_MS = 600;
/** For this long after a wheel, a touch or a key, scrolling is the student's own. */
const USER_SCROLL_MS = 900;
/** Screen pixels from the top or bottom of the board where a dragged thing scrolls it. */
const EDGE = 56;

interface Own { rect: Rect; item: AnyThing; base: Rect | null }
type OwnMap = ReadonlyMap<string, Own>;
/** A thing being moved, or resized from its corner (`want`: the rows they pulled it to; text never gets fewer than it needs). */
interface Drag { id: string; via: "pointer" | "keys"; mode: "move" | "resize"; origin: Rect; x: number; y: number; target: Rect; want?: number }
/** The type size the student gave a thing, while the page hasn't caught up. */
type SizeMap = ReadonlyMap<string, { item: AnyThing; size: TextSize }>;
interface Leaving { thing: BoardThing; rect: Rect; after: string | null }
/** What each widget's frame said, for the spec it said it about. */
type Said = ReadonlyMap<string, { spec: WidgetSpec; state: "ready" | "failed" }>;

const same = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && a.col === b.col && a.row === b.row && a.w === b.w && a.h === b.h);

/** Where a thing is: the rect the board gave it while the store hasn't caught up, else the store's. null: not placed yet. */
function rectNow(t: BoardThing, own: OwnMap): Rect | null {
  const o = own.get(t.id);
  return o && o.item === t.item && same(o.base, t.rect) ? o.rect : t.rect;
}
/** The size of a thing's type: the student's choice while the page hasn't caught up, else the item's own. */
const sizeNow = (t: BoardThing, sizes: SizeMap): TextSize => {
  const o = sizes.get(t.id);
  return sizeOf(o && o.item === t.item ? o.size : t.item.size);
};
const placedOf = (things: readonly BoardThing[], own: OwnMap, except?: string): Placed[] =>
  things.flatMap((t) => {
    const rect = t.id === except ? null : rectNow(t, own);
    return rect ? [{ id: t.id, rect }] : [];
  });
const kindOf = (item: AnyThing): Shown["kind"] => (item.type === "sketch" && item.kind === "pen" ? "pen" : item.type);
/** How tall each thing was at the width it is shown in, on a narrow board. */
type Tall = ReadonlyMap<string, number>;
/** A thing whose height is its own: text as tall as its words, a drawing as tall as its width makes it. */
const ownHeight = (t: BoardThing) => t.item.type !== "widget";
/** Every line of the student's pen on the board, in the order they were drawn. */
const inkIn = (things: readonly BoardThing[]) => penLines(things).sort((a, b) => numberIn(a.stroke) - numberIn(b.stroke));
const numberIn = (id: string) => Number(/\d+$/.exec(id)?.[0] ?? 0);
const thingOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>("[data-thing]") : null);
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** The board's paper, the student's choice for every board, kept in this browser (user, Dec 20: "more like a canvas"). */
const PAPERS = ["dots", "grid", "lines", "plain"] as const;
type Paper = (typeof PAPERS)[number];
const PAPER_KEY = "learnease.boardPaper";
const paperListeners = new Set<() => void>();
function readPaper(): Paper {
  try {
    const kept = localStorage.getItem(PAPER_KEY);
    return PAPERS.find((p) => p === kept) ?? "dots";
  } catch {
    return "dots";
  }
}
function usePaper(): [Paper, (p: Paper) => void] {
  const paper = useSyncExternalStore((f) => { paperListeners.add(f); return () => paperListeners.delete(f); }, readPaper, () => "dots" as Paper);
  return [paper, (p) => {
    try { localStorage.setItem(PAPER_KEY, p); } catch { /* a browser that keeps nothing: it lasts until the page closes */ }
    for (const f of paperListeners) f();
  }];
}

export function BoardView(props: BoardViewProps) {
  const [paper, setPaper] = usePaper();
  const { board, things, layout, slide, speaking = null, pointing = null, arriving, focus = null, early, widgets = null, ref } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const slideBox = useRef<HTMLElement>(null);
  const [pane, setPane] = useState({ width: 0, height: 0 });
  /** The slide comes in beside the board, or leaves it. */
  const [switching, setSwitching] = useState(false);
  const fit = useMemo(() => fitBoard(pane.width), [pane.width]), { columns, stacked: narrow } = fit;
  const scale = pane.width ? fit.scale : 0, viewHeight = pane.height, { covered = 0 } = props;
  const [own, setOwn] = useState<OwnMap>(() => new Map());
  const [tall, setTall] = useState<Tall>(() => new Map());
  const [sizes, setSizes] = useState<SizeMap>(() => new Map());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [selected, setSelected] = useState<{ id: string; part: string | null } | null>(null);
  const [pen, setPen] = useState<"draw" | "rub" | null>(null);
  /** A text or a drawing the student opened alone. The page opens widgets itself. */
  const [alone, setAlone] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(() => new Map());
  const [unseen, setUnseen] = useState<"above" | "below" | null>(null);
  /** The thing or the stroke he talked about last: he stays there when the line is over. */
  const [at, setAt] = useState<string | null>(null), about = speaking ?? pointing;
  if (about && about !== at) setAt(about);

  // What was taken off the board fades out where it was: it stays in the list, at its place, for a moment.
  const [before, setBefore] = useState(things);
  const [leaving, setLeaving] = useState<readonly Leaving[]>([]);
  if (before !== things) {
    const ids = new Set(things.map((t) => t.id));
    const gone = before.flatMap((t, i) => {
      const rect = ids.has(t.id) ? null : rectNow(t, own);
      return rect ? [{ thing: t, rect, after: before[i - 1]?.id ?? null }] : [];
    });
    setBefore(things);
    if (gone.length || leaving.some((l) => ids.has(l.thing.id))) setLeaving([...leaving.filter((l) => !ids.has(l.thing.id)), ...gone]);
  }
  useEffect(() => {
    if (!leaving.length) return;
    const t = setTimeout(() => setLeaving([]), 420);
    return () => clearTimeout(t);
  }, [leaving]);

  // On a board with little room: where each thing is shown, and a drawing laid out anew for the width it gets there, its words as big as ever.
  const shown = useMemo(() => (!narrow ? things : things.map((t) => (t.item.type === "sketch" && t.item.kind === "sketch" && placeWidth(t.item.place) > columns
    ? { ...t, item: { ...t.item, place: { ...t.item.place, where: "next" as const, w: columns } } } : t))), [things, narrow, columns]);
  const view = useMemo((): Stack | null => {
    if (!narrow) return null;
    const placed = things.flatMap((t): Shown[] => { const rect = early?.includes(t.id) ? null : rectNow(t, own); return rect ? [{ id: t.id, rect, kind: kindOf(t.item) }] : []; });
    const rects = new Map(placed.map((p) => [p.id, p]));
    return stack(placed, columns, (id, w) => {
      const { rect, kind } = rects.get(id)!;
      if (kind === "widget") return stackedRows(rect.h, scale, viewHeight);
      return tall.get(id) ?? Math.max(1, Math.ceil((rect.h * rect.w) / w));
    });
  }, [narrow, things, own, early, columns, scale, viewHeight, tall]);

  // What the handlers read. They run outside rendering, so they read the newest values from here.
  const live = useRef({
    props, things, own, sizes, drag, said, scale, fit, shown, view, tall, columns, selected: { id: null as string | null, text: null as string | null },
    at: null as string | null,
    /** The rows the student pulled text to, above what its words need. Kept while its words are the same. */
    floors: new Map<string, { kind: string; text: string; h: number }>(),
    /** The highest number the student's lines and drawings had, so no name is used twice. */
    inkNo: { pen: 0, yours: 0 },
    /** The last line they drew, in the canvas's own pixels: the head of an arrow may come after it. */
    lastLine: null as { id: string; path: Pt[]; seen: string } | null,
    /** The size each thing was last shown at, and when it last changed. */
    shownSizes: new Map<string, TextSize>(),
    sizedAt: new Map<string, number>(),
  });
  useLayoutEffect(() => { Object.assign(live.current, { props, things, scale, fit, shown, view, tall, columns, at }); });
  const boxes = useRef(new Map<string, HTMLElement>());
  const contents = useRef(new Map<string, HTMLElement>());
  const grow = useRef<ResizeObserver | null>(null);
  const follow = useRef({ on: true, userAt: 0, newest: null as string | null });
  const pump = useRef({ until: 0, frame: 0, last: "" });
  /** Where the words are in each text and drawing, measured once for as long as it is laid out the same. */
  const inks = useRef(new WeakMap<HTMLElement, { item: AnyThing; w: number; h: number; words: Box[] }>());
  /** The thing they pointed at last, or went to with the keyboard. */
  const reached = useRef<string | null>(null);
  const keysTimer = useRef(0);

  const api = useMemo(() => {
    const L = live.current;
    const emit = (e: BoardEvent) => L.props.onEvent(e);
    const putOwn = (next: OwnMap) => { L.own = next; setOwn(next); };
    const putDrag = (next: Drag | null) => { L.drag = next; setDrag(next); };
    const putSizes = (next: SizeMap) => { L.sizes = next; setSizes(next); };
    /** Where a thing is shown: its rect, or its place in the stack of a narrow board. */
    const seenAt = (t: BoardThing): Rect | null => (L.view ? L.view.rects.get(t.id) ?? null : rectNow(t, L.own));
    /** A thing as it is shown: a drawing on a narrow board is laid out for that. */
    const itemOf = (id: string) => L.shown.find((t) => t.id === id)?.item;
    /** Applies new rects of the board's own, and tells the page: `moved` for the one the student moved, `placed` for the rest. */
    const putRects = (rects: Placed[], movedId: string | null, base: OwnMap = L.own) => {
      const next = new Map(base);
      for (const { id, rect } of rects) {
        const t = L.things.find((x) => x.id === id);
        if (t) next.set(id, { rect, item: t.item, base: t.rect });
      }
      putOwn(next);
      for (const { id, rect } of rects) emit(id === movedId ? { type: "moved", id, rect } : { type: "placed", id, rect });
    };
    /** The fewest rows a text needs, also when the student pulled it taller. */
    const floorOf = (t: BoardThing) => {
      const f = L.floors.get(t.id);
      return t.item.type === "write" && f && f.kind === t.item.kind && f.text === t.item.text ? f.h : 1;
    };
    /** The rows a text's words take at `w` columns, measured in place: its box is set to that width for the moment it takes. */
    const rowsAt = (id: string, w: number) => {
      const el = contents.current.get(id), b = boxes.current.get(id);
      if (!el || !b) return 1;
      const was = b.style.width;
      b.style.width = `${w * COLUMN_PX}px`;
      const rows = rowsFor(el.offsetHeight);
      b.style.width = was;
      return rows;
    };

    /** The same at the width it has on the board, also while a narrow board shows it at another one. */
    const boardRowsOf = (t: BoardThing, w: number, el: HTMLElement) => {
      if (!L.view) return rowsFor(el.offsetHeight);
      if (t.item.type !== "sketch") return rowsAt(t.id, w);
      const { box, fit } = layoutSketch({ ...t.item, size: sizeNow(t, L.sizes) });
      return rowsFor(((w * COLUMN_PX - 2 * SKETCH_PAD.x) * box.h) / fit + 2 * SKETCH_PAD.y);
    };
    /** On a narrow board: how tall each thing is at the width it is shown in. */
    const measureTall = () => {
      if (!L.view) return;
      const next = new Map<string, number>();
      for (const [id, el] of contents.current) if (L.view.rects.has(id) && !("measuring" in (boxes.current.get(id)?.dataset ?? {}))) next.set(id, rowsFor(el.offsetHeight));
      if (next.size === L.tall.size && [...next].every(([id, h]) => L.tall.get(id) === h)) return;
      L.tall = next;
      setTall(next);
    };

    const collect = () => {
      const out: Record<string, DOMRect> = {};
      for (const [id, el] of boxes.current) if (!("measuring" in el.dataset) && !("leaving" in el.dataset)) out[id] = el.getBoundingClientRect();
      // The stroke he talked about last has a place of its own, for him to stand at.
      for (const at of new Set([L.at, L.props.pointing])) {
        const { id, part } = splitPart(at ?? ""), item = part ? itemOf(id) : undefined, el = contents.current.get(id);
        if (!part || !out[id] || item?.type !== "sketch" || !el) continue;
        const b = strokeBox(item, el, part), r = el.getBoundingClientRect();
        if (b) out[at!] = new DOMRect(r.left + b.x * L.scale, r.top + b.y * L.scale, b.w * L.scale, b.h * L.scale);
      }
      return out;
    };
    /** Where the words of a thing are, from its corner: the lines of a text, the names on a drawing, all of a widget. */
    const wordsOf = (id: string): Box[] => {
      const item = itemOf(id), el = contents.current.get(id), box = boxes.current.get(id);
      if (!item || !box) return [];
      if (item.type === "widget" || !el) return [{ x: 0, y: 0, w: box.offsetWidth, h: box.offsetHeight }];
      const had = inks.current.get(el);
      if (had?.item === item && had.w === el.offsetWidth && had.h === el.offsetHeight) return had.words;
      const found = item.type === "sketch" ? labelBoxes(item, el).map((l) => l.box) : inkOf(el);
      inks.current.set(el, { item, w: el.offsetWidth, h: el.offsetHeight, words: found });
      return found;
    };
    const roomNow = (rects: Record<string, DOMRect>): BoardRoom | null => {
      const v = scroller.current?.getBoundingClientRect(), p = sheet.current?.getBoundingClientRect(), k = L.scale;
      if (!v || !p) return null;
      const words = Object.keys(rects).filter((id) => boxes.current.has(id)).map((id) => [id, wordsOf(id).map((b) => ({ x: rects[id].x + b.x * k, y: rects[id].y + b.y * k, w: b.w * k, h: b.h * k }))]);
      return { view: { x: v.x, y: v.y, w: v.width, h: v.height }, words: Object.fromEntries(words), first: { x: p.x + L.fit.left * k, y: p.y + L.fit.top * k } };
    };
    const emitRects = () => {
      if (!L.props.onRects) return;
      const out = collect(), room = roomNow(out);
      if (!room) return;
      const whole = (r: Box) => [r.x, r.y, r.w, r.h].map(Math.round).join();
      const sig = [whole(room.view), ...Object.entries(out).map(([id, r]) => `${id}:${whole({ x: r.x, y: r.y, w: r.width, h: r.height })}:${room.words[id]?.map(whole).join() ?? ""}`)].join(";");
      if (sig === pump.current.last) return;
      pump.current.last = sig;
      L.props.onRects(out, room);
    };
    /** The tools of the thing they reached last stand where they cover no words. A widget's stand in its title bar (board.css). */
    const putTools = (id = reached.current) => {
      reached.current = id;
      const el = id ? boxes.current.get(id) : null, t = L.shown.find((x) => x.id === id), rect = t && seenAt(t), bar = el?.querySelector<HTMLElement>(".bd-tools-bar");
      if (!el || !rect || !bar || t.item.type === "widget") return;
      const { left, top, width, height } = rectPx(rect);
      const all = L.shown.flatMap((x) => { const r = seenAt(x); return r ? wordsOf(x.id).map((b) => moved(b, rectPx(r), 1)) : []; });
      el.dataset.tools = toolSpot({ x: left, y: top, w: width, h: height }, { w: bar.offsetWidth, h: bar.offsetHeight }, all, 1 / L.scale, -L.fit.top);
    };
    /** Reports where things are on every frame for `ms`: moves and the layout switch animate. */
    const pumpRects = (ms: number) => {
      const p = pump.current;
      p.until = Math.max(p.until, performance.now() + ms);
      if (p.frame) return;
      const tick = () => { emitRects(); p.frame = performance.now() < p.until ? requestAnimationFrame(tick) : 0; };
      p.frame = requestAnimationFrame(tick);
    };

    /** Where a thing is going, in the scroller's own coordinates: from its rect, not its box, which may still be gliding. */
    const span = (id: string) => {
      const sc = scroller.current, sh = sheet.current;
      const t = L.things.find((x) => x.id === id);
      const rect = t && seenAt(t);
      if (!sc || !sh || !rect) return null;
      const px = rectPx(rect);
      const top = sh.offsetTop + (L.fit.top + px.top) * L.scale;
      return { top, bottom: top + px.height * L.scale, sc };
    };
    const inView = (id: string) => {
      const s = span(id);
      return !s || (s.bottom > s.sc.scrollTop + 8 && s.top < s.sc.scrollTop + s.sc.clientHeight - (L.props.covered ?? 0) - 8);
    };
    const reveal = (id: string, behavior: ScrollBehavior = "smooth") => {
      const s = span(id);
      if (!s) return;
      const { sc } = s, top = revealAt(s, sc.scrollTop, sc.clientHeight, L.scale, L.props.covered ?? 0);
      if (Math.abs(top - sc.scrollTop) > 1) sc.scrollTo({ top, behavior });
    };
    /** A thing has just been placed or has grown: keep it in view, unless the student is looking somewhere else. */
    const followSoon = (id: string) => {
      follow.current.newest = id;
      requestAnimationFrame(() => {
        if (follow.current.newest !== id) return;
        if (follow.current.on) { reveal(id); return; }
        const s = span(id);
        if (s && !inView(id)) setUnseen(s.top < s.sc.scrollTop ? "above" : "below");
      });
    };

    /** `part`: a stroke of a sketch, picked by its name. */
    const select = (id: string | null, text: string | null, part: string | null = null) => {
      const last = L.selected;
      if (last.id === id && last.text === (part ?? text)) return;
      L.selected = { id, text: part ?? text };
      setSelected(id ? { id, part } : null);
      emit({ type: "selected", id, text: part ?? text });
    };

    /* the student's pen */

    /** Where the words are that a line of theirs could mean: those it goes round or under, or that it starts and ends at. */
    const looksOf = (path: Pt[]): Box[] => {
      const b = boxOf(path), look = lookOf(path), small = ([x, y]: Pt): Box => ({ x: x - 26, y: y - 24, w: 52, h: 48 });
      if (look === "ring") return [b];
      return look === "line" && b.w > b.h * 3.5 ? [{ x: b.x, y: b.y - 40, w: b.w, h: b.h + 56 }] : [small(path[0]), small(path.at(-1)!)];
    };
    const moved = (b: Box, by: { left: number; top: number }, k: 1 | -1): Box => ({ ...b, x: b.x + k * by.left, y: b.y + k * by.top });
    /** What a line of theirs could be about, near where it is: things, strokes and words, in the canvas's own pixels. */
    const nearTo = (path: Pt[]): Near[] => {
      const out: Near[] = [];
      for (const t of L.shown) {
        const rect = seenAt(t), el = contents.current.get(t.id), { item } = t;
        if (!rect) continue;
        const px = rectPx(rect), on = (x: Box) => moved(x, px, 1);
        if (item.type === "widget" || !el) { out.push({ name: t.id, box: { x: px.left, y: px.top, w: px.width, h: px.height } }); continue; }
        if (item.type === "sketch") {
          const parts = layoutSketch(item).lines.flatMap((l) => { const at = strokeBox(item, el, l.id); return at ? [{ name: `${t.id}.${l.id}`, box: on(at), theirs: l.kind === "pen" }] : []; });
          const all = around(parts.map((p) => p.box));
          // The strokes he drew, and the words on them by themselves: a line under a label is about the label.
          if (all) out.push({ name: t.id, box: all }, ...parts.filter((p) => !p.theirs), ...labelBoxes(item, el).map((l) => ({ name: `"${l.text}" on ${t.id}.${l.stroke}`, box: on(l.box) })));
          continue;
        }
        const ink = around(inkOf(el));
        if (!ink) continue;
        out.push({ name: t.id, box: on(ink) });
        for (const l of looksOf(path)) { const w = wordsAt(el, moved(l, px, -1)); if (w) out.push({ name: `"${w.text}" in ${t.id}`, box: on(w.box) }); }
      }
      return out;
    };
    const shareIn = (path: Pt[], r: Rect, by: number) => {
      const px = rectPx(r);
      return path.filter(([x, y]) => x > px.left - by && x < px.left + px.width + by && y > px.top - by && y < px.top + px.height + by).length / path.length;
    };
    /** They drew a line: on the thing it is mostly on, else on the board, together with what they drew right beside it. */
    const drew = (raw: Pt[]) => {
      const path = thin(raw), pens = inkIn(L.things), last = L.lastLine;
      if (pens.length >= MOST_PEN_LINES) return; // the bar says why
      const placed = L.shown.flatMap((t) => { const rect = seenAt(t); return rect ? [{ t, rect }] : []; });
      // The head of the arrow they have just drawn the line of, or a line of its own.
      const arrow = last && pens.some((p) => p.stroke === last.id) ? headFor(path, last) : null;
      const seen = (arrow ? `the head of ${last!.id}, which makes it ${arrow}` : seenAs(path, nearTo(path))).slice(0, 200);
      L.inkNo.pen = Math.max(L.inkNo.pen, ...L.things.flatMap((t) => (t.item.type === "sketch" ? t.item.strokes.flatMap((s) => (s.draw === "pen" ? [numberIn(s.id)] : [])) : [])), ...pens.map((p) => numberIn(p.stroke))) + 1;
      const id = `pen${L.inkNo.pen}`, b = boxOf(path);
      if (!arrow) L.lastLine = { id, path, seen };
      const own = (x: { t: BoardThing }) => kindOf(x.t.item) === "pen";
      // On a narrow board a thing has its rows to itself.
      const room = (x: { t: BoardThing; rect: Rect }): Rect => (L.view && !own(x) ? { ...x.rect, col: 1, w: L.columns } : x.rect);
      const on = placed.filter((x) => shareIn(path, room(x), own(x) ? 0 : 20) >= 0.6).sort((x, y) => x.rect.w * x.rect.h - y.rect.w * y.rect.h)[0];
      const round = (p: Pt): [number, number] => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
      const from = (left: number, top: number, k = 1) => path.map(([x, y]) => round([(x - left) / k, (y - top) / k]));
      if (on) {
        const { t, rect } = on, px = rectPx(rect), el = contents.current.get(t.id), sheetEl = el?.querySelector<HTMLElement>(".bd-draw-sheet");
        if (t.item.type === "sketch" && sheetEl) {
          const { box, fit, unit } = layoutSketch(t.item), k = sheetEl.offsetWidth / fit;
          const units = path.map(([x, y]) => round([((x - px.left - sheetEl.offsetLeft) / k + box.x) / unit, ((y - px.top - sheetEl.offsetTop) / k + box.y) / unit]));
          return emit({ type: "drew", id: t.id, rect: null, stroke: { id, path: units, seen } });
        }
        const inside = el ?? boxes.current.get(t.id), about = inside && anchorAt(t.item, inside, looksOf(path).map((l) => moved(l, px, -1)));
        return emit({ type: "drew", id: t.id, rect: null, stroke: { id, path: from(px.left, px.top), seen, ...(about && { on: about }) } });
      }
      // Beside a drawing of theirs that is still its own size: more of the same drawing.
      const cells = cellsAround(b);
      const beside = placed.filter((x) => own(x) && x.t.item.type === "sketch" && x.t.item.units[0] === x.rect.w * COLUMN_PX - 2 * SKETCH_PAD.x && shareIn(path, x.rect, 90) > 0.5).at(-1);
      const there = beside && rectNow(beside.t, L.own);
      let rect = L.view ? L.view.onBoard(cells) : cells, corner: { left: number; top: number } = rectPx(cells);
      if (beside && there) {
        // As much bigger on the board as it gets here, though a narrow board shows it elsewhere.
        const all = joinRects(beside.rect, cells);
        rect = { ...all, col: Math.max(1, Math.min(BOARD_COLUMNS - all.w + 1, all.col + there.col - beside.rect.col)), row: Math.max(1, all.row + there.row - beside.rect.row) };
        const here = rectPx(beside.rect), was = rectPx(there), now = rectPx(rect);
        corner = { left: here.left + now.left - was.left, top: here.top + now.top - was.top };
      }
      if (!beside) L.inkNo.yours = Math.max(L.inkNo.yours, ...L.things.map((t) => (t.id.startsWith("yours") ? numberIn(t.id) : 0))) + 1;
      emit({ type: "drew", id: beside?.t.id ?? `yours${L.inkNo.yours}`, rect, stroke: { id, path: from(corner.left + SKETCH_PAD.x, corner.top + SKETCH_PAD.y), seen } });
    };
    const rubbed = (id: string, stroke: string) => {
      if (inkIn(L.things).some((x) => x.thing === id && x.stroke === stroke)) emit({ type: "rubbed", id, stroke });
    };

    const drop = (id: string) => {
      const d = L.drag;
      if (!d || d.id !== id) return;
      clearTimeout(keysTimer.current);
      putDrag(null);
      const t = L.things.find((x) => x.id === id);
      if (!t || same(d.target, d.origin)) return;
      // Moved with the keyboard, it may land where they can't see it: the board goes along. A pointer took it there itself.
      if (d.via === "keys") requestAnimationFrame(() => reveal(id));
      if (d.mode === "move") return putRects([{ id, rect: d.target }], id);
      // Resized: it keeps its corner, and what it now covers moves down. Text keeps the height they pulled it to.
      if (t.item.type === "write" && d.want) L.floors.set(id, { kind: t.item.kind, text: t.item.text, h: d.want });
      const mine = new Map(L.own).set(id, { rect: d.target, item: t.item, base: t.rect });
      putRects([{ id, rect: d.target }, ...makeRoom({ id, rect: d.target }, placedOf(L.things, mine, id))], id);
    };
    const dragTo = (id: string, via: Drag["via"], origin: Rect, x: number, y: number) => {
      const cell = snap(x, y, origin.w);
      const target = settle({ ...origin, ...cell }, placedOf(L.things, L.own, id));
      putDrag({ id, via, mode: "move", origin, x, y, target });
    };
    /** Resizing to about `cols` by `rows`, in whole columns and rows. Text is never shorter than its words at that width. */
    const resizeTo = (id: string, via: Drag["via"], origin: Rect, cols: number, rows: number) => {
      const t = L.things.find((x) => x.id === id);
      if (!t) return;
      const w = resizeRect(origin, cols, origin.h).w;
      const { left, top } = rectPx(origin);
      if (t.item.type === "sketch") {
        // A drawing grows and shrinks as a whole, by whichever way it is pulled further.
        const across = cols / origin.w, down = rows / origin.h, by = Math.abs(down - 1) > Math.abs(across - 1) ? down : across;
        const to = resizeRect(origin, origin.w * by, origin.h).w;
        return putDrag({ id, via, mode: "resize", origin, x: left, y: top, target: { ...origin, w: to, h: rowsAt(id, to) } });
      }
      const want = Math.max(1, Math.round(rows));
      const floor = t.item.type === "write" ? Math.max(rowsAt(id, w), t.item.place.h ?? 1) : 1;
      putDrag({ id, via, mode: "resize", origin, x: left, y: top, target: resizeRect(origin, w, want, floor), want });
    };
    const sized = (id: string, size: TextSize) => {
      const t = L.things.find((x) => x.id === id);
      if (!t || sizeNow(t, L.sizes) === size) return;
      putSizes(new Map(L.sizes).set(id, { item: t.item, size }));
      emit({ type: "sized", id, size });
    };

    /** Follows a press on a handle until it is let go: `update` gets the pointer's move in board pixels, scrolling included. */
    const track = (id: string, e: PointerEvent<HTMLElement>, update: (dx: number, dy: number) => void) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      L.props.onTouch?.(id);
      const sc = scroller.current;
      if (!sc) return;
      if (L.drag) drop(L.drag.id);
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      const start = { x: e.clientX, y: e.clientY, top: sc.scrollTop };
      let at = { x: e.clientX, y: e.clientY };
      let moving = false;
      let frame = 0;
      const step = () => {
        if (!moving && Math.hypot(at.x - start.x, at.y - start.y) < DRAG_START) return;
        moving = true;
        update((at.x - start.x) / L.scale, (at.y - start.y + sc.scrollTop - start.top) / L.scale);
      };
      // Near the top or bottom edge, the board scrolls under the dragged thing.
      const edge = () => {
        const v = sc.getBoundingClientRect();
        const speed = at.y > v.bottom - EDGE ? (at.y - v.bottom + EDGE) / EDGE : at.y < v.top + EDGE ? -(v.top + EDGE - at.y) / EDGE : 0;
        if (moving && speed) { sc.scrollTop += Math.max(-1, Math.min(1, speed)) * 16; step(); }
        frame = requestAnimationFrame(edge);
      };
      frame = requestAnimationFrame(edge);
      const move = (ev: globalThis.PointerEvent) => { at = { x: ev.clientX, y: ev.clientY }; step(); };
      const end = (ev: globalThis.PointerEvent) => {
        cancelAnimationFrame(frame);
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
        if (moving) drop(id);
        else if (ev.type === "pointerup") select(id, null);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    };

    /** Text grew or shrank after it was placed (a font arrived, or it was written again in place): it keeps its corner and
     *  moves down only if it would now overlap something. Nothing else moves. When its type was just made bigger on purpose,
     *  by him or the student, it keeps its corner and makes room instead: what it now covers moves down. */
    const regrow: ResizeObserverCallback = (entries) => {
      measureTall();
      let next = L.own;
      const placed: Placed[] = [];
      const put = (id: string, rect: Rect) => {
        const t = L.things.find((x) => x.id === id)!;
        next = new Map(next).set(id, { rect, item: t.item, base: t.rect });
        placed.push({ id, rect });
      };
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const id = el.dataset.id;
        const t = id ? L.things.find((x) => x.id === id) : undefined;
        if (!id || !t || !ownHeight(t) || L.drag?.id === id) continue;
        const now = rectNow(t, next);
        if (!now) continue;
        const rows = Math.max(boardRowsOf(t, now.w, el), t.item.place.h ?? 1, floorOf(t));
        if (rows === now.h) continue;
        // So does a drawing he adds to: it stays where it is, and what it now covers moves down.
        if (t.item.type !== "sketch" && performance.now() - (L.sizedAt.get(id) ?? -Infinity) > SIZED_MS) {
          put(id, settle({ ...now, h: rows }, placedOf(L.things, next, id)));
          continue;
        }
        const rect = { ...now, h: rows };
        put(id, rect);
        for (const p of makeRoom({ id, rect }, placedOf(L.things, next, id))) put(p.id, p.rect);
      }
      if (!placed.length) return;
      putOwn(next);
      for (const { id, rect } of placed) emit({ type: "placed", id, rect });
      const newest = follow.current.newest;
      if (newest && placed.some((p) => p.id === newest)) followSoon(newest);
    };

    const on: ThingHandlers = {
      box: (id, el) => { if (el) boxes.current.set(id, el); else boxes.current.delete(id); },
      content: (id, el) => {
        const old = contents.current.get(id);
        if (old && old !== el) grow.current?.unobserve(old);
        if (!el) { contents.current.delete(id); return; }
        contents.current.set(id, el);
        grow.current?.observe(el);
      },
      gripDown: (id, e) => {
        const t = L.things.find((x) => x.id === id);
        const origin = t && rectNow(t, L.own);
        if (!origin) return;
        const o = rectPx(origin);
        track(id, e, (dx, dy) => dragTo(id, "pointer", origin, o.left + dx, o.top + dy));
      },
      cornerDown: (id, e) => {
        const t = L.things.find((x) => x.id === id);
        const origin = t && rectNow(t, L.own);
        if (!origin) return;
        const o = rectPx(origin);
        track(id, e, (dx, dy) => resizeTo(id, "pointer", origin, (o.width + dx) / COLUMN_PX, (o.height + dy) / ROW_PX));
      },
      keyDown: (id, e) => {
        if (e.target !== e.currentTarget) return;
        let d = L.drag?.id === id && L.drag.via === "keys" ? L.drag : null;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (d) drop(id);
          else select(L.selected.id === id ? null : id, null);
          return;
        }
        if (e.key === "Escape" && d) {
          e.stopPropagation();
          clearTimeout(keysTimer.current);
          putDrag(null);
          return;
        }
        const t = L.things.find((x) => x.id === id);
        if (!t || L.selected.id !== id) return;
        // Delete rubs out a line of their own that they picked.
        if ((e.key === "Delete" || e.key === "Backspace") && L.selected.text) {
          e.preventDefault();
          rubbed(id, L.selected.text);
          select(null, null);
          return;
        }
        // + and - make its type bigger or smaller.
        if (e.key === "+" || e.key === "=" || e.key === "-") {
          e.preventDefault();
          const size = stepSize(sizeNow(t, L.sizes), e.key === "-" ? -1 : 1);
          if (size) sized(id, size);
          return;
        }
        // The arrows move it; with Shift they resize it from its corner.
        const step = ARROWS[e.key];
        // On a narrow board things have no place of their own to move to: the arrows scroll it.
        if (!step || L.view) return;
        e.preventDefault();
        const mode = e.shiftKey ? "resize" : "move";
        if (d && d.mode !== mode) { drop(id); d = null; }
        const origin = d?.origin ?? rectNow(t, L.own);
        if (!origin) return;
        if (mode === "resize") {
          resizeTo(id, "keys", origin, (d?.target.w ?? origin.w) + step[0], (d?.want ?? origin.h) + step[1]);
        } else {
          const from = d ? snap(d.x, d.y, origin.w) : origin;
          const col = Math.min(BOARD_COLUMNS - origin.w + 1, Math.max(1, from.col + step[0]));
          const row = Math.max(1, from.row + step[1]);
          const px = rectPx({ ...origin, col, row });
          dragTo(id, "keys", origin, px.left, px.top);
        }
        clearTimeout(keysTimer.current);
        keysTimer.current = window.setTimeout(() => drop(id), KEYS_SETTLE_MS);
        requestAnimationFrame(() => reveal(id, "auto"));
      },
      reach: (id) => putTools(id),
      blur: (id) => { if (L.drag?.id === id && L.drag.via === "keys") drop(id); },
      widget: (id, e: WidgetEvent) => {
        // Taking hold of a widget selects it, as a click on any other thing does.
        if (e.type === "touch") { L.props.onTouch?.(id); select(id, null); return; }
        if (e.type === "answer") { emit({ type: "answered", id, at: Date.now(), answer: e.answer }); return; }
        // state, mark and parts are step 2's (lane interface): the player takes them from the frame, not the board.
        if (e.type !== "ready" && e.type !== "failed") return;
        const t = L.things.find((x) => x.id === id);
        if (t?.item.type !== "widget") return;
        const spec = t.item.widget;
        // Said once is enough: also when the board is opened again and its frame loads again, as the page already knows it.
        const was = L.said.get(id);
        if (was ? was.spec === spec && was.state === e.type : t.status === e.type) return;
        L.said = new Map(L.said).set(id, { spec, state: e.type });
        setSaid(L.said);
        emit({ type: "widget", id, state: e.type, error: e.type === "failed" ? e.error.slice(0, 300) : null });
      },
      sized,
      save: (id) => emit({ type: "pressed", button: "save", id }),
      focus: (id) => {
        if (L.things.find((x) => x.id === id)?.item.type !== "widget") setAlone(id);
        emit({ type: "pressed", button: "focus", id });
      },
    };

    return {
      drew, rubbed,
      elements: (id: string) => { const box = boxes.current.get(id); return box ? { box, content: contents.current.get(id) ?? box } : null; },
      penAt: (at: { x: number; y: number } | null) => L.props.onPen?.(at),
      on, collect, pumpRects, reveal, followSoon, select, putOwn, regrow, measureTall, putTools,
      undo: () => { const last = inkIn(L.things).at(-1); if (last) rubbed(last.thing, last.stroke); },
      /** His words got higher, or the slide came in beside the board: what is newest is still in view above them, unless the student is looking somewhere else. */
      clear: () => {
        const id = follow.current.on ? keptInView(follow.current.newest, L.things.filter(seenAt).map((t) => t.id), inView) : null;
        if (id) reveal(id);
      },
      /** The board changed size (the layout switch): once the newest thing is in view, it is followed again. */
      recheck: () => {
        const newest = follow.current.newest;
        if (follow.current.on || (newest && !inView(newest))) return;
        follow.current.on = true;
        setUnseen(null);
      },
      /** The student scrolled: they follow the newest thing again once it's in view, and stop when it isn't. */
      scrolled: () => {
        pumpRects(0);
        if (performance.now() - follow.current.userAt > USER_SCROLL_MS) return;
        const sc = scroller.current;
        const newest = follow.current.newest;
        const atEnd = !!sc && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4;
        follow.current.on = !newest || inView(newest) || atEnd;
        if (follow.current.on) setUnseen(null);
      },
      /** They take up the pen, or put it on the board: he stops talking, as for any touch. */
      touchNothing: () => L.props.onTouch?.(null),
      touch: (e: PointerEvent<HTMLElement>) => L.props.onTouch?.(thingOf(e.target)?.dataset.thing ?? null),
      /** A press on the board ended: words selected in a thing, a thing, or nothing (the empty board). */
      released: (e: PointerEvent<HTMLElement>) => {
        // The handles select on their own, and the tools are things to do, not things to pick.
        if (e.button !== 0 || (e.target instanceof Element && e.target.closest(".bd-grip, .bd-corner, .bd-tools"))) return;
        const sel = window.getSelection();
        const picked = sel && !sel.isCollapsed ? sel.toString().trim() : "";
        const node = picked ? sel!.anchorNode : null;
        const anchor = thingOf(node instanceof Element ? node : node?.parentElement ?? null);
        if (anchor?.dataset.thing) { select(anchor.dataset.thing, picked.slice(0, 2000)); return; }
        // One stroke of a drawing, or one line of their own pen on something: by its name.
        const part = e.target instanceof Element ? e.target.closest<HTMLElement | SVGElement>("[data-stroke], [data-label]") : null;
        select(thingOf(e.target)?.dataset.thing ?? null, null, part?.dataset.stroke ?? part?.dataset.label ?? null);
      },
      escape: () => { window.getSelection()?.removeAllRanges(); setPen(null); select(null, null); },
      press: (button: "return" | "full" | "half") => {
        emit({ type: "pressed", button, id: null });
        if (button === "return") L.props.onReturn();
        else L.props.onLayout(button);
      },
    };
  }, []);

  // The board's size on the screen. Measured before the first paint, so nothing shows at the wrong scale.
  useLayoutEffect(() => {
    const sc = scroller.current, beside = slideBox.current;
    if (!sc || !beside) return;
    const measure = () => {
      // While the slide comes in, the board is laid out for the width it will have, and moves there once: a layout for every width
      // on the way would go through ones that nobody asked for.
      const move = beside.getAnimations?.()[0], now = move?.currentTime, end = Number(move?.effect?.getComputedTiming().endTime);
      if (move) move.currentTime = end - 0.01;
      const [width, height] = [sc.clientWidth, sc.clientHeight];
      if (move) move.currentTime = now ?? 0;
      setSwitching(!!move);
      setPane((was) => (was.width === width && was.height === height ? was : { width, height }));
    };
    measure();
    const ro = new ResizeObserver(() => { measure(); api.pumpRects(0); requestAnimationFrame(api.recheck); });
    ro.observe(sc);
    return () => ro.disconnect();
  }, [api, layout]);

  // Things without a place get one: each is measured where it would go (unseen), then placed in the order he wrote them, so
  // the next one is placed below the real height of the one before.
  useLayoutEffect(() => {
    const L = live.current;
    const todo = things.filter((t) => !rectNow(t, L.own) && !early?.includes(t.id)).sort((a, b) => (a.wrote ?? 0) - (b.wrote ?? 0));
    if (!todo.length) return;
    const placed = placedOf(things, L.own);
    const next = new Map(L.own);
    const events: BoardEvent[] = [];
    for (const t of todo) {
      const el = contents.current.get(t.id);
      const rows = ownHeight(t) ? (el ? rowsFor(el.offsetHeight) : undefined) : (t.item.place.h ?? WIDGET_ROWS);
      const rect = resolvePlace(t.item.place, placed, rows);
      placed.push({ id: t.id, rect });
      next.set(t.id, { rect, item: t.item, base: t.rect });
      events.push({ type: "placed", id: t.id, rect });
    }
    api.putOwn(next);
    events.forEach((e) => L.props.onEvent(e));
    api.followSoon(todo[todo.length - 1].id);
  }, [things, own, api, early]);

  // On a narrow board each thing is as tall as it came out at the width it got.
  useLayoutEffect(() => { api.measureTall(); });

  // When a thing's type size changes, his or the student's: for a moment, its text growing is that change (see regrow).
  useLayoutEffect(() => {
    const L = live.current;
    for (const t of things) {
      const size = sizeNow(t, sizes);
      const was = L.shownSizes.get(t.id);
      if (was && was !== size) L.sizedAt.set(t.id, performance.now());
      L.shownSizes.set(t.id, size);
    }
  }, [things, sizes]);

  // The student's own scrolling, told apart from the board's.
  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const mark = () => { follow.current.userAt = performance.now(); };
    const key = (e: globalThis.KeyboardEvent) => { if (SCROLL_KEYS.has(e.key)) mark(); };
    const bar = (e: globalThis.PointerEvent) => { if (e.target === sc) mark(); };
    sc.addEventListener("wheel", mark, { passive: true });
    sc.addEventListener("touchmove", mark, { passive: true });
    sc.addEventListener("keydown", key);
    sc.addEventListener("pointerdown", bar);
    sc.addEventListener("scroll", api.scrolled, { passive: true });
    return () => {
      sc.removeEventListener("wheel", mark);
      sc.removeEventListener("touchmove", mark);
      sc.removeEventListener("keydown", key);
      sc.removeEventListener("pointerdown", bar);
      sc.removeEventListener("scroll", api.scrolled);
    };
  }, [api]);

  // After every change, where things are on the screen; for a moment longer while moves and the layout switch animate.
  useEffect(() => { api.pumpRects(600); api.putTools(); });
  useEffect(() => { api.clear(); }, [api, covered]);
  useUndoKey(!!pen, api.undo);
  useEffect(() => {
    const p = pump.current;
    return () => { cancelAnimationFrame(p.frame); p.frame = 0; clearTimeout(keysTimer.current); };
  }, []);
  // The letters of a formula come after the page, and have another width than those that stand in for them: then it is measured anew
  // where the words are, also if no height changed.
  useEffect(() => {
    const again = () => { inks.current = new WeakMap(); api.pumpRects(0); api.putTools(); };
    document.fonts.addEventListener("loadingdone", again);
    return () => document.fonts.removeEventListener("loadingdone", again);
  }, [api]);
  // Text that changes height after it was placed. Elements that came before this ran are observed here, later ones as they come.
  useEffect(() => {
    const ro = new ResizeObserver(api.regrow);
    grow.current = ro;
    for (const el of contents.current.values()) ro.observe(el);
    return () => { ro.disconnect(); grow.current = null; };
  }, [api]);

  useImperativeHandle(ref, () => ({
    rectOf: (id) => api.collect()[id] ?? null,
    rects: api.collect,
    reveal: (id) => api.reveal(id),
  }), [api]);

  const placedNow = view ? [...view.rects].map(([id, rect]) => ({ id, rect })) : placedOf(things, own);
  const fill = scale ? Math.floor(((viewHeight - 24) / scale - fit.top - PAD_BOTTOM) / ROW_PX) - SPARE_ROWS : 0;
  const rows = Math.max(boardRows(placedNow), drag ? bottom(drag.target) : 0, fill) + SPARE_ROWS;
  const list: { thing: BoardThing; gone: Rect | null }[] = shown.map((thing) => ({ thing, gone: null }));
  if (!view) for (const l of leaving) {
    const i = l.after ? list.findIndex((x) => x.thing.id === l.after) + 1 : 0;
    list.splice(i, 0, { thing: l.thing, gone: l.rect });
  }
  const stateOf = (t: BoardThing): WidgetState => {
    const s = said.get(t.id);
    return s && t.item.type === "widget" && s.spec === t.item.widget ? s.state : t.status;
  };
  const ghost = drag && rectPx(drag.target);
  const focused = shown.find((t) => t.id === (focus ?? alone));
  const talked = speaking ? splitPart(speaking) : null, pointed = pointing ? splitPart(pointing) : null;
  const mine = pen ? inkIn(things) : [], isFull = mine.length >= MOST_PEN_LINES;

  return (
    <WidgetChannel value={widgets}>
    <div className="bd-root" data-layout={layout} data-switching={switching ? "" : undefined} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Escape") api.escape(); }}>
      <section ref={slideBox} className="bd-slide" onTransitionEnd={(e) => { if (e.target === e.currentTarget) { setSwitching(false); api.clear(); } }} inert={layout !== "half"} aria-label={words.slide}>
        {slide && <div className="bd-slide-box">{slide}</div>}
      </section>
      <section className="bd-pane" aria-label={board.title} data-narrow={narrow ? "" : undefined} data-pen={pen ?? undefined} style={{ ["--covered" as string]: `${covered}px` }}>
        <header className="bd-bar">
          <h2 className="bd-title">{board.title}</h2>
          {pen && (
            <>
              <p className="bd-pen-hint" data-full={isFull ? "" : undefined} role={isFull ? "status" : undefined}>{isFull ? words.penFull : words.penHint}</p>
              <div className="bd-pen-tools" role="toolbar" aria-label={words.pen}>
                <button type="button" disabled={!mine.length} onClick={api.undo}>{words.undo}</button>
                <button type="button" aria-pressed={pen === "rub"} disabled={!mine.length && pen !== "rub"} onClick={() => setPen(pen === "rub" ? "draw" : "rub")}>{words.rubOut}</button>
              </div>
            </>
          )}
          <button type="button" className="bd-draw-button" data-on={pen ? "" : undefined} title={pen ? words.penDone : words.penHint} aria-label={pen ? words.penDone : words.pen}
            onClick={() => { setPen(pen ? null : "draw"); if (!pen) api.touchNothing(); }}>
            <BoardIcon name="pen" /><span>{pen ? words.penDone : words.pen}</span>
          </button>
          <div className="bd-switch bd-papers" role="group" aria-label={words.paper}>
            {PAPERS.map((p) => (
              <button key={p} type="button" data-paper-option={p} aria-pressed={paper === p} aria-label={words.papers[p]} title={words.papers[p]} className="bd-icon" onClick={() => setPaper(p)}>
                <BoardIcon name={p} />
              </button>
            ))}
          </div>
          <div className="bd-switch" role="group" aria-label={words.layouts}>
            {(["full", "half"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={layout === l} aria-label={words[l]} title={words[l]} onClick={() => { if (layout !== l) api.press(l); }}>
                <BoardIcon name={l} /><span>{words[l]}</span>
              </button>
            ))}
          </div>
          <button type="button" className="bd-return" aria-label={words.back} onClick={() => api.press("return")}>
            <BoardIcon name="back" /><span>{words.back}</span>
          </button>
        </header>
        <div ref={scroller} className="bd-scroll">
          {scale > 0 && (
            <div ref={sheet} className="bd-sheet" data-paper={paper}
              style={{ width: (fit.left + columns * COLUMN_PX + fit.right) * scale, height: (fit.top + rows * ROW_PX + PAD_BOTTOM) * scale,
                ["--row" as string]: `${ROW_PX * scale}px`, ["--ox" as string]: `${fit.left * scale}px`, ["--oy" as string]: `${fit.top * scale}px` }}>
              <div className="bd-canvas" data-dragging={drag ? "" : undefined}
                style={{ width: columns * COLUMN_PX, height: rows * ROW_PX, ["--col" as string]: `${COLUMN_PX}px`, transform: `translate(${fit.left * scale}px, ${fit.top * scale}px) scale(${scale})`, ["--s" as string]: scale }}
                onPointerDown={api.touch} onPointerUp={api.released}>
                <div className="bd-columns" aria-hidden />
                {ghost && <div className="bd-ghost" aria-hidden style={{ transform: `translate(${ghost.left}px, ${ghost.top}px)`, width: ghost.width, height: ghost.height }} />}
                {list.map(({ thing, gone }) => {
                  const dragged = drag?.id === thing.id ? drag : null;
                  const resizing = dragged?.mode === "resize";
                  return (
                    <ThingBox key={thing.id} thing={thing} rect={gone ?? (resizing ? dragged.target : view ? view.rects.get(thing.id) ?? null : rectNow(thing, own))}
                      at={dragged && !resizing ? { x: dragged.x, y: dragged.y } : null} size={sizeNow(thing, sizes)} scale={scale}
                      widgetState={stateOf(thing)} arriving={!!arriving?.includes(thing.id)} selected={!gone && selected?.id === thing.id}
                      part={talked?.id === thing.id ? talked.part : pointed?.id === thing.id ? pointed.part : null} picked={selected?.id === thing.id ? selected.part : null}
                      speaking={!gone && talked?.id === thing.id} pointing={!gone && pointed?.id === thing.id} him={!gone && thing.id === (at ?? things[0]?.id)} dragging={!!dragged}
                      resizing={resizing} leaving={!!gone} on={api.on} onPen={api.penAt} />
                  );
                })}
                <Arrows things={shown} elements={api.elements} scale={scale} />
                {pen && <PenLayer mode={pen} scale={scale} paper={{ ...fit, bottom: PAD_BOTTOM }} onStart={api.touchNothing} onLine={api.drew} onRub={api.rubbed} />}
              </div>
            </div>
          )}
        </div>
        {unseen && (
          <button type="button" className="bd-newest" onClick={() => {
            follow.current.on = true;
            setUnseen(null);
            if (follow.current.newest) api.reveal(follow.current.newest);
          }}>
            {words.newest} <span aria-hidden>{unseen === "above" ? "↑" : "↓"}</span>
          </button>
        )}
      </section>
      {focused && (
        <Focused thing={focused} size={sizeNow(focused, sizes)}
          onClose={() => { setAlone(null); props.onEvent({ type: "pressed", button: "focus", id: null }); }}
          onTry={(answer) => props.onEvent({ type: "answered", id: focused.id, at: Date.now(), answer })} />
      )}
    </div>
    </WidgetChannel>
  );
}
