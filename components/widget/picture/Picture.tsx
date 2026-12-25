"use client";
// A picture to look into (docs/design/picture.md): zoom and pan, named spots he and the student go to, spots to find first, and
// two states behind a divider. ImageWidget draws the outside and shows this once the picture has its address.
//
// One view (geometry.ts) says which part shows and how large; everything on the stage follows from it, so a mark, its name and
// its outline stay on the thing they belong to while the picture moves.
import { Fragment, useContext, useEffect, useEffectEvent, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type PointerEvent } from "react";
import type { Mark, PartRect, StateValue, WidgetEvent } from "@/lib/board/types";
import { pictureOffers, spotsOf, wayOf, type Box, type ImageMade } from "@/lib/images/schema";
import type { FrameCommand } from "@/lib/widgets/live";
import { WidgetChannel } from "../channel";
import { createDriver, type Driver } from "./driver";
import {
  deepest, dock, fitted, flight, headSize, held, hit, middle, names, nearest, plate, ringOf, sideFor, tagLines, toPicture, toStage, viewOf, viewText,
  WHOLE, zoomed, type Point, type Rect, type Size, type View, type Way,
} from "./geometry";
import { langOf, NOTES, words } from "./words";
import "./picture.css";

type How = "" | "found" | "shown";
/** What was said last: nothing yet, what a spot is, or, beside the place they tapped, that a try missed and which way it is. */
type Said = { kind: "rest" } | { kind: "spot" } | { kind: "miss"; at: Point; way: Way; text: string; n: number };
interface Misses { total: number; streak: number; near: number[] }

/** Misses in a row before he hears of it. */
const STUCK = 4;
const CORNERS = ["lower right", "upper right", "lower left", "upper left"] as const;
const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const TAP_MS = 350;
/** Two states whose shapes differ by more than this don't lie on each other: they stand side by side. */
const SAME_SHAPE = 0.06;

interface Props {
  data: ImageMade;
  id: string;
  marks: Mark[];
  interactive: boolean;
  /** The size of the type in the box's own pixels, and how much the page scales the box. */
  rem: number;
  scale: number;
  box: Size | null;
  state: "building" | "ready" | "failed";
  /** The address of the picture's page, and its name, for "Source: …". */
  from: { href: string; host: string } | null;
  onLoaded: (ok: boolean) => void;
  onEvent: (e: WidgetEvent) => void;
}

const ICON = {
  in: "M10 4.5v11M4.5 10h11",
  out: "M4.5 10h11",
  whole: "M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4",
  tick: "M4.5 10.5l3.6 3.6 7.4-8",
};
const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

/** An outline as a path: an ellipse, or a box with round ends. */
function outline({ x, y, w, h, r }: Rect & { r: number }): string {
  const rx = Math.min(r, w / 2);
  const ry = Math.min(r, h / 2);
  const arc = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`;
  return `M${x + w / 2} ${y}H${x + w - rx}${arc(rx, ry)}V${y + h - ry}${arc(-rx, ry)}H${x + rx}${arc(-rx, -ry)}V${y + ry}${arc(rx, -ry)}Z`;
}

export function Picture({ data, id, marks, interactive, rem, scale, box, state, from, onLoaded, onEvent }: Props) {
  const channel = useContext(WidgetChannel);
  const spots = spotsOf(data);
  const way = wayOf(data);
  const { compare } = data;
  const halves = !!compare && data.source === "generated";
  const src = data.source === "web" ? data.url : `/api/images/${data.asset}`;

  /* ---------- sizes ---------- */

  const [stage, setStage] = useState<Size | null>(null);
  const [loaded, setLoaded] = useState<{ a: Size | null; b: Size | null }>({ a: null, b: null });
  const given = data.source === "generated" ? { w: data.width, h: data.height } : loaded.a;
  const one = given && (halves ? { w: given.w / 2, h: given.h } : given);
  const apart = !!compare && !halves && !!loaded.a && !!loaded.b && Math.abs(loaded.a.w / loaded.a.h / (loaded.b.w / loaded.b.h) - 1) > SAME_SHAPE;
  const gap = rem * 0.5;
  const pane = stage && (apart ? { w: (stage.w - gap) / 2, h: stage.h } : stage);
  // Two pictures side by side each have a pane, and are as large in it as they fit, whole: the view is the pane's.
  const natural = apart ? pane : one;
  const fit = pane && natural && fitted(pane, natural);
  const most = pane && one && fit ? deepest(one, apart ? fitted(pane, one) : fit, scale) : 10;
  const question = data.find ?? null;
  const caption = data.caption ?? null;
  const shape = apart ? { w: loaded.a!.w / loaded.a!.h + loaded.b!.w / loaded.b!.h, h: 1 } : one;
  const side = box && shape ? dock(box, shape, rem, { head: question ?? caption, end: question && caption, spots, search: way === "find" }) : { at: "below" as const, size: 0, list: false, end: false };

  /* ---------- what is going on ---------- */

  const [view, setView] = useState<View>(WHOLE);
  const [moving, setMoving] = useState(false);
  const [open, setOpen] = useState<{ i: number; by: "you" | "him"; wait: number; dim: boolean } | null>(null);
  const [seen, setSeen] = useState<boolean[]>(() => spots.map(() => false));
  const [how, setHow] = useState<How[]>(() => spots.map(() => ""));
  const [said, setSaid] = useState<Said>({ kind: "rest" });
  const [misses, setMisses] = useState<Misses>({ total: 0, streak: 0, near: [] });
  /** What they are to look for, once a hint was given: it stands until they have found it. */
  const [hint, setHint] = useState<number | null>(null);
  /** Going through all of them once more, after the end. */
  const [tour, setTour] = useState(false);
  /** Where they found a spot that is in the picture more than once, when that isn't its clearest place. */
  const [foundAt, setFoundAt] = useState<Record<number, Box>>({});
  const [divider, setDivider] = useState(0.5);
  const [both, setBoth] = useState<{ first: boolean; second: boolean }>({ first: false, second: false });
  const [byThem, setByThem] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [aim, setAim] = useState<Point | null>(null);
  const [tags, setTags] = useState<Record<string, Size>>({});

  const targets = spots.map((s, i) => foundAt[i] ?? s.at);
  const toFind = targets.filter(Boolean).length;
  const got = how.filter(Boolean).length;
  const found = how.filter((h) => h === "found").length;
  const done = way === "find" ? got === toFind : way === "spots" ? seen.every(Boolean) : way === "compare" ? both.first && both.second : false;
  const searching = way === "find" && !done;

  const live = useRef<{
    view: View; goal: View | null; divider: number; raf: { view: number; divider: number }; pointers: Map<number, Point>; grab: Grab | null;
    tap: { at: Point; t: number } | null; aim: Point | null; undo: (() => void) | null;
  }>({ view: WHOLE, goal: null, divider: 0.5, raf: { view: 0, divider: 0 }, pointers: new Map(), grab: null, tap: null, aim: null, undo: null });
  const stageEl = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const imgA = useRef<HTMLImageElement>(null);
  const imgB = useRef<HTMLImageElement>(null);

  /* ---------- moving ---------- */

  const look = (v: View) => {
    if (!pane || !fit) return;
    live.current.view = held(v, pane, fit, most);
    setView(live.current.view);
  };
  /** The view and the divider each move on their own: one doesn't stop the other half way. */
  const run = (what: "view" | "divider", ms: number, step: (t: number) => void, end?: () => void) => {
    cancelAnimationFrame(live.current.raf[what]);
    let t0 = 0;
    const frame = (now: number) => {
      t0 ||= now;
      const t = Math.min(1, (now - t0) / ms);
      step(t);
      if (t < 1) live.current.raf[what] = requestAnimationFrame(frame);
      else end?.();
    };
    live.current.raf[what] = requestAnimationFrame(frame);
  };
  /** A hand on it stops whatever is under way. */
  const halt = () => {
    cancelAnimationFrame(live.current.raf.view);
    live.current.goal = null;
    setMoving(false);
  };
  /** Goes there so the eye can follow. Gives how long that takes. */
  const fly = (to: View): number => {
    if (!pane || !fit) return 0;
    const from = live.current.view;
    const goal = held(to, pane, fit, most);
    if (Math.abs(from.k - goal.k) < 0.01 && Math.hypot(from.cx - goal.cx, from.cy - goal.cy) < 0.004) { halt(); return 0; }
    const f = flight(from, goal, fit, pane);
    live.current.goal = goal;
    setMoving(true);
    run("view", f.ms, (t) => look(f.at(t)), () => { live.current.goal = null; setMoving(false); });
    return f.ms;
  };
  /** Where it is, or is on its way to: pressing twice quickly goes twice as far. */
  const heading = () => live.current.goal ?? live.current.view;
  const slide = (to: number, by: "you" | "him") => {
    const from = live.current.divider;
    run("divider", 420, (t) => part(from + (to - from) * (1 - (1 - t) ** 3), by));
  };
  /** Puts the divider there: 1 shows only the first state, 0 only the second. */
  const part = (to: number, by: "you" | "him") => {
    const d = Math.min(1, Math.max(0, to));
    live.current.divider = d;
    setDivider(d);
    setByThem(by === "you");
    if (d >= 0.9) setBoth((b) => (b.first ? b : { ...b, first: true }));
    if (d <= 0.1) setBoth((b) => (b.second ? b : { ...b, second: true }));
  };

  /* ---------- spots ---------- */

  /** What they had the keys on goes away: the stage takes over, or the next key would go nowhere. */
  const handOver = (gone: string) => { if (document.activeElement?.matches(gone) && stageEl.current?.contains(document.activeElement)) stageEl.current.focus({ preventScroll: true }); };
  /** Goes to a spot and says what it is. In a search it counts as found or shown, and a spot they found stays where they saw it. */
  const visit = (i: number, by: "you" | "him", as?: "found" | "shown") => {
    const s = spots[i];
    if (!s) return;
    const at = targets[i];
    const stay = as === "found";
    const wait = !stay && pane && fit ? fly(at ? viewOf(at, pane, fit, most) : WHOLE) : 0;
    handOver(`[data-spot="${i}"]`);
    if (stay) setMoving(false);
    setOpen({ i, by, wait, dim: !stay });
    setSaid({ kind: "spot" });
    setSeen((l) => l.map((v, j) => v || j === i));
    if (way === "find" && s.at) setHow((l) => l.map((v, j) => (j === i && !v ? as ?? "shown" : v)));
    if (as === "found") setMisses((m) => ({ ...m, streak: 0 }));
    setAim(null);
    setByThem(by === "you");
  };
  const whole = () => {
    handOver("[data-whole]");
    setTour(false);
    setOpen(null);
    setSaid({ kind: "rest" });
    setAim(null);
    fly(WHOLE);
  };
  /** The one after the opened: the next they haven't seen, or simply the next when they go through them again. -1: that was all. */
  const after = (): number => {
    if (tour) return open && open.i < spots.length - 1 ? open.i + 1 : -1;
    if (way === "find") return -1;
    const from = open ? open.i + 1 : 0;
    return spots.map((_, k) => (from + k) % spots.length).find((i) => !seen[i]) ?? -1;
  };
  const next = (by: "you" | "him") => {
    if (!open && done) { setTour(true); return visit(0, by); }
    const i = after();
    if (i < 0) whole();
    else visit(i, by);
  };
  const showOne = (by: "you" | "him") => {
    const i = targets.findIndex((b, j) => b && !how[j]);
    if (i >= 0) visit(i, by, "shown");
  };
  /** They chose a place in the picture: a spot, or the way to the nearest one. */
  const judge = (p: Point) => {
    if (!fit || !pane || !one) return;
    const on = plate(live.current.view, pane, fit);
    // Everywhere a thing still to be found is seen: a second footprint is as right as the first.
    const every = spots.flatMap((s, i) => (s.at ? [s.at, ...(s.also ?? [])].map((b) => ({ i, b })) : []));
    const left = every.filter((e) => !how[e.i]);
    const known = every.filter((e) => how[e.i]);
    const k = hit(p, left.map((l) => l.b), on, 22 / scale);
    live.current.undo = null;
    if (k >= 0) {
      const { i, b } = left[k];
      setFoundAt((f) => ({ ...f, [i]: b }));
      return visit(i, "you", "found");
    }
    // One they have already, or another of its kind: no miss, it is told again.
    const old = known[hit(p, known.map((l) => l.b), on, 0)];
    if (old) { setFoundAt((f) => ({ ...f, [old.i]: old.b })); setOpen({ i: old.i, by: "you", wait: 0, dim: false }); setSaid({ kind: "spot" }); return; }
    const to = nearest(p, left.map((l) => l.b), one);
    if (!to) return;
    const { i } = left[to.index];
    // The first tap of two was no try: tap() takes it back.
    live.current.undo = () => { setOpen(open); setSaid(said); setHint(hint); setMisses(misses); };
    setOpen(null);
    setByThem(true);
    setSaid({ kind: "miss", at: p, way: to.way, text: words.miss(to.way, toFind - got === 1), n: misses.total + 1 });
    if (misses.streak >= 1 && spots[i].look) setHint(i);
    setMisses((m) => ({ total: m.total + 1, streak: m.streak + 1, near: [...m.near, i] }));
  };

  /* ---------- hands ---------- */

  const local = (e: { clientX: number; clientY: number }): Point => {
    const el = stageEl.current!;
    const r = el.getBoundingClientRect();
    const f = r.width ? el.offsetWidth / r.width : 1;
    return { x: (e.clientX - r.left) * f, y: (e.clientY - r.top) * f };
  };
  /** Where the picture ends on the stage, left and right: between them the divider moves. */
  const reach = (v: View) => {
    const p = plate(v, pane!, fit!);
    return { from: Math.max(0, p.x), to: Math.min(pane!.w, p.x + p.w) };
  };
  const dividerAt = (x: number) => { const r = reach(live.current.view); return (x - r.from) / Math.max(1, r.to - r.from); };
  const zoomBy = (f: number, at?: Point) => {
    if (!pane || !fit) return;
    const v = at ? live.current.view : heading();
    const to = zoomed(v, v.k * f, at ?? { x: pane.w / 2, y: pane.h / 2 }, pane, fit, most);
    if (to.k <= 1.01 && open) return whole();
    setOpen((o) => o && { ...o, dim: false });
    fly(to);
  };
  const into = (at: Point) => (live.current.view.k > 1.15 ? whole() : zoomBy(Math.min(2.6, most), at));

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (!interactive || !fit || !pane || e.button !== 0) return;
    if ((e.target as Element).closest("[data-own]")) return;
    const L = live.current;
    const p = local(e);
    L.pointers.set(e.pointerId, p);
    try { stageEl.current!.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    halt();
    cancelAnimationFrame(L.raf.divider);
    setAim(null);
    const onHandle = !!(e.target as Element).closest("[data-divider]");
    if (L.pointers.size === 2) {
      const [a, b] = [...L.pointers.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      L.grab = { kind: "pinch", apart: Math.hypot(a.x - b.x, a.y - b.y), k: L.view.k, held: toPicture(mid, plate(L.view, pane, fit)), moved: true };
    } else {
      const split = way === "compare" && !apart && (onHandle || L.view.k < 1.05);
      L.grab = { kind: split ? "divide" : "pan", from: p, view: L.view, moved: onHandle, t: e.timeStamp, last: p, lastT: e.timeStamp, speed: { x: 0, y: 0 } };
    }
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const L = live.current;
    const g = L.grab;
    // Pointing at a thing that has a name shows it: a click goes there.
    if (!g && e.pointerType === "mouse" && fit && pane && !searching && !moving && !(e.target as Element).closest("[data-own]")) {
      const i = hit(toPicture(local(e), plate(L.view, pane, fit)), targets, plate(L.view, pane, fit), 0);
      setHover(i < 0 || i === open?.i ? null : i);
    }
    if (!g || !L.pointers.has(e.pointerId) || !fit || !pane) return;
    const p = local(e);
    L.pointers.set(e.pointerId, p);
    if (g.kind === "pinch") {
      const [a, b] = [...L.pointers.values()];
      if (!b) return;
      const k = Math.min(most, Math.max(1, (g.k * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, g.apart)));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      setOpen((o) => o && { ...o, dim: false });
      return look({ k, cx: g.held.x + (pane.w / 2 - mid.x) / (fit.w * k), cy: g.held.y + (pane.h / 2 - mid.y) / (fit.h * k) });
    }
    if (!g.moved && Math.hypot(p.x - g.from.x, p.y - g.from.y) * scale < 5) return;
    if (!g.moved) { g.moved = true; if (g.kind === "pan") setOpen((o) => o && { ...o, dim: false }); }
    if (g.kind === "divide") return part(dividerAt(p.x), "you");
    const dt = Math.max(1, e.timeStamp - g.lastT);
    g.speed = { x: 0.6 * ((p.x - g.last.x) / dt) + 0.4 * g.speed.x, y: 0.6 * ((p.y - g.last.y) / dt) + 0.4 * g.speed.y };
    g.last = p;
    g.lastT = e.timeStamp;
    const { view: v } = g;
    look({ k: v.k, cx: v.cx - (p.x - g.from.x) / (fit.w * v.k), cy: v.cy - (p.y - g.from.y) / (fit.h * v.k) });
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const L = live.current;
    const g = L.grab;
    if (!L.pointers.delete(e.pointerId) || !g || !pane || !fit) return;
    // One finger of two let go: the other goes on moving the picture.
    if (g.kind === "pinch") {
      const rest = [...L.pointers.values()][0];
      L.grab = rest ? { kind: "pan", from: rest, view: L.view, moved: true, t: e.timeStamp, last: rest, lastT: e.timeStamp, speed: { x: 0, y: 0 } } : null;
      if (!rest && L.view.k < 1.05) whole();
      return;
    }
    L.grab = null;
    if (e.type === "pointercancel") return;
    if (!g.moved) return tap(g.from, e.pointerType, e.timeStamp);
    // Let go while moving: it runs out, as a sheet pushed over a table does.
    const fast = Math.hypot(g.speed.x, g.speed.y) * scale;
    if (g.kind !== "pan" || L.view.k < 1.05 || fast < 0.25 || e.timeStamp - g.lastT > 60) return;
    const start = L.view;
    run("view", 520, (t) => {
      const far = 150 * (1 - (1 - t) ** 3);
      look({ k: start.k, cx: start.cx - (g.speed.x * far) / (fit.w * start.k), cy: start.cy - (g.speed.y * far) / (fit.h * start.k) });
    });
  };
  const tap = (p: Point, pointer: string, t: number) => {
    const L = live.current;
    const twice = !!L.tap && t - L.tap.t < TAP_MS && Math.hypot(p.x - L.tap.at.x, p.y - L.tap.at.y) * scale < 24;
    L.tap = twice ? null : { at: p, t };
    if (twice) L.undo?.();
    L.undo = null;
    if (twice && (pointer !== "mouse" || way === "find" || way === "compare")) return into(p);
    const at = toPicture(p, plate(L.view, pane!, fit!));
    const on = at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1;
    if (searching) { if (on) judge(at); return; }
    // The thing itself is as good to tap as its mark.
    const i = way === "compare" || !on ? -1 : hit(at, targets, plate(L.view, pane!, fit!), 0);
    if (i >= 0 && i !== open?.i) { L.tap = null; return visit(i, "you"); }
    if (way === "compare" && !apart && L.view.k < 1.05) return slide(dividerAt(p.x), "you");
    if (pointer === "mouse" && way !== "compare" && !twice) into(p);
  };

  const wheel = useEffectEvent((e: WheelEvent) => {
    if (!interactive || !pane || !fit) return;
    // Pinching on a trackpad always zooms. A wheel does once they have taken hold of the picture; before that, and at the end
    // of its zoom, it scrolls the board as everywhere else.
    const pinch = e.ctrlKey || e.metaKey;
    const mine = stageEl.current?.contains(document.activeElement) || live.current.view.k > 1.01;
    if (!pinch && !mine) return;
    const v = live.current.view;
    const by = Math.exp(-(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * (pinch ? 0.01 : 0.0022));
    if (!pinch && ((by < 1 && v.k <= 1.001) || (by > 1 && v.k >= most - 0.001))) return;
    e.preventDefault();
    halt();
    const to = zoomed(v, v.k * by, local(e), pane, fit, most);
    setOpen((o) => o && { ...o, dim: false });
    look(to);
  });
  // Two fingers are the picture's, never the page's.
  const touches = useEffectEvent((e: TouchEvent) => { if (interactive && e.touches.length > 1 && e.cancelable) e.preventDefault(); });
  useEffect(() => {
    const el = stageEl.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => wheel(e);
    const onTouch = (e: TouchEvent) => touches(e);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchmove", onTouch, { passive: false });
    const L = live.current;
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchmove", onTouch);
      cancelAnimationFrame(L.raf.view);
      cancelAnimationFrame(L.raf.divider);
    };
  }, []);

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!interactive || !pane || !fit || e.ctrlKey || e.metaKey || e.altKey) return;
    const own = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === "+" || e.key === "=") { own(); return zoomBy(1.5); }
    if (e.key === "-") { own(); return zoomBy(1 / 1.5); }
    if (e.key === "0") { own(); return whole(); }
    if (e.target !== stageEl.current) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const v = live.current.view;
    if (searching) {
      if (step) {
        own();
        const by = (e.shiftKey ? 0.01 : 0.04) / v.k;
        const from = aim ?? live.current.aim ?? { x: v.cx, y: v.cy };
        const to = { x: Math.min(1, Math.max(0, from.x + step[0] * by)), y: Math.min(1, Math.max(0, from.y + step[1] * by * (fit.w / fit.h))) };
        setAim(to);
        live.current.aim = to;
        const s = toStage(to, plate(v, pane, fit));
        if (v.k > 1 && (s.x < 30 || s.y < 30 || s.x > pane.w - 30 || s.y > pane.h - 30)) look({ ...v, cx: to.x, cy: to.y });
      } else if ((e.key === "Enter" || e.key === " ") && aim) { own(); judge(aim); }
      return;
    }
    const h = heading();
    if (step && h.k > 1) {
      own();
      setOpen((o) => o && { ...o, dim: false });
      fly({ ...h, cx: h.cx + (step[0] * 0.25 * pane.w) / (fit.w * h.k), cy: h.cy + (step[1] * 0.25 * pane.h) / (fit.h * h.k) });
    }
  };
  /** With the keys, the cross is there from the start: otherwise nothing says that one can search without a mouse. */
  const focused = (e: FocusEvent<HTMLDivElement>) => {
    if (interactive && searching && e.target === stageEl.current && e.target.matches(":focus-visible")) setAim(live.current.aim ?? { x: live.current.view.cx, y: live.current.view.cy });
  };
  const dividerKeys = (e: KeyboardEvent<HTMLButtonElement>) => {
    const by = e.shiftKey ? 0.1 : 0.03;
    const to = { ArrowLeft: divider - by, ArrowDown: divider - by, ArrowRight: divider + by, ArrowUp: divider + by, Home: 0, End: 1 }[e.key];
    if (to === undefined || !interactive) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Home" || e.key === "End") slide(to, "you");
    else part(to, "you");
  };

  /* ---------- him ---------- */

  const command = useEffectEvent((c: FrameCommand) => {
    if (c.type === "call") {
      if (c.action === "next" && way === "spots") next("him");
      if (c.action === "show" && searching) showOne("him");
      return;
    }
    const { spot, divider: d } = c.values;
    if (typeof d === "number" && way === "compare") slide(d / 100, "him");
    if (typeof spot !== "number" || !spots.length) return;
    const i = Math.round(spot) - 1;
    if (i < 0) whole();
    else visit(i, "him", searching ? "shown" : undefined);
  });
  const told = useRef(false);
  const tell = useEffectEvent((e: WidgetEvent) => {
    if (e.type === "ready") { if (told.current) return; told.current = true; }
    onEvent(e);
  });
  const nameOf = (i: number) => `"${spots[i].name}"`;
  const values: Record<string, StateValue> = {
    view: open && !moving && targets[open.i] ? `at ${nameOf(open.i)}` : viewText(view),
    ...(way === "compare" ? { divider: apart ? "none: the two stand side by side, both whole" : Math.round(divider * 100), done: apart || done } : {}),
    ...(way === "spots" ? { spot: open ? open.i + 1 : 0, spots: spots.length, looked: seen.filter(Boolean).length, done } : {}),
    ...(way === "find" ? { spot: open ? open.i + 1 : 0, spots: toFind, found, shown: got - found, misses: misses.total, done } : {}),
    ...(targets.every(Boolean) ? {} : { unmarked: spots.flatMap((_, i) => (targets[i] ? [] : [nameOf(i)])).join(", ") }),
  };
  const partsNow = (): Record<string, PartRect> => {
    if (!pane || !fit || !stageEl.current || !root.current) return {};
    const s = stageEl.current;
    const on = plate(view, pane, fit);
    const out: Record<string, PartRect> = {};
    const put = (name: string, r: Rect) => { out[name] = { x: Math.round(s.offsetLeft + r.x), y: Math.round(s.offsetTop + r.y), w: Math.round(r.w), h: Math.round(r.h) }; };
    targets.forEach((b, i) => { if (b && (way !== "find" || how[i])) put(`spot${i + 1}`, ringOf(b, on, rem * 2)); });
    if (way === "compare" && !apart) { const r = reach(view); put("divider", { x: r.from + divider * (r.to - r.from) - rem, y: 0, w: rem * 2, h: s.offsetHeight }); }
    return out;
  };
  const own = NOTES[way];
  const driver = useRef<Driver | null>(null);
  const first = useEffectEvent((d: Driver) => { d.state(values); d.parts(partsNow()); d.ready({ ...pick(pictureOffers(data)), marks: [...new Set([...own, ...marks].map((m) => m.id))] }); });
  const kit = useEffectEvent((): Driver => createDriver({ marks, own, tell: (e) => tell(e), command: (c) => command(c) }));
  const isReady = state === "ready";
  useEffect(() => {
    if (!isReady) return;
    const d = kit();
    const off = d.attach(channel, id);
    first(d);
    driver.current = d;
    return () => { off(); driver.current = null; };
  }, [isReady, channel, id]);
  // After every change: the state first, then what it means.
  const detail = () => {
    const list = how.flatMap((h, i) => (h === "shown" ? [nameOf(i)] : []));
    const most = mostOf(misses.near);
    // Where they missed first: a note has room for so many words, and eight long names can take all of it.
    return [
      misses.total ? ` They missed ${misses.total === 1 ? "once" : `${misses.total} times`}, ${misses.total === 1 ? "" : "most often "}nearest to ${nameOf(most)}.` : "",
      list.length ? ` Shown to them: ${list.join(", ")}.` : "",
    ].join("");
  };
  useEffect(() => { driver.current?.state(values); driver.current?.parts(partsNow()); });
  const fireDone = useEffectEvent(() => {
    if (byThem) driver.current?.mark("done", way === "find" ? { detail: detail() } : compare ? { names: compare.names.map((n) => `"${n}"`).join(" and ") } : {});
  });
  useEffect(() => { if (done) fireDone(); }, [done]);
  const fireStuck = useEffectEvent(() => {
    const left = spots.flatMap((s, i) => (s.at && !how[i] ? [nameOf(i)] : []));
    driver.current?.mark("stuck", { streak: misses.streak, near: nameOf(misses.near.at(-1)!), left: left.join(", ") });
  });
  useEffect(() => { if (misses.streak === STUCK) fireStuck(); }, [misses.streak]);

  /* ---------- the picture and its room ---------- */

  const arrived = useEffectEvent((which: "a" | "b", el: HTMLImageElement, ok: boolean) => {
    if (!ok) return onLoaded(false);
    const size = { w: el.naturalWidth, h: el.naturalHeight };
    setLoaded((l) => ({ ...l, [which]: size }));
  });
  // A picture already in the browser's cache can finish loading before React is listening.
  const two = !!compare && !halves;
  const allIn = !!loaded.a && (!two || !!loaded.b);
  const inNow = useEffectEvent(() => onLoaded(true));
  useEffect(() => { if (allIn) inNow(); }, [allIn]);
  useEffect(() => {
    const listen = (which: "a" | "b", el: HTMLImageElement | null) => {
      if (!el) return () => {};
      const ok = () => arrived(which, el, el.naturalWidth > 0);
      const bad = () => arrived(which, el, false);
      el.addEventListener("load", ok);
      el.addEventListener("error", bad);
      const late = el.complete ? requestAnimationFrame(ok) : 0;
      return () => { el.removeEventListener("load", ok); el.removeEventListener("error", bad); cancelAnimationFrame(late); };
    };
    const offA = listen("a", imgA.current);
    const offB = two ? listen("b", imgB.current) : () => {};
    return () => { offA(); offB(); };
  }, [src, two]);

  const measured = useEffectEvent((els: Element[]) => {
    const more: Record<string, Size> = {};
    for (const el of els) {
      const { offsetWidth: w, offsetHeight: h } = el as HTMLElement;
      if (el === stageEl.current) {
        setStage((s) => (s && s.w === w && s.h === h ? s : { w, h }));
        // In another room, an opened spot is shown for that room; anything else keeps its place.
        const at = open && natural && targets[open.i];
        if (at && open.dim) {
          const f = fitted({ w, h }, natural);
          const m = deepest(natural, f, scale);
          live.current.view = viewOf(at, { w, h }, f, m);
          setView(live.current.view);
        }
      } else more[(el as HTMLElement).dataset.tag!] = { w, h };
    }
    if (Object.keys(more).length) setTags((t) => ({ ...t, ...more }));
  });
  const tagKey = [...spots.map((s) => s.name), ...(compare?.names ?? [])].join("|");
  useEffect(() => {
    if (!stageEl.current) return;
    const ro = new ResizeObserver((entries) => measured(entries.map((e) => e.target)));
    ro.observe(stageEl.current);
    for (const el of stageEl.current.querySelectorAll("[data-tag]")) ro.observe(el);
    return () => ro.disconnect();
  }, [tagKey, isReady]);

  // A text that is longer than its room scrolls. The next one starts at its top, and a hint, which stands under the question, is in view.
  const intoSight = useEffectEvent((what: string) => {
    const read = root.current?.querySelector(".pic-read");
    if (!read || side.list) return;
    const line = what.startsWith("hint") ? read.querySelector(".pic-stack > [data-on] > .pic-quiet") : null;
    const under = line ? (line.getBoundingClientRect().bottom - read.getBoundingClientRect().top) / scale + read.scrollTop : 0;
    read.scrollTop = under > read.clientHeight ? under - read.clientHeight + rem * 2.2 : 0;
  });
  const reads = said.kind === "spot" ? `spot ${open?.i}` : done ? "end" : hint !== null && !how[hint] ? `hint ${hint}` : "question";
  useEffect(() => intoSight(reads), [reads]);

  /* ---------- drawing ---------- */

  const now = pane && fit ? held(view, pane, fit, most) : null;
  const on = now && plate(now, pane!, fit!);
  const shownMark = (i: number) => way !== "find" || !!how[i];
  const points = targets.map((b, i) => (on && b && shownMark(i) && open?.i !== i ? toStage(middle(b), on) : null));
  const dot = rem * 0.95;
  const inView = on && pane && { x: Math.max(0, on.x), y: Math.max(0, on.y), w: Math.min(pane.w, on.x + on.w) - Math.max(0, on.x), h: Math.min(pane.h, on.y + on.h) - Math.max(0, on.y) };
  const zoomedIn = view.k > 1.01;
  const buttonsW = rem * (zoomedIn ? 7.6 : 5.4);
  const buttons = pane && { x: pane.w - buttonsW, y: pane.h - rem * 3, w: buttonsW, h: rem * 3 };
  // While they search, the names of what they found would lie over what is still to be found: only the marks stay.
  const places = inView && !moving && !open && !searching ? names(points, spots.map((_, i) => tags[i]), inView, dot, buttons) : points.map(() => null);
  const ring = open && on && targets[open.i] ? ringOf(targets[open.i]!, on, rem * 2.4) : null;
  const ringTag = ring && open && tags[open.i] && pane ? nameBy(ring, tags[open.i], pane, rem) : null;
  // The opened spot's name lies over a mark that is under it, whole: half a mark beside it would look like part of the name.
  // The zoom buttons stand in the lower right corner, and in another one while the opened spot or its name is there.
  const corner = CORNERS.find((c) => pane && ![ring, ringTag].some((r) => r && meets(r, { x: c.includes("right") ? pane.w - rem * 7.6 : 0, y: c.includes("lower") ? pane.h - rem * 3 : 0, w: rem * 7.6, h: rem * 3 }))) ?? CORNERS[0];
  const within = (p: Point, r: Rect, by: number) => p.x > r.x - by && p.x < r.x + r.w + by && p.y > r.y - by && p.y < r.y + r.h + by;
  // The same for one on the outline: it would look like a part of it.
  const covered = (p: Point) => !!ring && ((!!ringTag && within(p, ringTag, dot)) || (within(p, ring, dot) && !within(p, ring, -dot)));
  const tone = !open ? "you" : how[open.i] === "found" ? "good" : how[open.i] === "shown" ? "answer" : open.by;
  const line = compare && pane && now && on && !apart ? (() => { const r = reach(now); return { x: r.from + divider * (r.to - r.from), ...r, top: Math.max(0, on.y), bottom: Math.min(pane.h, on.y + on.h) }; })() : null;
  const at = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h });
  const contain: CSSProperties = { inset: 0, width: "100%", height: "100%", objectFit: "contain" };
  /** Side by side, the names stand over the pictures: this much of each pane is theirs. */
  const strip = apart && pane ? Math.min(0.3, (Math.max(tags.c0?.h ?? 0, tags.c1?.h ?? 0) + rem * 0.4) / pane.h) : 0;
  /** Where the second of two side by side is, and where each of the two really is in its pane. */
  const beside = apart && on && pane ? { ...on, x: on.x + pane.w + gap } : null;
  const lies = (which: 0 | 1): Rect => {
    const pan = which && beside ? beside : on!;
    const size = which ? loaded.b : loaded.a;
    if (!apart || !size) return pan;
    // Both begin at the same height, with the higher one in the middle of its pane.
    const h = pan.h * (1 - strip);
    const [f, other] = [size, which ? loaded.a! : loaded.b!].map((s) => fitted({ w: pan.w, h }, s));
    return { x: pan.x + (pan.w - f.w) / 2, y: pan.y + pan.h - h + (h - Math.max(f.h, other.h)) / 2, ...f };
  };
  const web = data.source === "web" ? { referrerPolicy: "no-referrer" as const } : { width: data.width, height: data.height };
  const picture = (which: "a" | "b") => {
    const ref = which === "a" ? imgA : imgB;
    const url = which === "a" || halves ? src : compare!.url!;
    const own = apart && on ? lies(which === "a" ? 0 : 1) : null;
    const plateX = which === "b" && beside ? beside.x : on?.x ?? 0;
    const place: CSSProperties = !on ? contain : own ? { left: own.x - plateX, top: own.y - on.y, width: own.w, height: own.h } : halves ? { left: which === "a" ? 0 : "-100%", top: 0, width: "200%", height: "100%" } : { inset: 0, width: "100%", height: "100%", objectFit: which === "a" ? "fill" : "cover" };
    return (
      // Our own picture from our own route, or a web one from its address: next/image would only add a copy.
      // eslint-disable-next-line @next/next/no-img-element
      <img ref={ref} src={url} alt={which === "a" ? data.alt : ""} draggable={false} {...web} className="pic-img" style={place} />
    );
  };

  const rowTone = (i: number) => (open?.i === i ? tone : how[i] === "found" ? "good" : how[i] === "shown" ? "answer" : seen[i] ? "seen" : "new");
  const goTo = (i: number) => { if (interactive) visit(i, "you"); };
  const unplaced = open && !targets[open.i];
  const shownOf = got - found;

  /* ---------- the words ---------- */

  // What he wrote is in the language of the course, ours beside it in English.
  const lang = langOf([data.alt, question, caption, ...spots.map((s) => s.says)].join(" "));
  const width = side.at === "side" ? side.size - rem * 1.8 : (box?.w ?? 40 * rem) - rem * 2;
  const headed = (text: string, room = width, top = 1.1): CSSProperties => ({ fontSize: `${headSize(text, room, rem, top)}em` });
  const inLines = (name: string, room: number) => tagLines(name, room).join("\n");
  const asks = question && !done;
  const opening = asks ? <p className="pic-head" lang={lang} style={headed(question)}>{question}</p> : (caption ?? question) && <p className="pic-caption" lang={lang}>{caption ?? question}</p>;
  const left = words.toFind(toFind - got, toFind);
  const hinted = hint !== null && !how[hint] ? spots[hint].look : undefined;
  const longest = spots.reduce((l, s) => ((s.look?.length ?? 0) > l.length ? s.look! : l), "");
  const whatNow = way === "find" ? (hinted ? words.hint(hinted) : aim ? words.aim : left) : side.list ? words.tapName : toFind ? words.tapMark : "";
  const result = <p className="pic-head">{words.result(found, toFind)}</p>;
  const ending = (
    <>
      {result}
      {caption && <p lang={lang}>{caption}</p>}
      <p className="pic-quiet">{side.list ? words.tapName : words.readAgain}<span style={shownOf > 0 && found > 0 ? undefined : { visibility: "hidden" }}> {words.blue}</span></p>
    </>
  );
  const label = searching ? words.show : !open ? (done ? words.again : words.start) : after() >= 0 ? words.next : way === "find" && !tour && toFind > 1 ? words.finish : words.whole;
  const onward = way === "spots" ? !done : done && !!open && !tour;
  const labels = way === "find" ? [words.show, words.finish, words.again, words.whole] : [words.start, words.next, words.whole, words.again];

  return (
    <div ref={root} className="pic-body" data-dock={side.at} data-list={side.list || undefined} data-end={side.end || undefined} data-way={way} style={{ "--side": `${side.size}px` } as CSSProperties}>
      <div ref={stageEl} className="pic-stage" tabIndex={interactive && isReady ? 0 : -1} role="group" aria-label={searching ? `${data.alt} ${words.aim}` : data.alt}
        data-ready={isReady || undefined} data-zoomed={zoomedIn || undefined} data-moving={moving || undefined} data-live={interactive || undefined}
        data-over={hover !== null || undefined} onFocus={focused} onBlur={(e) => { if (e.target === stageEl.current) setAim(null); }}
        onPointerLeave={() => setHover(null)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}>
        <div className="pic-plate" style={on ? { ...at(on), clipPath: beside ? `inset(0 ${Math.max(0, on.x + on.w - pane!.w)}px 0 0)` : undefined } : contain}>{picture("a")}</div>
        {compare && (
          <div className="pic-plate" style={on ? { ...at(beside ?? on), clipPath: line ? `inset(0 0 0 ${line.x - on.x}px)` : beside ? `inset(0 0 0 ${Math.max(0, -on.x)}px)` : undefined } : { ...contain, clipPath: "inset(0 0 0 50%)" }}>
            {picture("b")}
          </div>
        )}

        {on && pane && (ring || said.kind === "miss" || aim) && (
          <svg className="pic-over" width={pane.w} height={pane.h} aria-hidden>
            {ring && open && (
              <g key={`${open.i}-${open.wait}`} data-tone={tone} style={{ "--wait": `${open.wait * 0.7}ms` } as CSSProperties}>
                <path className="pic-dim" data-on={open.dim || undefined} fillRule="evenodd"
                  d={`M${Math.max(0, on.x)} ${Math.max(0, on.y)}H${Math.min(pane.w, on.x + on.w)}V${Math.min(pane.h, on.y + on.h)}H${Math.max(0, on.x)}Z${outline(ring)}`} />
                <path className="pic-ring back" pathLength={1} d={outline(ring)} />
                <path className="pic-ring" pathLength={1} d={outline(ring)} />
              </g>
            )}
            {said.kind === "miss" && (() => { const p = toStage(said.at, on); return <circle key={said.n} className="pic-miss" cx={p.x} cy={p.y} r={rem * 0.9} />; })()}
            {aim && (() => { const p = toStage(aim, on); const r = rem * 0.9; return <path className="pic-aim" d={`M${p.x - r} ${p.y}h${r * 2}M${p.x} ${p.y - r}v${r * 2}`} />; })()}
          </svg>
        )}

        {spots.map((s, i) => {
          const p = points[i];
          const seenHere = !!p && !!pane && !covered(p) && p.x > -dot && p.y > -dot && p.x < pane.w + dot && p.y < pane.h + dot;
          const near = places[i] ?? (hover === i && p && tags[i] && pane ? forced(p, tags[i], pane, dot) : null);
          const spot = open?.i === i ? ringTag : near;
          return (
            <div key={s.name} className="pic-spot">
              {seenHere && (
                <button type="button" data-own data-spot={i} className="pic-mark" data-tone={rowTone(i)} aria-label={s.name} disabled={!interactive} style={{ left: p.x, top: p.y }}
                  onClick={() => goTo(i)} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
              )}
              {/* Always there, so it can be measured before it is needed. */}
              <span className="pic-tag" data-tag={i} data-on={(spot && !moving && isReady) || undefined} data-tone={open?.i === i ? tone : undefined} aria-hidden
                data-own={spot ? "" : undefined} style={{ left: spot?.x ?? 0, top: spot?.y ?? 0 }}
                onClick={() => { if (open?.i !== i) goTo(i); }} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>{inLines(s.name, 14.5)}</span>
            </div>
          );
        })}

        {compare && (
          <>
            {compare.names.map((name, i) => {
              const { w = 0, h = 0 } = tags[`c${i}`] ?? {};
              const pad = rem * 0.6;
              const roomy = !line || (i === 0 ? line.x - line.from : line.to - line.x) > w + pad;
              const own = on && lies(i === 0 ? 0 : 1);
              // Side by side, the name stands over its picture where there is room, not on it.
              const over = !!own && apart && own.y >= h;
              const x = !own ? 0 : apart ? Math.max(i && beside ? pane!.w + gap : 0, own.x) + (over ? 0 : pad) : i === 0 ? line!.from + pad : line!.to - w - pad;
              const y = !own ? 0 : over ? own.y - h : Math.max(0, own.y) + pad;
              const room = on && pane ? Math.max(rem * 3, (line ? (line.to - line.from) / 2 : pane.w) - pad * 2.2) : rem * 14;
              return (
                <button key={i} type="button" data-own data-tag={`c${i}`} className="pic-tag pic-state" data-on={(on && roomy) || undefined} data-over={over || undefined} disabled={!interactive || apart}
                  lang={lang} aria-label={apart ? name : words.only(name)} tabIndex={roomy ? 0 : -1}
                  style={{ left: x, top: y, maxWidth: room }} onClick={() => slide(i === 0 ? 1 : 0, "you")}>{inLines(name, Math.min(apart ? 40 : 14, room / (rem * 0.95) - 1.4))}</button>
              );
            })}
            {line && (
              <div className="pic-line" style={{ left: line.x, top: line.top, height: line.bottom - line.top }}>
                {/* At the picture's edge the line goes on, but the handle stays whole. */}
                <button type="button" data-divider className="pic-handle" style={{ left: Math.min(pane!.w - rem * 1.5, Math.max(rem * 1.5, line.x)) - line.x }} role="slider" aria-label={words.divider(...compare.names)} aria-valuemin={0} aria-valuemax={100}
                  aria-valuenow={Math.round(divider * 100)} disabled={!interactive} onKeyDown={dividerKeys}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 6l-6 6 6 6M16 6l6 6-6 6" /></svg>
                </button>
              </div>
            )}
          </>
        )}

        {way === "find" && said.kind === "miss" && on && pane && (() => {
          const p = toStage(said.at, on);
          const wide = Math.min(rem * 16, pane.w * 0.72);
          const text = tagLines(said.text, wide / (rem * 0.95) - 1.3);
          const room = { w: wide + rem * 1.7, h: rem * (text.length * 1.29 + 2.6) };
          return (
            <p key={said.n} className="pic-miss-said" data-side={sideFor(p, said.way, pane, room)} hidden={!within(p, { x: 0, y: 0, ...pane }, 0)} aria-hidden
              style={{ left: p.x, top: p.y, "--x": `${p.x}px`, "--y": `${p.y}px`, "--w": `${pane.w}px`, "--h": `${pane.h}px`, maxWidth: wide } as CSSProperties}>{text.join("\n")}</p>
          );
        })()}

        {interactive && isReady && (
          <div className="pic-tools" data-own data-corner={corner}>
            {zoomedIn && <button type="button" data-whole aria-label={words.whole} title={words.whole} onClick={whole}><Icon d={ICON.whole} /></button>}
            <button type="button" aria-label={words.zoomOut} title={words.zoomOut} disabled={!zoomedIn} onClick={() => zoomBy(1 / 1.8)}><Icon d={ICON.out} /></button>
            <button type="button" aria-label={words.zoomIn} title={words.zoomIn} disabled={view.k >= most - 0.01} onClick={() => zoomBy(1.8)}><Icon d={ICON.in} /></button>
          </div>
        )}
      </div>

      {state !== "failed" && (data.caption || from || data.source === "generated" || spots.length > 0) && (
        <figcaption className="pic-panel">
          {spots.length === 0 ? caption && <p className="pic-caption" lang={lang}>{caption}</p> : (
            <div className="pic-read">
              {side.list ? (
                <>
                  <div className="pic-stack">
                    <div data-on={!(way === "find" && done) || undefined}>{opening}<p className="pic-quiet">{whatNow}</p></div>
                    {way === "find" && longest && <div>{opening}<p className="pic-quiet">{words.hint(longest)}</p></div>}
                    {way === "find" && <div data-on={done || undefined}>{ending}</div>}
                  </div>
                  <ol className="pic-list">
                    {spots.map((s, i) => {
                      // One that isn't marked can't be searched for: it is told at the end.
                      if (searching && !targets[i]) return null;
                      const secret = way === "find" && !!targets[i] && !how[i];
                      return (
                        <li key={s.name} data-open={open?.i === i || undefined} data-tone={rowTone(i)}>
                          {secret ? <span className="pic-row empty" role="img" aria-label={words.notYet}><i className="pic-dot" /><b /></span> : (
                            <button type="button" className="pic-row" disabled={!interactive} aria-expanded={open?.i === i} onClick={() => goTo(i)} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                              <i className="pic-dot" /><span lang={lang} style={headed(s.name, width - rem * 1.4, 1)}>{s.name}{how[i] === "shown" && <small lang="en">{words.shown}</small>}</span>
                            </button>
                          )}
                          <div className="pic-fold"><div><p lang={lang}>{secret ? "" : s.says}</p>{open?.i === i && unplaced && <p className="pic-quiet">{words.unmarked}</p>}</div></div>
                        </li>
                      );
                    })}
                  </ol>
                </>
              ) : (
                <div className="pic-stack">
                  <div data-on={(said.kind !== "spot" && !(way === "find" && done)) || undefined}>{opening}<p className="pic-quiet">{whatNow}</p></div>
                  {way === "find" && longest && <div>{opening}<p className="pic-quiet">{words.hint(longest)}</p></div>}
                  {/* Under a small picture it takes no room of its own, and scrolls: the search would pay for it with a smaller picture. */}
                  {way === "find" && (side.end || (said.kind !== "spot" && done)) && <div className="pic-ending" data-on={(said.kind !== "spot" && done) || undefined}>{ending}</div>}
                  {spots.map((s, i) => (
                    <div key={s.name} data-on={(said.kind === "spot" && open?.i === i) || undefined}>
                      <p className="pic-head" lang={lang} style={headed(s.name)}>{s.name}{how[i] === "shown" && <small lang="en">{words.shown}</small>}</p><p lang={lang}>{s.says}</p>
                      {!targets[i] && <p className="pic-quiet">{words.unmarked}</p>}
                      {/* The question is still open: with room beside the picture it stays in sight. */}
                      {way === "find" && !tour && <p className="pic-quiet">{done ? words.result(found, toFind) : left}{searching && side.at === "side" && <> <span lang={lang}>{question}</span></>}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {spots.length > 0 && (
            <div className="pic-way">
              {spots.length > 1 && (
                <div className="pic-far" role="img" aria-label={way === "find" ? words.foundOf(found, toFind) : words.progress(seen.filter(Boolean).length, spots.length)}>
                  {spots.map((s, i) => (way === "find" && !targets[i] ? null : <i key={s.name} data-tone={rowTone(i)} />))}
                </div>
              )}
              {/* As wide as its longest label from the start: otherwise the words beside it break differently, and the picture changes size. */}
              <div className="pic-on">
                <button type="button" className={`pic-btn${onward ? "" : " quiet"}`} disabled={!interactive} onClick={() => (searching ? showOne("you") : next("you"))}>{label}</button>
                <div className="pic-widest" aria-hidden>{labels.map((l) => <b key={l}>{l}</b>)}</div>
              </div>
            </div>
          )}
          {(from || data.source === "generated") && (
            <p className="pic-from">
              {from ? <>{words.source}{": "}<a href={from.href} target="_blank" rel="noreferrer noopener" title={from.href}>{from.host.split(/(?<=\.)/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>)}</a></> : words.generated}
            </p>
          )}
        </figcaption>
      )}
      {/* For who can't see it: what a tap or he brought. */}
      <p className="sr-only" role="status">
        {said.kind === "miss" ? `${said.text} ${hinted ? words.hint(hinted) : ""}` : open ? `${spots[open.i].name}. ${spots[open.i].says} ${unplaced ? words.unmarked : ""}` : way === "find" && done ? words.result(found, toFind) : ""}
      </p>
    </div>
  );
}

type Grab =
  | { kind: "pan" | "divide"; from: Point; view: View; moved: boolean; t: number; last: Point; lastT: number; speed: Point }
  | { kind: "pinch"; apart: number; k: number; held: Point; moved: true };

const pick = ({ state, actions }: { state: string[]; actions: string[] }) => ({ state, actions });

/** The one that comes up most often. */
function mostOf(list: number[]): number {
  const n = new Map<number, number>();
  for (const i of list) n.set(i, (n.get(i) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/** The name of the opened spot: under its outline, above it where there is no room, always whole. */
function nameBy(ring: Rect, s: Size, stage: Size, rem: number): Rect {
  const x = Math.min(stage.w - s.w - 4, Math.max(4, ring.x + ring.w / 2 - s.w / 2));
  const under = ring.y + ring.h + rem * 0.5;
  const y = under + s.h <= stage.h - 4 ? under : Math.max(4, ring.y - s.h - rem * 0.5);
  return { x, y, ...s };
}
/** The name of a mark they point at, where names() found no room for it: over whatever is there. */
function forced(p: Point, s: Size, stage: Size, dot: number): Rect {
  const x = Math.min(stage.w - s.w - 4, Math.max(4, p.x - s.w / 2));
  const y = p.y + dot + s.h + 6 < stage.h ? p.y + dot * 0.5 + 6 : p.y - dot * 0.5 - 6 - s.h;
  return { x, y, ...s };
}
