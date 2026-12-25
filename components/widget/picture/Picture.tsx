"use client";
// A picture to look into (docs/design/picture.md): zoom and pan, named spots he and the student go to, spots to find first, and
// two states behind a divider. ImageWidget draws the outside and shows this once the picture has its address.
//
// One view (geometry.ts) says which part shows and how large; everything on the stage follows from it, so a mark, its name and
// its outline stay on the thing they belong to while the picture moves.
import { useContext, useEffect, useEffectEvent, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { Mark, PartRect, StateValue, WidgetEvent } from "@/lib/board/types";
import { pictureOffers, spotsOf, wayOf, type ImageMade } from "@/lib/images/schema";
import type { FrameCommand } from "@/lib/widgets/live";
import { WidgetChannel } from "../channel";
import { createDriver, type Driver } from "./driver";
import {
  deepest, dock, fitted, flight, held, hit, middle, names, nearest, plate, ringOf, toPicture, toStage, viewOf, viewText, WHOLE, zoomed,
  type Point, type Rect, type Size, type View,
} from "./geometry";
import { NOTES, words } from "./words";
import "./picture.css";

type How = "" | "found" | "shown";
/** What stands in the reading area: nothing opened yet, a spot, a try that missed, or the end. */
type Said = { kind: "rest" } | { kind: "spot" } | { kind: "miss"; at: Point; text: string; hint: string | null; n: number };

/** In a row without finding anything, before he hears of it. */
const STUCK = 4;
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
  const natural = given && (halves ? { w: given.w / 2, h: given.h } : given);
  const apart = !!compare && !halves && !!loaded.a && !!loaded.b && Math.abs(loaded.a.w / loaded.a.h / (loaded.b.w / loaded.b.h) - 1) > SAME_SHAPE;
  const pane = stage && (apart ? { w: stage.w / 2 - rem * 0.25, h: stage.h } : stage);
  const fit = pane && natural && fitted(pane, natural);
  const most = fit && natural ? deepest(natural, fit, scale) : 10;
  const head = way === "find" ? data.find! : data.caption ?? null;
  const side = box && natural ? dock(box, natural, rem, { head, spots }) : { at: "below" as const, size: 0, list: false };

  /* ---------- what is going on ---------- */

  const [view, setView] = useState<View>(WHOLE);
  const [moving, setMoving] = useState(false);
  const [open, setOpen] = useState<{ i: number; by: "you" | "him"; wait: number; dim: boolean } | null>(null);
  const [seen, setSeen] = useState<boolean[]>(() => spots.map(() => false));
  const [how, setHow] = useState<How[]>(() => spots.map(() => ""));
  const [said, setSaid] = useState<Said>({ kind: "rest" });
  const [misses, setMisses] = useState<{ total: number; streak: number; near: number[] }>({ total: 0, streak: 0, near: [] });
  const [divider, setDivider] = useState(0.5);
  const [both, setBoth] = useState<{ first: boolean; second: boolean }>({ first: false, second: false });
  const [byThem, setByThem] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [aim, setAim] = useState<Point | null>(null);
  const [tags, setTags] = useState<Record<string, Size>>({});

  const targets = spots.map((s) => s.at);
  const toFind = targets.filter(Boolean).length;
  const got = how.filter(Boolean).length;
  const found = how.filter((h) => h === "found").length;
  const done = way === "find" ? got === toFind : way === "spots" ? seen.every(Boolean) : way === "compare" ? both.first && both.second : false;
  const searching = way === "find" && !done;

  const live = useRef<{ view: View; goal: View | null; divider: number; raf: { view: number; divider: number }; pointers: Map<number, Point>; grab: Grab | null; tap: { at: Point; t: number } | null }>({
    view: WHOLE, goal: null, divider: 0.5, raf: { view: 0, divider: 0 }, pointers: new Map(), grab: null, tap: null,
  });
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

  /** Goes to a spot and says what it is. In a search it counts as found or shown, and a spot they found stays where they saw it. */
  const visit = (i: number, by: "you" | "him", as?: "found" | "shown") => {
    const s = spots[i];
    if (!s) return;
    const stay = as === "found";
    const wait = !stay && pane && fit ? fly(s.at ? viewOf(s.at, pane, fit, most) : WHOLE) : 0;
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
    setOpen(null);
    setSaid({ kind: "rest" });
    setAim(null);
    fly(WHOLE);
  };
  const next = (by: "you" | "him") => {
    const i = open ? open.i + 1 : 0;
    if (i >= spots.length) whole();
    else visit(i, by);
  };
  const showOne = (by: "you" | "him") => {
    const i = targets.findIndex((b, j) => b && !how[j]);
    if (i >= 0) visit(i, by, "shown");
  };
  /** They chose a place in the picture: a spot, or the way to the nearest one. */
  const judge = (p: Point) => {
    if (!fit || !pane || !natural) return;
    const on = plate(live.current.view, pane, fit);
    const left = targets.map((b, i) => (how[i] ? undefined : b));
    const slack = (22 / scale);
    const i = hit(p, left, on, slack);
    if (i >= 0) return visit(i, "you", "found");
    const old = hit(p, targets, on, 0);
    if (old >= 0) { setOpen({ i: old, by: "you", wait: 0, dim: false }); setSaid({ kind: "spot" }); return; }
    const to = nearest(p, left, natural);
    if (!to) return;
    const streak = misses.streak + 1;
    const look = streak >= 2 ? spots[to.index].look : undefined;
    setOpen(null);
    setByThem(true);
    setSaid({ kind: "miss", at: p, text: words.miss(to.way), hint: look ? words.hint(look) : null, n: misses.total + 1 });
    setMisses((m) => ({ total: m.total + 1, streak: m.streak + 1, near: [...m.near, to.index] }));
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
    if (twice && (pointer !== "mouse" || way === "find" || way === "compare")) return into(p);
    const at = toPicture(p, plate(L.view, pane!, fit!));
    const on = at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1;
    if (searching) { if (on) judge(at); return; }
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
        const from = aim ?? { x: v.cx, y: v.cy };
        const to = { x: Math.min(1, Math.max(0, from.x + step[0] * by)), y: Math.min(1, Math.max(0, from.y + step[1] * by * (fit.w / fit.h))) };
        setAim(to);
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
    view: open && !moving && spots[open.i].at ? `at ${nameOf(open.i)}` : viewText(view),
    ...(way === "compare" ? { divider: Math.round(divider * 100), done } : {}),
    ...(way === "spots" ? { spot: open ? open.i + 1 : 0, spots: spots.length, looked: seen.filter(Boolean).length, done } : {}),
    ...(way === "find" ? { spot: open ? open.i + 1 : 0, spots: toFind, found, shown: got - found, misses: misses.total, done } : {}),
  };
  const partsNow = (): Record<string, PartRect> => {
    if (!pane || !fit || !stageEl.current || !root.current) return {};
    const s = stageEl.current;
    const on = plate(view, pane, fit);
    const out: Record<string, PartRect> = {};
    const put = (name: string, r: Rect) => { out[name] = { x: Math.round(s.offsetLeft + r.x), y: Math.round(s.offsetTop + r.y), w: Math.round(r.w), h: Math.round(r.h) }; };
    spots.forEach((x, i) => { if (x.at && (way !== "find" || how[i])) put(`spot${i + 1}`, ringOf(x.at, on, rem * 2)); });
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
    return [
      list.length ? ` Shown to them: ${list.join(", ")}.` : "",
      misses.total ? ` They tapped beside ${misses.total === 1 ? "once" : `${misses.total} times`}, ${misses.total === 1 ? "" : "most often "}nearest to ${nameOf(most)}.` : "",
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
        const at = open && natural && spots[open.i].at;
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

  /* ---------- drawing ---------- */

  const now = pane && fit ? held(view, pane, fit, most) : null;
  const on = now && plate(now, pane!, fit!);
  const shownMark = (i: number) => way !== "find" || !!how[i];
  const points = spots.map((s, i) => (on && s.at && shownMark(i) && open?.i !== i ? toStage(middle(s.at), on) : null));
  const dot = rem * 0.95;
  const inView = on && pane && { x: Math.max(0, on.x), y: Math.max(0, on.y), w: Math.min(pane.w, on.x + on.w) - Math.max(0, on.x), h: Math.min(pane.h, on.y + on.h) - Math.max(0, on.y) };
  const zoomedIn = view.k > 1.01;
  const buttonsW = rem * (zoomedIn ? 7.6 : 5.4);
  const buttons = pane && { x: pane.w - buttonsW, y: pane.h - rem * 3, w: buttonsW, h: rem * 3 };
  const places = inView && !moving && !open ? names(points, spots.map((_, i) => tags[i]), inView, dot, buttons) : points.map(() => null);
  const ring = open && on && spots[open.i].at ? ringOf(spots[open.i].at!, on, rem * 2.4) : null;
  // The zoom buttons stand in the lower right corner, and go up when the opened spot is there.
  const inCorner = (y: number) => !!ring && !!pane && ring.x + ring.w > pane.w - rem * 7.6 && ring.y + ring.h > y && ring.y < y + rem * 3;
  const toolsUp = !!pane && inCorner(pane.h - rem * 3) && !inCorner(0);
  const ringTag = ring && open && tags[open.i] && pane ? nameBy(ring, tags[open.i], pane, rem) : null;
  // The opened spot's name lies over a mark that is under it, whole: half a mark beside it would look like part of the name.
  const covered = (p: Point) => !!ringTag && p.x > ringTag.x - dot && p.x < ringTag.x + ringTag.w + dot && p.y > ringTag.y - dot && p.y < ringTag.y + ringTag.h + dot;
  const tone = !open ? "you" : how[open.i] === "found" ? "good" : how[open.i] === "shown" ? "answer" : open.by;
  const line = compare && pane && now && on && !apart ? (() => { const r = reach(now); return { x: r.from + divider * (r.to - r.from), ...r, top: Math.max(0, on.y), bottom: Math.min(pane.h, on.y + on.h) }; })() : null;
  const at = (r: Rect): CSSProperties => ({ left: r.x, top: r.y, width: r.w, height: r.h });
  const contain: CSSProperties = { inset: 0, width: "100%", height: "100%", objectFit: "contain" };
  const web = data.source === "web" ? { referrerPolicy: "no-referrer" as const } : { width: data.width, height: data.height };
  const picture = (which: "a" | "b") => {
    const ref = which === "a" ? imgA : imgB;
    const url = which === "a" || halves ? src : compare!.url!;
    const place: CSSProperties = !on ? contain : halves ? { left: which === "a" ? 0 : "-100%", top: 0, width: "200%", height: "100%" } : { inset: 0, width: "100%", height: "100%", objectFit: which === "a" ? "fill" : "cover" };
    return (
      // Our own picture from our own route, or a web one from its address: next/image would only add a copy.
      // eslint-disable-next-line @next/next/no-img-element
      <img ref={ref} src={url} alt={which === "a" ? data.alt : ""} draggable={false} {...web} className="pic-img" style={place} />
    );
  };

  const rowTone = (i: number) => (open?.i === i ? tone : how[i] === "found" ? "good" : how[i] === "shown" ? "answer" : seen[i] ? "seen" : "new");
  const goTo = (i: number) => { if (interactive) visit(i, "you"); };
  const unplaced = open && !spots[open.i].at;

  return (
    <div ref={root} className="pic-body" data-dock={side.at} data-list={side.list || undefined} data-way={way} style={{ "--side": `${side.size}px` } as CSSProperties}>
      <div ref={stageEl} className="pic-stage" tabIndex={interactive && isReady ? 0 : -1} role="group" aria-label={searching ? `${data.alt} ${words.aim}` : data.alt}
        data-ready={isReady || undefined} data-zoomed={zoomedIn || undefined} data-moving={moving || undefined} data-live={interactive || undefined}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}>
        <div className="pic-plate" style={on ? at(on) : contain}>{picture("a")}</div>
        {compare && (
          <div className="pic-plate" style={on ? { ...at(apart ? { ...on, x: on.x + stage!.w / 2 + rem * 0.25 } : on), clipPath: line ? `inset(0 0 0 ${line.x - on.x}px)` : apart ? `inset(0 0 0 ${Math.max(0, -on.x)}px)` : undefined } : { ...contain, clipPath: "inset(0 0 0 50%)" }}>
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
                <button type="button" data-own className="pic-mark" data-tone={rowTone(i)} aria-label={s.name} disabled={!interactive} style={{ left: p.x, top: p.y }}
                  onClick={() => goTo(i)} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
              )}
              {/* Always there, so it can be measured before it is needed. */}
              <span className="pic-tag" data-tag={i} data-on={(spot && !moving && isReady) || undefined} data-tone={open?.i === i ? tone : undefined} aria-hidden
                data-own={spot ? "" : undefined} style={{ left: spot?.x ?? 0, top: spot?.y ?? 0 }}
                onClick={() => { if (open?.i !== i) goTo(i); }} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>{s.name}</span>
            </div>
          );
        })}

        {compare && (
          <>
            {compare.names.map((name, i) => {
              const w = tags[`c${i}`]?.w ?? 0;
              const pad = rem * 0.6;
              const roomy = !line || (i === 0 ? line.x - line.from : line.to - line.x) > w + pad;
              const x = !on || !stage ? 0 : apart ? (i === 0 ? Math.max(0, on.x) : stage.w / 2 + rem * 0.25 + Math.max(0, on.x)) + pad : i === 0 ? line!.from + pad : line!.to - w - pad;
              return (
                <button key={i} type="button" data-own data-tag={`c${i}`} className="pic-tag pic-state" data-on={(on && roomy) || undefined} disabled={!interactive || apart}
                  aria-label={words.only(name)} tabIndex={roomy ? 0 : -1} 
                  style={{ left: x, top: (on ? Math.max(0, on.y) : 0) + pad, maxWidth: on && pane ? Math.max(rem * 3, (line ? line.to - line.from : pane.w * 2) / 2 - pad * 2.2) : undefined }} onClick={() => slide(i === 0 ? 1 : 0, "you")}>{name}</button>
              );
            })}
            {line && (
              <div className="pic-line" style={{ left: line.x, top: line.top, height: line.bottom - line.top }}>
                <button type="button" data-divider className="pic-handle" role="slider" aria-label={words.divider(...compare.names)} aria-valuemin={0} aria-valuemax={100}
                  aria-valuenow={Math.round(divider * 100)} disabled={!interactive} onKeyDown={dividerKeys}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 6l-6 6 6 6M16 6l6 6-6 6" /></svg>
                </button>
              </div>
            )}
          </>
        )}

        {interactive && isReady && (
          <div className="pic-tools" data-own data-up={toolsUp || undefined}>
            {zoomedIn && <button type="button" aria-label={words.whole} title={words.whole} onClick={whole}><Icon d={ICON.whole} /></button>}
            <button type="button" aria-label={words.zoomOut} title={words.zoomOut} disabled={!zoomedIn} onClick={() => zoomBy(1 / 1.8)}><Icon d={ICON.out} /></button>
            <button type="button" aria-label={words.zoomIn} title={words.zoomIn} disabled={view.k >= most - 0.01} onClick={() => zoomBy(1.8)}><Icon d={ICON.in} /></button>
          </div>
        )}
      </div>

      {state !== "failed" && (data.caption || from || data.source === "generated" || spots.length > 0) && (
        <figcaption className="pic-panel">
          {spots.length === 0 ? data.caption && <p className="pic-caption">{data.caption}</p> : (
            <div className="pic-read">
              {side.list ? (
                <>
                  <div className="pic-stack">
                    <div data-on={said.kind !== "miss" && !(way === "find" && done) || undefined}>
                      {head && <p className={way === "find" ? "pic-head" : "pic-caption"}>{head}</p>}
                      <p className="pic-quiet">{way === "find" ? words.toFind(toFind) : words.tapName}</p>
                    </div>
                    {way === "find" && (
                      <>
                        <div data-on={(said.kind !== "miss" && done) || undefined}><p className="pic-head">{words.result(found, toFind)}</p><p className="pic-quiet">{words.tapName}</p></div>
                        <Miss said={said} />
                      </>
                    )}
                  </div>
                  <ol className="pic-list">
                    {spots.map((s, i) => (way === "find" && !s.at ? null : (
                      <li key={s.name} data-open={open?.i === i || undefined} data-tone={rowTone(i)}>
                        {way === "find" && !how[i] ? <span className="pic-row empty" aria-label={words.notYet}><i className="pic-dot" /><b /></span> : (
                          <button type="button" className="pic-row" disabled={!interactive} aria-expanded={open?.i === i} onClick={() => goTo(i)} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                            <i className="pic-dot" /><span>{s.name}</span>{how[i] === "shown" && <small>{words.shown}</small>}
                          </button>
                        )}
                        <div className="pic-fold"><div><p>{way !== "find" || how[i] ? s.says : ""}</p>{open?.i === i && unplaced && <p className="pic-quiet">{words.unmarked}</p>}</div></div>
                      </li>
                    )))}
                  </ol>
                </>
              ) : (
                <div className="pic-stack">
                  <div data-on={(said.kind === "rest" && !(way === "find" && done)) || undefined}>
                    {head && <p className={way === "find" ? "pic-head" : "pic-caption"}>{head}</p>}
                    <p className="pic-quiet">{way === "find" ? words.toFind(toFind) : toFind ? words.tapMark : ""}</p>
                  </div>
                  {way === "find" && (
                    <>
                      <div data-on={(said.kind === "rest" && done) || undefined}><p className="pic-head">{words.result(found, toFind)}</p><p className="pic-quiet">{words.readAgain}</p></div>
                      <Miss said={said} />
                    </>
                  )}
                  {spots.map((s, i) => (
                    <div key={s.name} data-on={(said.kind === "spot" && open?.i === i) || undefined}>
                      <p className="pic-head">{s.name}{how[i] === "shown" && <small> {words.shown}</small>}</p><p>{s.says}</p>
                      {!s.at && <p className="pic-quiet">{words.unmarked}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {spots.length > 0 && (
            <div className="pic-way">
              <div className="pic-far" role="img" aria-label={way === "find" ? words.foundOf(got, toFind) : words.progress(seen.filter(Boolean).length, spots.length)}>
                {spots.map((s, i) => (way === "find" && !s.at ? null : <i key={s.name} data-tone={rowTone(i)} />))}
              </div>
              {searching ? <button type="button" className="pic-btn quiet" disabled={!interactive} onClick={() => showOne("you")}>{words.show}</button>
                : (
                  <button type="button" className={`pic-btn${way === "spots" && !done ? "" : " quiet"}`} disabled={!interactive} onClick={() => next("you")}>
                    {open ? (open.i === spots.length - 1 ? words.whole : words.next) : done ? words.again : words.start}
                  </button>
                )}
            </div>
          )}
          {(from || data.source === "generated") && (
            <p className="pic-from">
              {from ? <>{words.source}{": "}<a href={from.href} target="_blank" rel="noreferrer noopener" title={from.href}>{from.host}</a></> : words.generated}
            </p>
          )}
        </figcaption>
      )}
    </div>
  );
}

type Grab =
  | { kind: "pan" | "divide"; from: Point; view: View; moved: boolean; t: number; last: Point; lastT: number; speed: Point }
  | { kind: "pinch"; apart: number; k: number; held: Point; moved: true };

function Miss({ said }: { said: Said }) {
  return (
    <div data-on={said.kind === "miss" || undefined} role="status">
      {said.kind === "miss" && <><p className="pic-said">{said.text}</p>{said.hint && <p className="pic-quiet">{said.hint}</p>}</>}
    </div>
  );
}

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
