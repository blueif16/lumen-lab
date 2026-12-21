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
// - Things in `early` (widgets built ahead of his voice) are on the board unplaced: drawn unseen, as anything is while it is
//   measured, in nobody's way, with their frame already running. Once they leave `early` they are placed like anything new.
import {
  useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent, type PointerEvent, type ReactNode, type Ref,
} from "react";
import { boardRows, bottom, rectPx, resolvePlace, rowsFor, settle, snap, type Placed } from "@/lib/board/place";
import {
  BOARD_COLUMNS, BOARD_WIDTH_PX, COLUMN_PX, ROW_PX,
  type Board, type BoardEvent, type BoardLayout, type BoardThing, type Rect, type Thing, type WidgetEvent, type WidgetSpec,
} from "@/lib/board/types";
import type { StyleTokens } from "@/lib/types";
import "./board.css";
import { BoardIcon } from "./icons";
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
  /** In the order they came. */
  things: readonly BoardThing[];
  layout: BoardLayout;
  /** The slide the board was opened from, on the left in the half layout. It stays mounted in both layouts. */
  slide?: ReactNode;
  /** The thing he is talking about now: marked quietly. */
  speaking?: string | null;
  /** The thing he is pointing at. */
  pointing?: string | null;
  tokens: StyleTokens;
  /** Widgets whose turn has come while their item is still being written: the card only, no frame yet. */
  arriving?: readonly string[];
  /** Widgets built ahead of his voice: not placed, so unseen and in nobody's way, until they leave this list. */
  early?: readonly string[];
  onEvent: (e: BoardEvent) => void;
  onReturn: () => void;
  onLayout: (layout: BoardLayout) => void;
  /** Where each thing is on the screen, whenever that changes: layout, scrolling, dragging, a resize. */
  onRects?: (rects: Record<string, DOMRect>) => void;
  /** A tap on the board (id null) or on a thing, a widget included: his voice stops, as on a slide. */
  onTouch?: (id: string | null) => void;
  ref?: Ref<BoardViewHandle>;
}

/** Board pixels of sheet around the 12 columns. */
const PAD = { x: 64, top: 40, bottom: 72 };
/** Screen pixels between the sheet and the sides of the pane (the scroller's own padding, in board.css). */
const GUTTER = 24;
/** Empty rows below the last thing: room to write on and to drag things to. */
const SPARE_ROWS = 4;
/** A widget that didn't say how tall it is. */
export const WIDGET_ROWS = 8;
/** Screen pixels the pointer moves before a press on the handle becomes a drag. */
const DRAG_START = 4;
/** After the last arrow key, a thing moved with the keyboard is put down. */
const KEYS_SETTLE_MS = 700;
/** For this long after a wheel, a touch or a key, scrolling is the student's own. */
const USER_SCROLL_MS = 900;
/** Screen pixels from the top or bottom of the board where a dragged thing scrolls it. */
const EDGE = 56;

interface Own { rect: Rect; item: Thing; base: Rect | null }
type OwnMap = ReadonlyMap<string, Own>;
interface Drag { id: string; via: "pointer" | "keys"; origin: Rect; x: number; y: number; target: Rect }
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
const placedOf = (things: readonly BoardThing[], own: OwnMap, except?: string): Placed[] =>
  things.flatMap((t) => {
    const rect = t.id === except ? null : rectNow(t, own);
    return rect ? [{ id: t.id, rect }] : [];
  });
/** Fitted to the pane, and never above 1: on a wide screen the sheet stays its own size, in the middle. */
const scaleFor = (width: number) => Math.min(1, Math.max(0.05, (width - 2 * GUTTER) / (BOARD_WIDTH_PX + 2 * PAD.x)));
const thingOf = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>("[data-thing]") : null);
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

export function BoardView(props: BoardViewProps) {
  const { board, things, layout, slide, speaking = null, pointing = null, tokens, arriving, early, ref } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [viewHeight, setViewHeight] = useState(0);
  const [own, setOwn] = useState<OwnMap>(() => new Map());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(() => new Map());
  const [unseen, setUnseen] = useState<"above" | "below" | null>(null);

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

  // What the handlers read. They run outside rendering, so they read the newest values from here.
  const live = useRef({ props, things, own, drag, said, scale, selected: { id: null as string | null, text: null as string | null } });
  useLayoutEffect(() => { Object.assign(live.current, { props, things, scale }); });
  const boxes = useRef(new Map<string, HTMLElement>());
  const contents = useRef(new Map<string, HTMLElement>());
  const grow = useRef<ResizeObserver | null>(null);
  const follow = useRef({ on: true, userAt: 0, newest: null as string | null });
  const pump = useRef({ until: 0, frame: 0, last: "" });
  const keysTimer = useRef(0);

  const api = useMemo(() => {
    const L = live.current;
    const emit = (e: BoardEvent) => L.props.onEvent(e);
    const putOwn = (next: OwnMap) => { L.own = next; setOwn(next); };
    const putDrag = (next: Drag | null) => { L.drag = next; setDrag(next); };

    const collect = () => {
      const out: Record<string, DOMRect> = {};
      for (const [id, el] of boxes.current) if (!("measuring" in el.dataset) && !("leaving" in el.dataset)) out[id] = el.getBoundingClientRect();
      return out;
    };
    const emitRects = () => {
      if (!L.props.onRects) return;
      const out = collect();
      const sig = Object.entries(out).map(([id, r]) => `${id}:${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`).join(";");
      if (sig === pump.current.last) return;
      pump.current.last = sig;
      L.props.onRects(out);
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
      const rect = t && rectNow(t, L.own);
      if (!sc || !sh || !rect) return null;
      const px = rectPx(rect);
      const top = sh.offsetTop + (PAD.top + px.top) * L.scale;
      return { top, bottom: top + px.height * L.scale, sc };
    };
    const inView = (id: string) => {
      const s = span(id);
      return !s || (s.bottom > s.sc.scrollTop + 8 && s.top < s.sc.scrollTop + s.sc.clientHeight - 8);
    };
    const reveal = (id: string, behavior: ScrollBehavior = "smooth") => {
      const s = span(id);
      if (!s) return;
      const { sc } = s;
      const margin = 2 * ROW_PX * L.scale + 12;
      let top = sc.scrollTop;
      if (s.bottom + margin > top + sc.clientHeight) top = s.bottom + margin - sc.clientHeight;
      if (s.top - margin < top) top = s.top - margin;
      top = Math.max(0, top);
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

    const select = (id: string | null, text: string | null) => {
      const last = L.selected;
      if (last.id === id && last.text === text) return;
      L.selected = { id, text };
      setSelected(id);
      emit({ type: "selected", id, text });
    };

    const drop = (id: string) => {
      const d = L.drag;
      if (!d || d.id !== id) return;
      clearTimeout(keysTimer.current);
      putDrag(null);
      const t = L.things.find((x) => x.id === id);
      if (!t || same(d.target, d.origin)) return;
      putOwn(new Map(L.own).set(id, { rect: d.target, item: t.item, base: t.rect }));
      emit({ type: "moved", id, rect: d.target });
    };
    const dragTo = (id: string, via: Drag["via"], origin: Rect, x: number, y: number) => {
      const cell = snap(x, y, origin.w);
      const target = settle({ ...origin, ...cell }, placedOf(L.things, L.own, id));
      putDrag({ id, via, origin, x, y, target });
    };

    /** Text grew or shrank after it was placed (a font arrived, or it was written again in place): it keeps its corner and
     *  moves down only if it would now overlap something. Nothing else moves. */
    const regrow: ResizeObserverCallback = (entries) => {
      let next = L.own;
      const placed: BoardEvent[] = [];
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const id = el.dataset.id;
        const t = id ? L.things.find((x) => x.id === id) : undefined;
        if (!id || !t || t.item.type !== "write" || L.drag?.id === id) continue;
        const now = rectNow(t, next);
        if (!now) continue;
        const rows = Math.max(rowsFor(el.offsetHeight), t.item.place.h ?? 1);
        if (rows === now.h) continue;
        const rect = settle({ ...now, h: rows }, placedOf(L.things, next, id));
        next = new Map(next).set(id, { rect, item: t.item, base: t.rect });
        placed.push({ type: "placed", id, rect });
      }
      if (!placed.length) return;
      putOwn(next);
      placed.forEach(emit);
      const newest = follow.current.newest;
      if (newest && placed.some((e) => e.type === "placed" && e.id === newest)) followSoon(newest);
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
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        L.props.onTouch?.(id);
        const t = L.things.find((x) => x.id === id);
        const origin = t && rectNow(t, L.own);
        const sc = scroller.current;
        if (!origin || !sc) return;
        if (L.drag) drop(L.drag.id);
        const grip = e.currentTarget;
        grip.setPointerCapture(e.pointerId);
        const start = { x: e.clientX, y: e.clientY, top: sc.scrollTop };
        const o = rectPx(origin);
        let at = { x: e.clientX, y: e.clientY };
        let moving = false;
        let frame = 0;
        const update = () => {
          if (!moving && Math.hypot(at.x - start.x, at.y - start.y) < DRAG_START) return;
          moving = true;
          const s = L.scale;
          dragTo(id, "pointer", origin, o.left + (at.x - start.x) / s, o.top + (at.y - start.y + sc.scrollTop - start.top) / s);
        };
        // Near the top or bottom edge, the board scrolls under the dragged thing.
        const edge = () => {
          const v = sc.getBoundingClientRect();
          const speed = at.y > v.bottom - EDGE ? (at.y - v.bottom + EDGE) / EDGE : at.y < v.top + EDGE ? -(v.top + EDGE - at.y) / EDGE : 0;
          if (moving && speed) { sc.scrollTop += Math.max(-1, Math.min(1, speed)) * 16; update(); }
          frame = requestAnimationFrame(edge);
        };
        frame = requestAnimationFrame(edge);
        const move = (ev: globalThis.PointerEvent) => { at = { x: ev.clientX, y: ev.clientY }; update(); };
        const end = (ev: globalThis.PointerEvent) => {
          cancelAnimationFrame(frame);
          grip.removeEventListener("pointermove", move);
          grip.removeEventListener("pointerup", end);
          grip.removeEventListener("pointercancel", end);
          if (moving) drop(id);
          else if (ev.type === "pointerup") select(id, null);
        };
        grip.addEventListener("pointermove", move);
        grip.addEventListener("pointerup", end);
        grip.addEventListener("pointercancel", end);
      },
      keyDown: (id, e) => {
        if (e.target !== e.currentTarget) return;
        const d = L.drag?.id === id && L.drag.via === "keys" ? L.drag : null;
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
        const step = ARROWS[e.key];
        if (!step || L.selected.id !== id) return;
        e.preventDefault();
        const t = L.things.find((x) => x.id === id);
        const origin = d?.origin ?? (t && rectNow(t, L.own));
        if (!origin) return;
        const from = d ? snap(d.x, d.y, origin.w) : origin;
        const col = Math.min(BOARD_COLUMNS - origin.w + 1, Math.max(1, from.col + step[0]));
        const row = Math.max(1, from.row + step[1]);
        const px = rectPx({ ...origin, col, row });
        dragTo(id, "keys", origin, px.left, px.top);
        clearTimeout(keysTimer.current);
        keysTimer.current = window.setTimeout(() => drop(id), KEYS_SETTLE_MS);
        requestAnimationFrame(() => reveal(id, "auto"));
      },
      blur: (id) => { if (L.drag?.id === id && L.drag.via === "keys") drop(id); },
      widget: (id, e: WidgetEvent) => {
        if (e.type === "touch") { L.props.onTouch?.(id); return; }
        // state, mark and parts are step 2's (lane interface): the player takes them from the frame, not the board.
        if (e.type !== "ready" && e.type !== "failed") return;
        const t = L.things.find((x) => x.id === id);
        if (t?.item.type !== "widget") return;
        const spec = t.item.widget;
        const was = L.said.get(id);
        if (was && was.spec === spec && was.state === e.type) return;
        L.said = new Map(L.said).set(id, { spec, state: e.type });
        setSaid(L.said);
        emit({ type: "widget", id, state: e.type, error: e.type === "failed" ? e.error.slice(0, 300) : null });
      },
      save: (id) => emit({ type: "pressed", button: "save", id }),
      focus: (id) => emit({ type: "pressed", button: "focus", id }),
    };

    return {
      on, collect, pumpRects, reveal, followSoon, select, putOwn, regrow,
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
      touch: (e: PointerEvent<HTMLElement>) => L.props.onTouch?.(thingOf(e.target)?.dataset.thing ?? null),
      /** A press on the board ended: words selected in a thing, a thing, or nothing (the empty board). */
      released: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0 || (e.target instanceof Element && e.target.closest(".bd-grip"))) return;
        const sel = window.getSelection();
        const picked = sel && !sel.isCollapsed ? sel.toString().trim() : "";
        const node = picked ? sel!.anchorNode : null;
        const anchor = thingOf(node instanceof Element ? node : node?.parentElement ?? null);
        if (anchor?.dataset.thing) { select(anchor.dataset.thing, picked.slice(0, 2000)); return; }
        select(thingOf(e.target)?.dataset.thing ?? null, null);
      },
      escape: () => { window.getSelection()?.removeAllRanges(); select(null, null); },
      press: (button: "return" | "full" | "half") => {
        emit({ type: "pressed", button, id: null });
        if (button === "return") L.props.onReturn();
        else L.props.onLayout(button);
      },
    };
  }, []);

  // The board's size on the screen. Measured before the first paint, so nothing shows at the wrong scale.
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const measure = () => { setScale(scaleFor(sc.clientWidth)); setViewHeight(sc.clientHeight); };
    measure();
    const ro = new ResizeObserver(() => { measure(); api.pumpRects(0); requestAnimationFrame(api.recheck); });
    ro.observe(sc);
    return () => ro.disconnect();
  }, [api]);

  // Things without a place get one: each is measured where it would go (unseen), then placed in the order they came, so
  // the next one is placed below the real height of the one before.
  useLayoutEffect(() => {
    const L = live.current;
    const todo = things.filter((t) => !rectNow(t, L.own) && !early?.includes(t.id));
    if (!todo.length) return;
    const placed = placedOf(things, L.own);
    const next = new Map(L.own);
    const events: BoardEvent[] = [];
    for (const t of todo) {
      const el = contents.current.get(t.id);
      const rows = t.item.type === "write" ? (el ? rowsFor(el.offsetHeight) : undefined) : (t.item.place.h ?? WIDGET_ROWS);
      const rect = resolvePlace(t.item.place, placed, rows);
      placed.push({ id: t.id, rect });
      next.set(t.id, { rect, item: t.item, base: t.rect });
      events.push({ type: "placed", id: t.id, rect });
    }
    api.putOwn(next);
    events.forEach((e) => L.props.onEvent(e));
    api.followSoon(todo[todo.length - 1].id);
  }, [things, own, api, early]);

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
  useEffect(() => { api.pumpRects(600); });
  useEffect(() => {
    const p = pump.current;
    return () => { cancelAnimationFrame(p.frame); p.frame = 0; clearTimeout(keysTimer.current); };
  }, []);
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

  const placedNow = placedOf(things, own);
  const fill = scale ? Math.floor(((viewHeight - 24) / scale - PAD.top - PAD.bottom) / ROW_PX) - SPARE_ROWS : 0;
  const rows = Math.max(boardRows(placedNow), drag ? bottom(drag.target) : 0, fill) + SPARE_ROWS;
  const list: { thing: BoardThing; gone: Rect | null }[] = things.map((thing) => ({ thing, gone: null }));
  for (const l of leaving) {
    const i = l.after ? list.findIndex((x) => x.thing.id === l.after) + 1 : 0;
    list.splice(i, 0, { thing: l.thing, gone: l.rect });
  }
  const stateOf = (t: BoardThing): WidgetState => {
    const s = said.get(t.id);
    return s && t.item.type === "widget" && s.spec === t.item.widget ? s.state : t.status;
  };
  const ghost = drag && rectPx(drag.target);

  return (
    <div className="bd-root" data-layout={layout} onKeyDown={(e: KeyboardEvent) => { if (e.key === "Escape") api.escape(); }}>
      <section className="bd-slide" inert={layout !== "half"} aria-label={words.slide}>
        {slide && <div className="bd-slide-box">{slide}</div>}
      </section>
      <section className="bd-pane" aria-label={board.title}>
        <header className="bd-bar">
          <h2 className="bd-title"><small>{words.board}</small>{board.title}</h2>
          <div className="bd-switch" role="group" aria-label={words.layouts}>
            {(["full", "half"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={layout === l} onClick={() => { if (layout !== l) api.press(l); }}>
                <BoardIcon name={l} />{words[l]}
              </button>
            ))}
          </div>
          <button type="button" className="bd-return" onClick={() => api.press("return")}>
            <BoardIcon name="back" />{words.back}
          </button>
        </header>
        <div ref={scroller} className="bd-scroll">
          {scale > 0 && (
            <div ref={sheet} className="bd-sheet" style={{ width: (BOARD_WIDTH_PX + 2 * PAD.x) * scale, height: (PAD.top + rows * ROW_PX + PAD.bottom) * scale }}>
              <div className="bd-canvas" data-dragging={drag ? "" : undefined}
                style={{ width: BOARD_WIDTH_PX, height: rows * ROW_PX, ["--col" as string]: `${COLUMN_PX}px`, transform: `translate(${PAD.x * scale}px, ${PAD.top * scale}px) scale(${scale})`, ["--s" as string]: scale }}
                onPointerDown={api.touch} onPointerUp={api.released}>
                <div className="bd-columns" aria-hidden />
                {ghost && <div className="bd-ghost" aria-hidden style={{ transform: `translate(${ghost.left}px, ${ghost.top}px)`, width: ghost.width, height: ghost.height }} />}
                {list.map(({ thing, gone }) => {
                  const dragged = drag?.id === thing.id ? drag : null;
                  return (
                    <ThingBox key={thing.id} thing={thing} rect={gone ?? rectNow(thing, own)} at={dragged && { x: dragged.x, y: dragged.y }}
                      widgetState={stateOf(thing)} arriving={!!arriving?.includes(thing.id)} selected={!gone && selected === thing.id}
                      speaking={!gone && speaking === thing.id} pointing={!gone && pointing === thing.id} dragging={!!dragged}
                      leaving={!!gone} tokens={tokens} on={api.on} />
                  );
                })}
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
    </div>
  );
}
