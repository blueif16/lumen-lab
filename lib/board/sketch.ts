// A drawing by hand on a board (docs/design/board.md, "Drawing by hand"): what he writes is a few strokes in units of the
// sketch's own, tied to each other by name ("from ball.bottom", "at the middle of side 1-2"). This turns them into lines and
// finds room for their labels. Pure and the same everywhere: the server checks a sketch with it before anyone sees it, the
// page draws it, and the player knows from it how long the drawing takes.
//
// Everything a layout gives is in pixels of the board (BOARD_WIDTH_PX wide) at the width the sketch was given; the page
// scales the whole of it when the student makes the sketch bigger or smaller.
import { readFormula } from "./formula";
import { placeWidth } from "./place";
import { TYPE_SCALE } from "./sizes";
import { COLUMN_PX, type AnyThing, type DrawnStroke, type InkColor, type PenStroke, type Side, type Sketch, type SketchPoint, type Stroke, type WrittenItem } from "./types";

export type Pt = [number, number];
export interface Box { x: number; y: number; w: number; h: number }

/** Words beside or inside a stroke. `x` is the left edge, the middle or the right edge, as `align` says; `y` is the middle. */
export interface SketchLabel { text: string; x: number; y: number; align: "left" | "center" | "right"; font: number; maxWidth: number; box: Box }

/** One stroke, ready to draw: its runs one after another, each a line the pen draws without lifting. */
export interface SketchLine {
  id: string;
  kind: DrawnStroke["draw"];
  runs: Pt[][];
  length: number;
  width: number;
  dash: boolean;
  /** "you": the student's own pen. */
  color: InkColor | "you";
  labels: SketchLabel[];
  /** Where its line is, without its label; a label on its own: where that is. */
  box: Box;
  /** How long a hand takes over it, with its label. */
  seconds: number;
  /** What it says or looks like, for a screen reader. */
  says: string;
}
export interface SketchLayout {
  lines: SketchLine[];
  /** What is drawn on: the units he gave, and more wherever a stroke or a label needs it. */
  box: Box;
  /** The width the drawing is fitted to: its place's, or its own when it needs more. */
  fit: number;
  /** Pixels a unit takes. */
  unit: number;
  /** What couldn't be drawn as written, in words he can act on, by stroke. */
  dropped: { id: string; why: string }[];
  /** What was drawn, but not quite as he may have meant it. */
  notes: string[];
}

/** Room left and right of a drawing in its place, as for text (board.css), and above and below it. */
export const SKETCH_PAD = { x: 14, y: 14 };
/** However wide its place, a drawing is never taller than this: it stays in view as a whole. */
const TALLEST = 560;
const LABEL = 24, SMALL = 19, LINE_HEIGHT = 1.28;
const WIDTH = 3.4, THIN = 2.2;
/** The sizes words inside a shape may have, the free room a box keeps round them, and how much wider a box gets for them. */
const INSIDE = [1, 0.86, 0.76], ROOM = { x: 18, y: 8 }, MOST_WIDER = 1.5;
/** How far outside the sketch a stroke may go, in parts of its longer side. Up to there the sketch grows with it; a number
 *  further out is a slip, and growing for it would shrink everything else to nothing. */
const REACH = 0.4;
/** A pen that doesn't hurry: board pixels a second, and the least and the most one stroke takes. */
const HAND = { speed: 640, least: 0.22, most: 1.3, lift: 0.1, glyph: 0.035, labelLeast: 0.2, labelMost: 1 };

/* ---------- points ---------- */

const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const half = (a: Pt, b: Pt, t = 0.5): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const one = (v: Pt): Pt => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
const left = (v: Pt): Pt => [v[1], -v[0]]; // a quarter turn: for a line going right, up
export const boxOf = (pts: readonly Pt[]): Box => {
  if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
const join = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
export const lengthOf = (run: readonly Pt[]) => run.reduce((sum, p, i) => sum + (i ? far(run[i - 1], p) : 0), 0);
const inside = (p: Pt, ring: readonly Pt[]) => {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) is = !is;
  }
  return is;
};
/** The point of a line nearest to `p`, and which way the line goes there. */
function nearest(p: Pt, run: readonly Pt[]): { at: Pt; dir: Pt; away: number } {
  let best = { at: run[0], dir: [1, 0] as Pt, away: Infinity };
  for (let i = 1; i < run.length; i++) {
    const a = run[i - 1], d = sub(run[i], a), l2 = d[0] ** 2 + d[1] ** 2;
    if (!l2) continue;
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2));
    const at = add(a, d, t), away = far(p, at);
    if (away < best.away) best = { at, dir: one(d), away };
  }
  return best;
}
/** The point a part `t` (0 to 1) of the way along a line, and which way it goes there. */
export function along(run: readonly Pt[], t: number): { at: Pt; dir: Pt } {
  let rest = lengthOf(run) * Math.min(1, Math.max(0, t));
  for (let i = 1; i < run.length; i++) {
    const l = far(run[i - 1], run[i]);
    if (l && (rest <= l || i === run.length - 1)) return { at: half(run[i - 1], run[i], Math.min(1, rest / l)), dir: one(sub(run[i], run[i - 1])) };
    rest -= l;
  }
  return { at: run.at(-1)!, dir: [1, 0] };
}
/** Of a line's two sides, the upper one; of an upright line's, the right one. */
const upward = (n: Pt): Pt => (n[1] < -0.05 || (Math.abs(n[1]) <= 0.05 && n[0] > 0) ? n : [-n[0], -n[1]]);
/** Where the way from `from` to `to` first meets a closed outline. */
function crossing(from: Pt, to: Pt, ring: readonly Pt[]): Pt | null {
  const d = sub(to, from);
  let best: number | null = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], e = sub(ring[(i + 1) % ring.length], a), det = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(det) < 1e-9) continue;
    const s = sub(a, from), t = (s[0] * e[1] - s[1] * e[0]) / det, u = (s[0] * d[1] - s[1] * d[0]) / det;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  }
  return best === null ? null : add(from, d, best);
}
/** Whether a line drawn by hand comes back to about where it began, with something of an inside: a ring, and not there and back. */
export function comesBack(path: readonly Pt[]): boolean {
  const length = lengthOf(path), b = boxOf(path), thin = Math.min(b.w, b.h);
  return far(path[0], path.at(-1)!) < Math.max(26, length * 0.22) && thin > 14 && thin > length * 0.06;
}
/** A smooth line through the points. */
function smooth(pts: readonly Pt[]): Pt[] {
  if (pts.length < 3) return [...pts];
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 2] ?? pts[i - 1], p1 = pts[i - 1], p2 = pts[i], p3 = pts[i + 1] ?? p2;
    // Catmull-Rom, with the pull of each neighbour held to this piece's own length, so that uneven points make no loops.
    const l = far(p1, p2), pull = (a: Pt, b: Pt): Pt => { const v = sub(b, a), len = Math.hypot(v[0], v[1]); return len ? add([0, 0], v, Math.min(1 / 6, l / (2.6 * len))) : [0, 0]; };
    const c1 = add(p1, pull(p0, p2)), c2 = add(p2, pull(p1, p3), -1), steps = Math.max(4, Math.ceil(l / 7));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, u = 1 - t;
      out.push([u ** 3 * p1[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t ** 3 * p2[0], u ** 3 * p1[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t ** 3 * p2[1]]);
    }
  }
  return out;
}

/* ---------- a human hand ---------- */

const seedOf = (text: string) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return (h >>> 0) / 2 ** 32; };

/** A line as a steady hand draws it: a pixel or so off here and there, never at its ends, so what is tied together stays so. */
export function byHand(run: readonly Pt[], seed: string): Pt[] {
  const total = lengthOf(run);
  if (total < 24) return [...run];
  const s = seedOf(seed) * 40, reach = Math.min(1.5, total / 130);
  const wave = (at: number, k: number) => Math.sin(at / 47 + s * k) * 0.6 + Math.sin(at / 21 + s * k * 1.7) * 0.25 + Math.sin(at / 103 + s * k * 0.6) * 0.5;
  const out: Pt[] = [];
  let at = 0;
  run.forEach((p, i) => {
    if (i) {
      const from = run[i - 1], l = far(from, p), steps = Math.max(1, Math.ceil(l / 9));
      for (let k = 1; k <= steps; k++) {
        const here = at + (l * k) / steps, calm = Math.min(1, here / 40, (total - here) / 40) * reach, q = half(from, p, k / steps);
        out.push([q[0] + wave(here, 1) * calm, q[1] + wave(here + 200, 1.3) * calm]);
      }
      at += l;
    } else out.push(p);
  });
  return out;
}

/** A line as an SVG path. */
export const pathOf = (run: readonly Pt[]) => run.map(([x, y], i) => `${i ? "L" : "M"}${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`).join("");

/** The first `length` pixels of a stroke's runs, and where the pen is then. */
export function drawnUpTo(runs: readonly Pt[][], length: number): { runs: Pt[][]; pen: Pt } {
  const out: Pt[][] = [];
  let rest = length, pen = runs[0]?.[0] ?? [0, 0];
  for (const run of runs) {
    if (rest <= 0) break;
    const piece: Pt[] = [run[0]];
    pen = run[0];
    for (let i = 1; i < run.length && rest > 0; i++) {
      const l = far(run[i - 1], run[i]);
      pen = l <= rest ? run[i] : half(run[i - 1], run[i], rest / l);
      piece.push(pen);
      rest -= l;
    }
    out.push(piece);
  }
  return { runs: out, pen };
}

/* ---------- words ---------- */

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\uFF00-\uFFEF]/u;
/** About how wide a word is, in widths of its type's size. */
const wordWidth = (word: string) => [...word].reduce((sum, c) => sum + (WIDE.test(c) ? 1 : /[ilj.,:;'|!]/.test(c) ? 0.3 : /[mwMW@]/.test(c) ? 0.9 : /[A-Z]/.test(c) ? 0.7 : /[abdgpq]/.test(c) ? 0.64 : 0.57), 0);
/** Maths as the glyphs that show: no commands, a fraction as wide as its wider half. */
function mathWidth(tex: string): { w: number; tall: boolean } {
  let tall = false;
  let t = tex;
  for (let was = ""; was !== t;) {
    was = t;
    t = t.replace(/\\d?t?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a: string, b: string) => { tall = true; return a.length > b.length ? a : b; });
  }
  t = t.replace(/\\(?:sin|cos|tan|log|lim|max|min)\b/g, "xx").replace(/\\(text|mathrm|vec|hat|bar|overline|operatorname)\s*/g, "").replace(/\\(?:left|right|,|;|!|quad|displaystyle)/g, "").replace(/\\[a-zA-Z]+/g, "x");
  const small = (t.match(/[_^](\{[^{}]*\}|.)/g) ?? []).join("").replace(/[_^{}]/g, "").length;
  return { w: (t.replace(/[_^{}\s$\\]/g, "").length - small) * 0.62 + small * 0.42 + (t.match(/[=+<>]|\\cdot/g) ?? []).length * 0.65 + (t.match(/[A-Z]/g) ?? []).length * 0.25, tall };
}
/** About how big words come out, wrapped at `maxWidth`, or at the longest word if that is wider: a word is never broken. */
export function wordsSize(text: string, font: number, maxWidth: number): { w: number; h: number; lines: number } {
  const pieces = text.split(/(\$[^$]+\$)/).flatMap((p) => {
    if (/^\$[^$]+\$$/.test(p)) { const m = mathWidth(p.slice(1, -1)); return [{ w: m.w * font, tall: m.tall, space: false }]; }
    return (p.replace(/\*\*/g, "").match(/\s+|[^\s]+/g) ?? []).flatMap((word) => (/^\s/.test(word) ? [{ w: 0.28 * font, tall: false, space: true }]
      : WIDE.test(word) ? [...word].map((c) => ({ w: wordWidth(c) * font, tall: false, space: false })) : [{ w: wordWidth(word) * font, tall: false, space: false }]));
  });
  const most = Math.max(maxWidth, ...pieces.map((p) => p.w));
  let w = 0, line = 0, lines = 1, tall = false;
  for (const p of pieces) {
    if (line + p.w > most && line > 0 && !p.space) { lines++; line = 0; }
    if (p.space && !line) continue;
    line += p.w;
    tall ||= p.tall;
    w = Math.max(w, line);
  }
  return { w: Math.min(w, most), h: lines * font * LINE_HEIGHT + (tall ? font * 0.8 : 0), lines };
}

/* ---------- strokes into shapes ---------- */

class Broken extends Error {}

interface Frame { x0: number; x1: number; y0: number; y1: number; across: { from: number; to: number }; up: { from: number; to: number } }
/** A stroke with its place worked out. */
interface Shape {
  stroke: Stroke;
  runs: Pt[][];
  /** Axes: where the numbers along each of them stand. */
  rows?: Box[];
  /** The outline of a closed stroke: arrows end on it, labels go inside it, hatching fills it. */
  ring: Pt[] | null;
  /** The line anchors go along: an open stroke's own, or the outline. */
  way: Pt[];
  corners: Pt[];
  middle: Pt;
  /** The four sides of a closed stroke, turned with it, and which way is out. */
  sides: Record<"top" | "bottom" | "left" | "right", { at: Pt; out: Pt }> | null;
  frame: Frame | null;
  f: ((x: number) => number) | null;
  labels: SketchLabel[];
  /** Not drawn, only there to be pointed at: words standing alone. */
  words: boolean;
}
/** A place a point names: where, which way the line goes there, which way is out, and the whole stroke when it names no part. */
interface Spot { at: Pt; dir?: Pt; out?: Pt; whole?: Shape }

const NAMES = { top: "top", above: "top", bottom: "bottom", below: "bottom", left: "left", right: "right" } as const;
const LINES = new Set(["line", "arrow", "curve"]);

/** Everything about one sketch while it is worked out. */
class Working {
  readonly unit: number;
  readonly W: number;
  readonly H: number;
  readonly type: number;
  readonly fit: number;
  readonly shapes = new Map<string, Shape>();
  readonly dropped: { id: string; why: string }[] = [];
  readonly notes: string[] = [];
  private readonly byId: Map<string, Stroke>;
  /** The student's own lines: he can start from them and point at them, as from any stroke. */
  private readonly pens: Map<string, PenStroke>;
  private readonly busy = new Set<string>();
  private readonly failed = new Set<string>();

  constructor(readonly sketch: Sketch) {
    this.fit = placeWidth(sketch.place) * COLUMN_PX - 2 * SKETCH_PAD.x;
    const [w, h] = sketch.units.map((n) => (Number.isFinite(n) && n > 0 ? n : 10));
    this.unit = sketch.kind === "pen" ? 1 : Math.min(this.fit / w, TALLEST / h);
    this.W = w * this.unit;
    this.H = h * this.unit;
    this.type = TYPE_SCALE[sketch.size ?? "m"];
    this.byId = new Map(sketch.strokes.flatMap((s) => (s.draw === "pen" ? [] : [[s.id, s] as const])));
    this.pens = new Map(sketch.strokes.flatMap((s) => (s.draw === "pen" ? [[s.id, s] as const] : [])));
  }

  /** What is there to be named: not what was rubbed out, though a stroke that started from that stays where it is. */
  private names(asker: string): string[] {
    return this.sketch.strokes.filter((s) => s.id !== asker && !s.rubbed && !this.failed.has(s.id)).map((s) => s.id);
  }
  /** A line of the student's, as a place to start from: a ring has an inside, anything else is a line. */
  private inked(p: PenStroke): Shape {
    const way = penRun(p, this.unit), ring = comesBack(way) ? way : null, middle = ring ? centre(ring) : along(way, 0.5).at;
    return {
      stroke: { id: p.id, draw: "curve" }, runs: [way], way: ring ? [...way, way[0]] : way, ring, corners: [], middle,
      sides: ring ? sidesOf(boxOf(ring)) : null, frame: null, f: null, labels: [], words: false,
    };
  }
  /** Whether a place is so far outside the sketch that it can't be meant. */
  private lost([x, y]: Pt): boolean {
    const by = Math.max(this.W, this.H) * REACH;
    return !(x > -by && y > -by && x < this.W + by && y < this.H + by);
  }
  private readonly size = () => `${this.sketch.id}, which is ${this.sketch.units.join(" by ")} units`;

  /** The stroke with this name, worked out: also one written further down. */
  shape(id: string, asker: string): Shape {
    const done = this.shapes.get(id);
    if (done) return done;
    const pen = this.pens.get(id);
    if (pen) {
      const shape = this.inked(pen);
      this.shapes.set(id, shape);
      return shape;
    }
    const stroke = this.byId.get(id);
    if (!stroke || this.failed.has(id)) {
      const names = this.names(asker);
      throw new Broken(this.failed.has(id) ? `it needs ${id}, which couldn't be drawn` : `there is no "${id}" in ${this.sketch.id}${names.length ? `; it has ${names.slice(0, 12).join(", ")}` : ""}`);
    }
    if (this.busy.has(id)) throw new Broken(`it and ${asker} each start from the other`);
    this.busy.add(id);
    try {
      const shape = this.build(stroke);
      if (!stroke.on && shape.runs.some((run) => run.some((p) => this.lost(p)))) throw new Broken(`it goes far outside ${this.size()}`);
      this.shapes.set(id, shape);
      return shape;
    } finally {
      this.busy.delete(id);
    }
  }

  /** Works out a stroke, or says why it can't be drawn. */
  try(id: string): Shape | null {
    try {
      return this.shape(id, id);
    } catch (e) {
      if (!(e instanceof Broken)) throw e;
      this.failed.add(id);
      this.dropped.push({ id, why: e.message });
      return null;
    }
  }

  /* points */

  private frameOf(s: Stroke): Frame | null {
    if (!s.on) return null;
    const f = this.shape(s.on, s.id).frame;
    if (!f) throw new Broken(`"on" is for axes, and ${s.on} isn't`);
    return f;
  }
  private value(f: Frame, x: number, y: number): Pt {
    return [f.x0 + ((x - f.across.from) / (f.across.to - f.across.from)) * (f.x1 - f.x0), f.y1 - ((y - f.up.from) / (f.up.to - f.up.from)) * (f.y1 - f.y0)];
  }

  /** A named place: "ball", "ball.top", "ball.top+2", "tri.2", "tri.1-2", "tri.1-2.30%", "rope.end", "f.x=2", "c.30deg". */
  private named(text: string, asker: Stroke): Spot {
    const own = `${this.sketch.id}.`;
    const ref = text.startsWith(own) && !this.byId.has(this.sketch.id) ? text.slice(own.length) : text;
    const dot = ref.indexOf(".");
    const id = (dot < 0 ? ref : ref.slice(0, dot)).trim();
    let part = dot < 0 ? "" : ref.slice(dot + 1).trim().toLowerCase();
    const s = this.shape(id, asker.id);
    if (!part) return { at: s.middle, whole: s };
    let further = 0;
    const plus = /^(.*?)\s*\+\s*(\d+(?:\.\d+)?)$/.exec(part);
    if (plus) [part, further] = [plus[1], Number(plus[2]) * this.unit];
    const spot = this.part(s, part);
    if (!spot) throw new Broken(`${id} has no "${part}"${s.corners.length ? `; it has ${s.corners.length} corners, ${id}.1 to ${id}.${s.corners.length}` : `; try ${id}.top, ${id}.right or ${s.ring ? `${id}.center` : `${id}.end`}`}`);
    const out = spot.out ?? (spot.dir ? upward(left(spot.dir)) : ([0, -1] as Pt));
    return further ? { ...spot, at: add(spot.at, out, further) } : spot;
  }

  private part(s: Shape, part: string): Spot | null {
    const { way, corners, ring, frame } = s;
    let m: RegExpExecArray | null;
    if (/^(center|centre|middle|mid)$/.test(part)) return ring || s.words || frame ? { at: s.middle } : along(way, 0.5);
    if (frame && /^(origin|start)$/.test(part)) return { at: this.value(frame, clampTo(frame.across, 0), clampTo(frame.up, 0)) };
    if ((m = /^x\s*=\s*(-?\d+(?:\.\d+)?)$/.exec(part))) {
      const x = Number(m[1]);
      if (frame) return { at: this.value(frame, x, clampTo(frame.up, 0)) };
      const axes = s.stroke.on ? this.shape(s.stroke.on, s.stroke.id).frame : null;
      if (!axes) return null;
      if (s.f) {
        const at = this.value(axes, x, s.f(x)), next = this.value(axes, x + (axes.across.to - axes.across.from) / 200, s.f(x + (axes.across.to - axes.across.from) / 200));
        if (!at.every(Number.isFinite)) return null;
        return { at, dir: one(sub(next, at)) };
      }
      const px = this.value(axes, x, 0)[0];
      for (let i = 1; i < way.length; i++) if ((way[i - 1][0] - px) * (way[i][0] - px) <= 0 && way[i][0] !== way[i - 1][0]) return { at: half(way[i - 1], way[i], (px - way[i - 1][0]) / (way[i][0] - way[i - 1][0])), dir: one(sub(way[i], way[i - 1])) };
      return null;
    }
    if ((m = /^(-?\d+(?:\.\d+)?)\s*(?:deg|degrees|°)$/.exec(part)) && s.stroke.draw === "circle") {
      const a = (-Number(m[1]) * Math.PI) / 180, b = boxOf(ring!);
      return { at: [s.middle[0] + (Math.cos(a) * b.w) / 2, s.middle[1] + (Math.sin(a) * b.h) / 2], out: one([Math.cos(a), Math.sin(a)]) };
    }
    if ((m = /^(\d+)-(\d+)(?:\.(\d+(?:\.\d+)?)%)?$/.exec(part))) {
      const a = corners[Number(m[1]) - 1], b = corners[Number(m[2]) - 1];
      if (!a || !b || a === b) return null;
      const dir = one(sub(b, a)), at = half(a, b, m[3] ? Number(m[3]) / 100 : 0.5), n = left(dir);
      const outward = ring ? (inside(add(at, n, 3), ring) ? ([-n[0], -n[1]] as Pt) : n) : upward(n);
      return { at, dir, out: outward };
    }
    if ((m = /^(\d+)$/.exec(part))) {
      const at = corners[Number(m[1]) - 1];
      return at ? { at, out: one(sub(at, s.middle)) } : null;
    }
    if ((m = /^(\d+(?:\.\d+)?)%$/.exec(part))) return along(way, Number(m[1]) / 100);
    if (!ring && /^(start|from|tail)$/.test(part)) return along(way, 0);
    if (!ring && /^(end|to|tip|head)$/.test(part)) return along(way, 1);
    const names = part.split(/[-_\s]/);
    if (names.length === 2 && names.every((n) => n in NAMES)) {
      const b = boxOf(way), at: Pt = [names.includes("left") ? b.x : b.x + b.w, names.includes("top") || names.includes("above") ? b.y : b.y + b.h];
      return { at, out: one(sub(at, s.middle)) };
    }
    if (part in NAMES) {
      const side = NAMES[part as keyof typeof NAMES];
      if (s.sides) return s.sides[side];
      if (frame) return side === "top" ? { at: [this.value(frame, clampTo(frame.across, 0), 0)[0], frame.y0], out: [0, -1] } : side === "right" ? { at: [frame.x1, this.value(frame, 0, clampTo(frame.up, 0))[1]], out: [1, 0] }
        : side === "bottom" ? { at: [(frame.x0 + frame.x1) / 2, frame.y1], out: [0, 1] } : { at: [frame.x0, (frame.y0 + frame.y1) / 2], out: [-1, 0] };
      // An open line: its highest, lowest, leftmost or rightmost point.
      const k = side === "top" || side === "bottom" ? 1 : 0, most = side === "top" || side === "left" ? -1 : 1;
      return { at: way.reduce((a, b) => ((b[k] - a[k]) * most > 0.01 ? b : a)), out: k ? [0, most] : [most, 0] };
    }
    return null;
  }

  /** A point as he wrote it. Numbers that all but hit a corner or an end of an earlier stroke mean that. */
  spot(p: SketchPoint, s: Stroke, snap: "ends" | "lines" | false = "ends"): Spot {
    if (typeof p === "string") {
      const pair = /^\s*\[?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]?\s*$/.exec(p);
      return pair ? this.spot([Number(pair[1]), Number(pair[2])], s, snap) : this.named(p, s);
    }
    const frame = this.frameOf(s);
    if (!Array.isArray(p)) {
      const from = this.named(p.of, s);
      const k: Pt = frame ? [(frame.x1 - frame.x0) / (frame.across.to - frame.across.from), -(frame.y1 - frame.y0) / (frame.up.to - frame.up.from)] : [this.unit, this.unit];
      const at: Pt = [from.at[0] + p.dx * k[0], from.at[1] + p.dy * k[1]];
      if (this.lost(at)) throw new Broken(`${p.dx} right and ${p.dy} down of ${p.of} is far outside ${this.size()}`);
      return { at, ...(from.dir && { dir: from.dir }) };
    }
    const [x, y] = p;
    if (frame) {
      const { across, up } = frame, over = (v: number, a: { from: number; to: number }) => Math.max(a.from - v, v - a.to) / (a.to - a.from);
      if (over(x, across) > 0.08) throw new Broken(`x is ${x}, but ${s.on} goes from ${across.from} to ${across.to}`);
      if (over(y, up) > 0.12) throw new Broken(`y is ${y}, but ${s.on} goes from ${up.from} to ${up.to}`);
      return { at: this.value(frame, x, y) };
    }
    const at: Pt = [x * this.unit, y * this.unit];
    if (this.lost(at)) throw new Broken(`[${x}, ${y}] is far outside ${this.size()}`);
    if (!snap) return { at };
    const near = Math.max(this.W, this.H) * 0.022;
    let best: { at: Pt; away: number } | null = null;
    for (const o of this.shapes.values()) {
      if (o.words) continue;
      for (const c of o.corners.length ? o.corners : o.ring ? [] : [o.way[0], o.way.at(-1)!]) if (far(c, at) < Math.min(near, best?.away ?? Infinity)) best = { at: c, away: far(c, at) };
    }
    if (!best && snap === "lines") for (const o of this.shapes.values()) {
      if (o.words || o.frame) continue;
      const n = nearest(at, o.ring ? [...o.ring, o.ring[0]] : o.way);
      if (n.away < Math.min(near, best?.away ?? Infinity)) best = { at: n.at, away: n.away };
    }
    return { at: best?.at ?? at };
  }

  /* one stroke */

  private build(s: Stroke): Shape {
    const base = { stroke: s, ring: null, corners: [], sides: null, frame: null, f: null, labels: [], words: false } satisfies Partial<Shape>;
    const points = (least: number, what: string): SketchPoint[] => {
      if (!s.points || s.points.length < least) throw new Broken(`a ${s.draw} needs "points": ${what}`);
      return s.points;
    };
    const at = (what: string): SketchPoint => {
      const p = s.at ?? (s.points?.length === 1 ? s.points[0] : undefined);
      if (!p) throw new Broken(`a ${s.draw} needs "at": ${what}`);
      return p;
    };
    switch (s.draw) {
      case "line":
      case "arrow":
      case "curve": {
        if (s.draw === "curve" && s.fn) return this.graph(s, base);
        const spots = points(2, "at least the two places it goes between").map((p) => this.spot(p, s, s.on ? false : "lines"));
        let way = this.joined(spots, s);
        if (s.draw !== "line") way = smooth(way);
        if (lengthOf(way) < 3) throw new Broken("it starts and ends in the same place");
        return { ...base, runs: s.draw === "arrow" ? [way, this.head(way)] : [way], way, corners: s.draw === "line" && way.length > 2 ? way : [], middle: along(way, 0.5).at };
      }
      case "polygon": {
        const corners = points(3, "three corners or more").map((p) => this.spot(p, s).at);
        return this.closed(s, corners, base);
      }
      case "box": {
        const rest = this.resting(s);
        if (rest) return rest;
        const [a, b] = points(2, 'two opposite corners (or "rests", "w" and "h")').map((p) => this.spot(p, s).at);
        const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
        let x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
        if (x1 - x0 < 4 || y1 - y0 < 4) throw new Broken("its two corners are on one line, so it has no size");
        // A box round its words is as wide as they need: he can't know how wide words come out. Everything tied to it goes along.
        const more = !s.label || s.side || s.on ? 0 : this.wider(s.label, x1 - x0, y1 - y0);
        [x0, x1] = [x0 - more / 2, x1 + more / 2];
        return this.closed(s, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], base);
      }
      case "circle": {
        const rest = this.resting(s);
        if (rest) return rest;
        if (!s.r) throw new Broken('a circle needs "r", its radius');
        return this.round(s, this.spot(at("its middle"), s, false).at, s.r * this.unit, (s.ry ?? s.r) * this.unit, base);
      }
      case "dot": {
        const p = this.spot(at("where it is"), s).at, r = 5, ring = circle(p, r, r, 12);
        return { ...base, runs: [circle(p, 2.6, 2.6, 14, 2)], way: ring, ring, middle: p, sides: sidesOf(boxOf(ring)) };
      }
      case "label": {
        if (!s.label) throw new Broken('a label needs "label", its words');
        const spot = this.spot(at("its middle"), s, false);
        const font = LABEL * this.type, size = wordsSize(s.label, font, 300 * this.type);
        const o = spot.whole || spot.out ? null : spot.at;
        const c = o ?? add(spot.at, spot.out ?? [0, -1], 20 + size.h / 2);
        const b = { x: c[0] - size.w / 2 - 6, y: c[1] - size.h / 2 - 2, w: size.w + 12, h: size.h + 4 };
        const ring: Pt[] = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
        return { ...base, runs: [], way: ring, ring, middle: c, sides: sidesOf(b), words: true };
      }
      case "angle": {
        const [p, c, q] = points(3, "a point on one side, the corner, a point on the other side").map((x) => this.spot(x, s).at);
        const u = one(sub(p, c)), v = one(sub(q, c)), r = Math.min(38, far(p, c) * 0.4, far(q, c) * 0.4);
        const turn = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
        const from = Math.atan2(u[1], u[0]);
        const way: Pt[] = Math.abs(Math.abs(turn) - Math.PI / 2) < 0.03
          ? [add(c, u, r * 0.6), add(add(c, u, r * 0.6), v, r * 0.6), add(c, v, r * 0.6)]
          : Array.from({ length: 17 }, (_, i) => add(c, [Math.cos(from + (turn * i) / 16), Math.sin(from + (turn * i) / 16)], r));
        const mid = one([Math.cos(from + turn / 2), Math.sin(from + turn / 2)]);
        return { ...base, runs: [way], way, middle: add(c, mid, r), corners: [c] };
      }
      case "brace":
      case "bracket": {
        const [p, q] = points(2, "its two ends").map((x) => this.spot(x, s).at);
        if (far(p, q) < 16) throw new Broken("its two ends are too close together");
        const dir = one(sub(q, p));
        let out = left(dir);
        if (s.side) { const want = OUT[s.side]; if (out[0] * want[0] + out[1] * want[1] < 0) out = [-out[0], -out[1]]; }
        else if (this.crowd(p, q, out) > this.crowd(p, q, [-out[0], -out[1]])) out = [-out[0], -out[1]];
        const gap = 7, d = Math.min(10, far(p, q) / 6), a = add(p, out, gap), b = add(q, out, gap), m = half(a, b);
        const bend = (x: Pt, corner: Pt, y: Pt): Pt[] => Array.from({ length: 7 }, (_, i) => half(half(x, corner, i / 6), half(corner, y, i / 6), i / 6));
        const way = s.draw === "bracket" ? [a, add(a, out, d), add(b, out, d), b]
          : [...bend(a, add(a, out, d), add(add(a, out, d), dir, d)), ...bend(add(add(m, out, d), dir, -d), add(m, out, d), add(m, out, 2 * d)), ...bend(add(m, out, 2 * d), add(m, out, d), add(add(m, out, d), dir, d)), ...bend(add(add(b, out, d), dir, -d), add(b, out, d), b)];
        return { ...base, runs: [way], way, middle: add(m, out, s.draw === "brace" ? 2 * d : d), sides: allOut(add(m, out, s.draw === "brace" ? 2 * d : d), out) };
      }
      case "hatch": {
        if (!s.of) throw new Broken('hatching needs "of": the closed stroke it fills, or the curve it fills the area under');
        const o = this.shape(s.of, s.id);
        const { runs, ring } = this.hatched(s, o);
        if (!runs.length) throw new Broken(`there is nothing to hatch in ${s.of}`);
        return { ...base, runs, way: runs[0], ring, middle: ring ? centre(ring) : along(o.way, 0.5).at, sides: ring ? sidesOf(boxOf(ring)) : null };
      }
      case "axes":
        return this.axes(s, points(2, "the two opposite corners of the plot").map((p) => this.spot(p, s, false).at) as [Pt, Pt], base);
    }
  }

  /** The way through the points of a line: one that names a whole closed stroke ends on its outline, on the side it comes from. */
  private joined(spots: Spot[], s: Stroke): Pt[] {
    const pts = spots.map((p) => p.at);
    const last = spots.length - 1;
    const end = (i: number, toward: Pt) => {
      const w = spots[i].whole;
      const gap = s.draw === "arrow" ? 6 : 0;
      if (w?.ring) { const c = inside(toward, w.ring) ? null : crossing(toward, w.middle, w.ring); if (c) pts[i] = add(c, one(sub(toward, c)), Math.min(gap, far(toward, c) / 3)); }
      else if (w) pts[i] = nearest(toward, w.way).at;
    };
    const [first, final] = [pts[0], pts[last]];
    // Two arrows there and back between the same two run beside each other, each a little bent.
    const pair = (o: Shape) => o.stroke.draw === "arrow" && o.stroke.points?.length === 2 && o.stroke.points[0] === s.points?.[last] && o.stroke.points[1] === s.points?.[0];
    if (last === 1 && s.draw === "arrow" && spots.every((p) => p.whole)) {
      const n = left(one(sub(final, first))), back = [...this.shapes.values()].some(pair) || this.sketch.strokes.some((o) => o.draw === "arrow" && o.id !== s.id && o.points?.length === 2 && o.points[0] === s.points?.[1] && o.points[1] === s.points?.[0]);
      if (back) {
        const mid = add(half(first, final), n, Math.min(34, far(first, final) * 0.16));
        end(0, mid);
        end(1, mid);
        return [pts[0], add(half(pts[0], pts[1]), n, Math.min(26, far(pts[0], pts[1]) * 0.16)), pts[1]];
      }
    }
    end(0, last > 1 ? pts[1] : final);
    end(last, last > 1 ? pts[last - 1] : pts[0]);
    return pts;
  }

  private head(way: readonly Pt[]): Pt[] {
    const tip = way.at(-1)!, size = Math.min(16, lengthOf(way) * 0.45), back = along(way, 1 - Math.min(0.9, (size * 1.1) / lengthOf(way))).at, d = one(sub(back, tip));
    const barb = (a: number): Pt => add(tip, [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)], size);
    return [barb(0.48), tip, barb(-0.48)];
  }

  private closed(s: Stroke, corners: Pt[], base: Omit<Shape, "runs" | "way" | "middle">): Shape {
    const b = boxOf(corners);
    if (b.w < 4 && b.h < 4) throw new Broken("it has no size");
    // A side is the middle of the corners that lie furthest that way: the tip of a triangle, the middle of a flat top.
    const side = (k: 0 | 1, most: number, out: Pt) => {
      const end = most < 0 ? (k ? b.y : b.x) : k ? b.y + b.h : b.x + b.w, on = corners.filter((c) => Math.abs(c[k] - end) < 3);
      return { at: [on.reduce((n, c) => n + c[0], 0) / on.length, on.reduce((n, c) => n + c[1], 0) / on.length] as Pt, out };
    };
    const sides = s.draw === "box" ? sidesOf(b) : { top: side(1, -1, [0, -1]), bottom: side(1, 1, [0, 1]), left: side(0, -1, [-1, 0]), right: side(0, 1, [1, 0]) };
    return { ...base, runs: [[...corners, corners[0]]], way: [...corners, corners[0]], ring: corners, corners, middle: centre(corners), sides };
  }
  private round(s: Stroke, c: Pt, rx: number, ry: number, base: Omit<Shape, "runs" | "way" | "middle">): Shape {
    const ring = circle(c, rx, ry, 48).slice(0, -1);
    // A hand goes a little past where it began.
    return { ...base, runs: [s.dash ? circle(c, rx, ry, 64) : circle(c, rx, ry, 64, 1.03, 0.012)], way: [...ring, ring[0]], ring, middle: c, sides: sidesOf({ x: c[0] - rx, y: c[1] - ry, w: 2 * rx, h: 2 * ry }) };
  }

  /** A box or circle that stands on a line or a side ("rests"), touching it and turned with it. */
  private resting(s: Stroke): Shape | null {
    if (!s.rests) return null;
    const base = { stroke: s, ring: null, corners: [], sides: null, frame: null, f: null, labels: [], words: false } satisfies Partial<Shape>;
    const named = this.named(s.rests, s);
    // With `at` too: where on that line or side it stands, about.
    const about = s.at ? this.spot(s.at, s, false).at : null, whole = named.whole;
    const spot: Spot = about && (named.dir || (whole && !whole.ring)) ? onLine(about, whole ? whole.way : [add(named.at, named.dir!, -4000), add(named.at, named.dir!, 4000)], named.out) : named;
    const foot = spot.whole ? (spot.whole.sides ? spot.whole.sides.top : { ...along(spot.whole.way, 0.5) }) : spot;
    let dir: Pt = "dir" in foot && foot.dir ? foot.dir : foot.out ? left(foot.out) : [1, 0];
    if (dir[0] < 0 || (Math.abs(dir[0]) < 1e-6 && dir[1] < 0)) dir = [-dir[0], -dir[1]];
    const out = foot.out ?? upward(left(dir));
    if (s.draw === "circle") {
      if (!s.r) throw new Broken('a circle needs "r", its radius');
      const r = s.r * this.unit;
      const shape = this.round(s, add(foot.at, out, r), r, r, base);
      return { ...shape, sides: turned(shape.middle, dir, out, r, r) };
    }
    if (!s.w || !s.h) throw new Broken('a box that rests on something needs "w" and "h"');
    const w = (s.w * this.unit) / 2, h = s.h * this.unit, b = foot.at;
    const corners: Pt[] = [add(add(b, dir, -w), out, h), add(add(b, dir, w), out, h), add(b, dir, w), add(b, dir, -w)];
    return { ...this.closed(s, corners, base), sides: turned(centre(corners), dir, out, w, h / 2) };
  }

  private graph(s: Stroke, base: Omit<Shape, "runs" | "way" | "middle">): Shape {
    const frame = this.frameOf(s);
    if (!frame) throw new Broken('a curve with "fn" needs "on": the axes it is drawn on');
    const f = readFormula(s.fn!);
    if (typeof f === "string") throw new Broken(`its fn "${s.fn}" ${f}`);
    const { across, up } = frame, a = Math.max(across.from, s.between?.[0] ?? across.from), b = Math.min(across.to, s.between?.[1] ?? across.to), high = (up.to - up.from) * 0.02;
    const runs: Pt[][] = [];
    let run: Pt[] = [], out = 0;
    const N = 160;
    for (let i = 0; i <= N; i++) {
      const x = a + ((b - a) * i) / N, y = f(x);
      if (Number.isFinite(y) && y <= up.to + high && y >= up.from - high) run.push(this.value(frame, x, y));
      else { if (run.length > 1) runs.push(run); run = []; out++; }
    }
    if (run.length > 1) runs.push(run);
    if (!runs.length) throw new Broken(`its fn "${s.fn}" stays outside ${s.on}, which shows y from ${up.from} to ${up.to}`);
    if (out > N * 0.45) this.notes.push(`${s.id}: most of "${s.fn}" lies outside ${s.on}, which shows y from ${up.from} to ${up.to}, so only the rest was drawn`);
    const way = runs.reduce((x, y) => (lengthOf(y) > lengthOf(x) ? y : x));
    return { ...base, runs, way, middle: along(way, 0.5).at, f };
  }

  /** How much wider a box must be for its words, at the smallest size they may have in it. 0: they fit, or it isn't made for them. */
  private wider(text: string, w: number, h: number): number {
    const font = LABEL * this.type * INSIDE.at(-1)!;
    if (wordsSize(text, font, w - ROOM.x).h > h - ROOM.y && wordsSize(text, font, w * MOST_WIDER - ROOM.x).h > h - ROOM.y) return 0;
    for (let more = 0; more <= w * (MOST_WIDER - 1); more += 4) {
      const size = wordsSize(text, font, w + more - ROOM.x);
      if (size.w <= w + more - ROOM.x && size.h <= h - ROOM.y) return more;
    }
    return 0;
  }

  private axes(s: Stroke, [a, b]: [Pt, Pt], base: Omit<Shape, "runs" | "way" | "middle">): Shape {
    const { across, up } = s;
    if (!across || !up) throw new Broken('axes need "across" and "up", each with a label, from and to');
    if (!(across.to > across.from) || !(up.to > up.from)) throw new Broken('on each axis "to" must be more than "from"');
    const frame: Frame = { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]), across, up };
    if (frame.x1 - frame.x0 < 40 || frame.y1 - frame.y0 < 40) throw new Broken("they are too small to read");
    const [ox, oy] = this.value(frame, clampTo(across, 0), clampTo(up, 0));
    // The arrows go a little past the last value.
    const x: Pt[] = [[frame.x0, oy], [frame.x1 + 16, oy]], y: Pt[] = [[ox, frame.y1], [ox, frame.y0 - 16]];
    const small = SMALL * this.type, labels: SketchLabel[] = [], runs = [x, this.head(x), y, this.head(y)];
    const put = (text: string, at: Pt, align: SketchLabel["align"], font: number, maxWidth: number) => labels.push(labelAt(text, at, align, font, maxWidth));
    const number = (n: number) => String(Math.round(n * 1000) / 1000).replace("-", "−");
    for (const n of across.marks ?? []) {
      if (n < across.from || n > across.to) continue;
      const px = this.value(frame, n, 0)[0];
      if (Math.abs(px - ox) > 3) runs.push([[px, oy - 5], [px, oy + 5]]);
      if (Math.abs(px - ox) > 3 || oy >= frame.y1 - 1) put(number(n), [px, oy + 8 + small * 0.65], "center", small, 80);
    }
    for (const n of up.marks ?? []) {
      if (n < up.from || n > up.to) continue;
      const py = this.value(frame, 0, n)[1];
      if (Math.abs(py - oy) < 3) continue;
      runs.push([[ox - 5, py], [ox + 5, py]]);
      put(number(n), [ox - 11, py], "right", small, 80);
    }
    const rows = [labels.filter((l) => l.align === "center"), labels.filter((l) => l.align === "right")].flatMap((row) => (row.length ? [row.map((l) => l.box).reduce(join)] : []));
    const name = LABEL * 0.9 * this.type, ticks = (across.marks?.length ?? 0) > 0;
    if (across.label) {
      // At the end of its axis, in the row of the numbers if they leave it room there, else below them.
      const long = (frame.x1 - frame.x0) * 0.95, row = labelAt(across.label, [frame.x1 + 16, oy + 8 + small * 0.65], "right", name, long);
      const free = !ticks || (row.box.h < name * 1.6 && labels.every((l) => l.box.x + l.box.w < row.box.x - 12 || l.box.y > row.box.y + row.box.h || l.box.y + l.box.h < row.box.y));
      if (free && ticks) labels.push(row);
      else put(across.label, [frame.x1 + 16, oy + (ticks ? small * 1.35 : 0) + 10 + name * 0.65], "right", name, long);
    }
    if (up.label) put(up.label, [ox - 6, frame.y0 - 24 - name * 0.65], "left", name, frame.x1 - ox + 16);
    return { ...base, runs, way: x, middle: [(frame.x0 + frame.x1) / 2, (frame.y0 + frame.y1) / 2], frame, labels, rows };
  }

  private hatched(s: Stroke, o: Shape): { runs: Pt[][]; ring: Pt[] | null } {
    let ring = o.ring;
    if (!ring && LINES.has(o.stroke.draw) && o.stroke.on) {
      const frame = this.shape(o.stroke.on, s.id).frame!;
      const from = Math.max(frame.across.from, s.between?.[0] ?? -Infinity), to = Math.min(frame.across.to, s.between?.[1] ?? Infinity);
      const [x0, x1] = [this.value(frame, from, 0)[0], this.value(frame, to, 0)[0]], floor = this.value(frame, 0, clampTo(frame.up, 0))[1];
      const cut = (px: number): Pt[] => { for (let i = 1; i < o.way.length; i++) { const p = o.way[i - 1], q = o.way[i]; if ((p[0] - px) * (q[0] - px) <= 0 && p[0] !== q[0]) return [half(p, q, (px - p[0]) / (q[0] - p[0]))]; } return []; };
      const top = [...cut(x0), ...o.way.filter((p) => p[0] > x0 && p[0] < x1), ...cut(x1)].sort((p, q) => p[0] - q[0]);
      if (top.length < 2) throw new Broken(`${s.of} has nothing between ${from} and ${to}`);
      ring = [[top[0][0], floor], ...top, [top.at(-1)![0], floor]];
      // Its two edges are part of what is marked off.
      return { runs: [[[top[0][0], floor], top[0]], [top.at(-1)!, [top.at(-1)![0], floor]], ...strikes(ring, 14)], ring };
    }
    if (ring) return { runs: strikes(ring, 14), ring };
    // An open line, such as the ground or a wall: short strokes along one side of it.
    const runs: Pt[][] = [], total = lengthOf(o.way), side = s.side ? OUT[s.side] : null;
    for (let d = 10; d < total - 2; d += 16) {
      const { at, dir } = along(o.way, d / total);
      let n = upward(left(dir));
      n = [-n[0], -n[1]];
      if (side && n[0] * side[0] + n[1] * side[1] < 0) n = [-n[0], -n[1]];
      runs.push([at, add(add(at, n, 12), dir, -10)]);
    }
    return { runs, ring: null };
  }

  /** How much there is already on one side of a line. */
  private crowd(p: Pt, q: Pt, out: Pt): number {
    let n = 0;
    const m = half(p, q), l = far(p, q) / 2, dir = one(sub(q, p));
    for (const s of this.shapes.values()) for (const run of s.runs) for (const pt of run) {
      const d = sub(pt, m), up = d[0] * out[0] + d[1] * out[1];
      if (up > 9 && up < 70 && Math.abs(d[0] * dir[0] + d[1] * dir[1]) < l) n++;
    }
    return n;
  }
}

/** The place on a line nearest to a point. */
function onLine(p: Pt, way: readonly Pt[], out?: Pt): Spot {
  const { at, dir } = nearest(p, way);
  return { at, dir, ...(out && { out }) };
}
const OUT: Record<Side, Pt> = { above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0] };
const clampTo = (a: { from: number; to: number }, n: number) => Math.min(a.to, Math.max(a.from, n));
const centre = (ring: readonly Pt[]): Pt => {
  let area = 0, x = 0, y = 0;
  for (let i = 0; i < ring.length; i++) { const [a, b] = ring[i], [c, d] = ring[(i + 1) % ring.length], k = a * d - c * b; area += k; x += (a + c) * k; y += (b + d) * k; }
  if (Math.abs(area) < 1) { const b = boxOf(ring); return [b.x + b.w / 2, b.y + b.h / 2]; }
  return [x / (3 * area), y / (3 * area)];
};
const sidesOf = (b: Box): NonNullable<Shape["sides"]> => ({
  top: { at: [b.x + b.w / 2, b.y], out: [0, -1] }, bottom: { at: [b.x + b.w / 2, b.y + b.h], out: [0, 1] },
  left: { at: [b.x, b.y + b.h / 2], out: [-1, 0] }, right: { at: [b.x + b.w, b.y + b.h / 2], out: [1, 0] },
});
/** The sides of something turned: `dir` along what it rests on, `out` away from it. */
const turned = (c: Pt, dir: Pt, out: Pt, w: number, h: number): NonNullable<Shape["sides"]> => ({
  top: { at: add(c, out, h), out }, bottom: { at: add(c, out, -h), out: [-out[0], -out[1]] },
  right: { at: add(c, dir, w), out: dir }, left: { at: add(c, dir, -w), out: [-dir[0], -dir[1]] },
});
const allOut = (at: Pt, out: Pt): NonNullable<Shape["sides"]> => ({ top: { at, out }, bottom: { at, out }, left: { at, out }, right: { at, out } });
function circle(c: Pt, rx: number, ry: number, steps: number, turns = 1, drift = 0): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = -2 + (2 * Math.PI * turns * i) / steps, k = 1 + drift * (i / steps - 0.5);
    return [c[0] + Math.cos(a) * rx * k, c[1] + Math.sin(a) * ry * k] as Pt;
  });
}
/** Slanted lines across a closed outline, `gap` apart. */
function strikes(ring: readonly Pt[], gap: number): Pt[][] {
  const u = Math.SQRT1_2, runs: Pt[][] = [], across = ring.map(([x, y]) => (x + y) * u);
  const from = Math.min(...across), to = Math.max(...across);
  for (let d = from + gap * 0.7; d < to; d += gap) {
    const hits: Pt[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = across[i], b = across[(i + 1) % ring.length];
      if (a <= d !== b <= d) hits.push(half(ring[i], ring[(i + 1) % ring.length], (d - a) / (b - a)));
    }
    hits.sort((p, q) => p[0] - q[0]);
    for (let i = 1; i < hits.length; i += 2) if (far(hits[i - 1], hits[i]) > 7) runs.push([half(hits[i - 1], hits[i], 0.03), half(hits[i - 1], hits[i], 0.97)]);
  }
  return runs;
}

/* ---------- room for the labels ---------- */

function labelAt(text: string, [x, y]: Pt, align: SketchLabel["align"], font: number, maxWidth: number): SketchLabel {
  const { w, h } = wordsSize(text, font, maxWidth);
  return { text, x, y, align, font, maxWidth: Math.max(maxWidth, w), box: { x: align === "left" ? x : align === "right" ? x - w : x - w / 2, y: y - h / 2, w, h } };
}

/** What is in the way so far: points along the lines, and the labels that have their place. */
interface Taken { lines: { id: string; points: Pt[]; ends: Pt[] }[]; labels: Box[]; rings: { id: string; ring: Pt[] }[]; /** The numbers along each axis. */ rows: Box[] }

/** Finds the place for a stroke's label where it covers least, the likeliest place first. */
function place(s: Shape, w: Working, taken: Taken): { label: SketchLabel; bad: number } | null {
  const { stroke, middle, ring, way } = s;
  const text = stroke.label;
  if (!text || s.frame) return null;
  const font = LABEL * w.type, maxOut = 250 * w.type;
  if (s.words) return { label: labelAt(text, middle, "center", font, 300 * w.type), bad: 0 };

  // Inside a closed stroke, if it fits there.
  if (ring && !stroke.side && stroke.draw !== "dot") {
    const b = boxOf(ring), own = stroke.draw === "hatch" ? [stroke.id, stroke.of] : [stroke.id];
    const room = stroke.draw === "box" && !stroke.rests ? { w: b.w - ROOM.x, h: b.h - ROOM.y } : stroke.draw === "circle" ? { w: b.w * 0.76, h: b.h * 0.7 } : { w: b.w * 0.6, h: b.h * 0.6 };
    // A shape's name stands at its middle. A shaded area's may stand anywhere in it, as near its middle as other lines let it.
    const spots: Pt[] = stroke.draw !== "hatch" ? [middle] : [middle, ...Array.from({ length: 77 }, (_, i): Pt => [b.x + (b.w * ((i % 11) + 1)) / 12, b.y + (b.h * (Math.floor(i / 11) + 1)) / 8]).sort((p, q) => far(p, middle) - far(q, middle))];
    for (const f of INSIDE.map((k) => font * k)) for (const spot of spots) {
      const l = labelAt(text, spot, "center", f, Math.max(20, room.w));
      const longest = Math.max(...text.replace(/\$[^$]*\$/g, "x").split(/\s+/).map((word) => (WIDE.test(word) ? 1 : wordWidth(word)) * f));
      const { x, y, w: lw, h: lh } = l.box;
      const fits = lh <= room.h && longest <= room.w && ([[x, y], [x + lw / 2, y], [x + lw, y], [x, y + lh], [x + lw / 2, y + lh], [x + lw, y + lh]] as Pt[]).every((c) => inside(c, ring));
      // An arrow that starts or ends at its middle is no hindrance: it gives way to the words (see `clear`).
      const box = l.box;
      if (fits && cover(box, taken, (line) => own.includes(line.id) || line.ends.some((p) => within(p, box))) < 3) return { label: l, bad: 0 };
    }
  }

  // Its words in as few lines as they need, all about as long, and where that finds no room in one or two lines more: a long
  // name then stands over a short arrow, and not over what lies left and right of it.
  const all = wordsSize(text, font, Infinity).w, fewest = Math.max(1, Math.ceil(all / maxOut));
  const wraps = [0, 1, 2].flatMap((more) => {
    const width = fewest + more === 1 ? maxOut : Math.min(maxOut, all / (fewest + more) + font * 0.7);
    return more && all < 110 ? [] : [{ size: wordsSize(text, font, width), width, prefer: more * 2.5 }];
  }).filter((x, i, list) => !i || x.size.w < list[i - 1].size.w * 0.9);
  const out: { label: SketchLabel; prefer: number; at: Pt }[] = [];
  /** Beside a point, on the side `n` points to, clear of it by `gap`. `end`: there is nothing further that way, as at a line's end. */
  const beside = (at: Pt, n: Pt, gap: number, prefer: number, end = false) => wraps.forEach(({ size, width, prefer: less }) => {
    // The nearest corner of its box is `gap` away from the line, whichever way the line runs; from an end, the nearest edge.
    const away = end ? Math.min((size.w / 2 + gap) / Math.max(0.01, Math.abs(n[0])), (size.h / 2 + gap) / Math.max(0.01, Math.abs(n[1]))) : gap + (Math.abs(n[0]) * size.w + Math.abs(n[1]) * size.h) / 2;
    const c = add(at, n, away);
    const align = n[0] > 0.45 ? "left" as const : n[0] < -0.45 ? "right" as const : "center" as const;
    out.push({ label: labelAt(text, [c[0] + (align === "left" ? -size.w / 2 : align === "right" ? size.w / 2 : 0), c[1]], align, font, width), prefer: prefer + less, at });
  });
  const wants = stroke.side && OUT[stroke.side];
  const agrees = (n: Pt) => !wants || n[0] * wants[0] + n[1] * wants[1] > 0.3;
  if (stroke.draw === "angle") {
    const n = one(sub(middle, s.corners[0]));
    for (const [i, gap] of [8, 16, 26].entries()) beside(middle, n, gap, i);
  } else if (ring || s.sides) {
    const gap = stroke.draw === "dot" ? 9 : 11, sides = s.sides!;
    const order = stroke.draw === "dot" ? (["top", "right", "left", "bottom"] as const) : stroke.draw === "brace" || stroke.draw === "bracket" ? (["top"] as const) : (["bottom", "top", "right", "left"] as const);
    order.forEach((name, i) => { if (agrees(sides[name].out)) for (const [j, more] of [0, 12, 26, 44].entries()) beside(sides[name].at, sides[name].out, gap + more, i + j * 2.5); });
    if (stroke.draw === "dot") ([[0.75, -0.7], [-0.75, -0.7], [0.75, 0.7], [-0.75, 0.7]] as Pt[]).forEach((n, i) => { if (agrees(n)) beside(middle, n, 9, 0.5 + i); });
    // Off its corners too, for something small that a line runs through or that has neighbours on every side.
    if (ring && stroke.draw !== "dot") {
      const b = boxOf(ring), k = stroke.draw === "circle" ? Math.SQRT1_2 : 1;
      ([[1, -1], [-1, -1], [1, 1], [-1, 1]] as Pt[]).forEach(([x, y], i) => { const n: Pt = [x * Math.SQRT1_2, y * Math.SQRT1_2]; if (agrees(n)) beside([b.x + (b.w * (1 + x * k)) / 2, b.y + (b.h * (1 + y * k)) / 2], n, 7, 4 + i * 0.4); });
    }
    if (!out.length) beside(middle, wants ? wants : [0, 1], gap, 0);
  } else {
    // Along an open line: near its middle, or near its end for one that runs across the axes, where a graph's name stands.
    const axes = stroke.on ? w.shapes.get(stroke.on)?.frame : null, span = boxOf(way);
    const spots = axes && span.w > (axes.x1 - axes.x0) * 0.45 ? [0.92, 0.8, 0.98, 0.65, 0.5, 0.3] : stroke.draw === "arrow" ? [0.5, 0.6, 0.4, 0.75, 0.25] : [0.5, 0.35, 0.65, 0.2, 0.8];
    spots.forEach((t, i) => {
      const { at, dir } = along(way, t), up = upward(left(dir));
      for (const [j, n] of ([up, [-up[0], -up[1]]] as Pt[]).entries()) if (agrees(n)) for (const [k, gap] of [9, 20, 34, 50, 68].entries()) beside(at, n, gap, i * 1.2 + j * 0.6 + k * 2);
    });
    const tip = along(way, 1), start = along(way, 0);
    if (agrees(tip.dir)) beside(tip.at, tip.dir, 10, stroke.draw === "arrow" ? 1.5 : 4, true);
    if (agrees([-start.dir[0], -start.dir[1]])) beside(start.at, [-start.dir[0], -start.dir[1]], 10, 6, true);
    if (!out.length) beside(middle, wants ? wants : [0, -1], 10, 0);
  }

  let best: { label: SketchLabel; bad: number; cost: number } | null = null;
  for (const { label, prefer, at } of out) {
    const b = label.box, bad = cover(b, taken);
    const off = Math.max(0, -b.x) + Math.max(0, b.x + b.w - w.W) + Math.max(0, -b.y) + Math.max(0, b.y + b.h - w.H);
    const c: Pt = [b.x + b.w / 2, b.y + b.h / 2],
      // Inside another shape it would be that shape's name, unless its own stroke is in there too.
      within = taken.rings.some((r) => r.id !== stroke.id && inside(c, r.ring) && !inside(middle, r.ring)) ? 9 : 0;
    // Close under or over another's words it reads as one text with them, and behind another line it seems to be that line's.
    const crowded = taken.labels.some((o) => Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x) > 0 && Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y) > -9) ? 2 : 0;
    const edge: Pt = [Math.min(b.x + b.w, Math.max(b.x, at[0])), Math.min(b.y + b.h, Math.max(b.y, at[1]))], way = dots([at, edge]).slice(1);
    const behind = taken.lines.some((l) => l.id !== stroke.id && l.points.some((p) => far(p, at) > 7 && way.some((q) => far(p, q) < 6))) ? 5 : 0;
    // Among the numbers of an axis it would be read as one of them.
    const among = taken.rows.some((o) => Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x) > 0 && Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y) > 0) ? 14 : 0;
    const cost = bad * 6 + off * 0.12 + prefer + crowded + behind + among + (stroke.draw === "angle" ? 0 : within);
    if (!best || cost < best.cost) best = { label, bad, cost };
  }
  return best;
}
/** How much of what is there a label would cover. */
function cover(b: Box, taken: Taken, except?: (line: Taken["lines"][number]) => boolean): number {
  let n = 0;
  for (const line of taken.lines) {
    if (except?.(line)) continue;
    for (const [x, y] of line.points) if (x > b.x - 5 && x < b.x + b.w + 5 && y > b.y - 1 && y < b.y + b.h + 1) n++;
  }
  for (const o of taken.labels) {
    const w = Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x), h = Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y);
    if (w > -4 && h > -2) n += 3 + (Math.max(0, w) * Math.max(0, h)) / 120;
  }
  return n;
}
const within = ([x, y]: Pt, b: Box, by = 0) => x > b.x - by && x < b.x + b.w + by && y > b.y - by && y < b.y + b.h + by;
/** A run cut where it goes through a box: a line that starts on a word starts beside it, and hatching leaves its words free. */
function clear(run: Pt[], b: Box, by: number): Pt[][] {
  const out: Pt[][] = [];
  let piece: Pt[] = [];
  const l = lengthOf(run), n = Math.max(1, Math.ceil(l / 4)), pts = run.some((p) => within(p, b, by)) || run.length === 2 ? Array.from({ length: n + 1 }, (_, i) => along(run, i / n).at) : run;
  if (!pts.some((p) => within(p, b, by))) return [run];
  for (const p of pts) {
    if (!within(p, b, by)) piece.push(p);
    else { if (piece.length > 1) out.push(piece); piece = []; }
  }
  if (piece.length > 1) out.push(piece);
  return out.filter((r) => lengthOf(r) > 6);
}
const dots = (run: readonly Pt[]) => { const l = lengthOf(run), n = Math.max(1, Math.round(l / 9)); return Array.from({ length: n + 1 }, (_, i) => along(run, i / n).at); };

/* ---------- the whole sketch ---------- */

const KIND_WORDS: Partial<Record<Stroke["draw"], string>> = { dot: "point", angle: "angle", hatch: "hatched area", axes: "axes" };

/** A sketch is never changed in place, and it is laid out many times: for its height, its marks, its pace, every drawing. */
const layouts = new WeakMap<Sketch, SketchLayout>();

/** A sketch as lines to draw, with what couldn't be drawn as written. */
export function layoutSketch(sketch: Sketch): SketchLayout {
  const known = layouts.get(sketch);
  if (known) return known;
  const layout = layOut(sketch);
  layouts.set(sketch, layout);
  return layout;
}
function layOut(sketch: Sketch): SketchLayout {
  const w = new Working(sketch);
  const taken: Taken = { lines: [], labels: [], rings: [], rows: [] };
  const lines: SketchLine[] = [];
  let box: Box = { x: 0, y: 0, w: w.W, h: w.H };
  const strokes = sketch.strokes;
  // Everything is worked out first, so a stroke may start from one further down; then the labels, one addition at a time, so
  // what is added later leaves the labels that are there alone.
  const shapes = strokes.map((s) => (s.draw === "pen" ? null : w.try(s.id)));
  const batches = [...new Set(strokes.map((s) => s.n ?? 0))].sort((a, b) => a - b);
  const labels = new Map<string, SketchLabel[]>();
  /** What was rubbed out before this addition came leaves its room to it. */
  const gone = (n: number) => new Set(strokes.flatMap((s) => (s.rubbed && s.rubbed <= n ? [s.id] : [])));
  for (const n of batches) {
    const off = gone(n);
    if (off.size) {
      taken.lines = taken.lines.filter((l) => !off.has(l.id));
      taken.rings = taken.rings.filter((r) => !off.has(r.id));
      taken.labels = [...labels].flatMap(([id, ls]) => (off.has(id) ? [] : ls.map((l) => l.box)));
    }
    const mine = strokes.flatMap((s, i) => ((s.n ?? 0) === n ? [{ s, shape: shapes[i] }] : []));
    for (const { s, shape } of mine) {
      const runs = s.draw === "pen" ? [penRun(s, w.unit)] : shape?.runs ?? [];
      // Hatching inside something makes room for any word (see `clear`), so only its edges are in the way.
      const solid = s.draw === "hatch" && shape?.ring ? (shapes[strokes.findIndex((x) => x.id === s.of)]?.ring ? [] : runs.slice(0, 2)) : runs;
      taken.lines.push({ id: s.id, points: solid.flatMap(dots), ends: LINES.has(s.draw) && shape ? [shape.way[0], shape.way.at(-1)!] : [] });
      if (shape?.ring && !shape.words && s.draw !== "dot") taken.rings.push({ id: s.id, ring: shape.ring });
      if (shape?.frame) { labels.set(s.id, shape.labels); taken.labels.push(...shape.labels.map((l) => l.box)); taken.rows.push(...(shape.rows ?? [])); }
      // Words standing alone are where he put them, so the others keep clear of them.
      if (shape?.words) { const l = place(shape, w, taken)!.label; labels.set(s.id, [l]); taken.labels.push(l.box); }
    }
    // A word from before that a new line runs through makes room, if there is a better place for it.
    const fresh = new Set(mine.map(({ s }) => s.id));
    strokes.forEach((s, i) => {
      const old = labels.get(s.id)?.[0], shape = shapes[i];
      if (!old || !shape || shape.words || shape.frame || fresh.has(s.id) || off.has(s.id)) return;
      const hit = cover(old.box, { ...taken, labels: [], lines: taken.lines.filter((l) => fresh.has(l.id) && !l.ends.some((p) => within(p, old.box))) });
      if (hit < 2) return;
      const others = { ...taken, labels: taken.labels.filter((b) => b !== old.box) }, put = place(shape, w, others);
      if (!put || put.bad >= cover(old.box, others)) return;
      labels.set(s.id, [put.label]);
      taken.labels = [...others.labels, put.label.box];
    });
    for (const { s, shape } of mine) {
      if (!shape || shape.words || shape.frame) continue;
      const put = place(shape, w, taken);
      if (!put) continue;
      labels.set(s.id, [put.label]);
      taken.labels.push(put.label.box);
      if (put.bad > 4) w.notes.push(`${s.id}: there is no free room beside it for its label, so the label covers other strokes`);
    }
  }
  const words = strokes.flatMap((s) => (s.rubbed ? [] : labels.get(s.id) ?? []));
  const there = new Map([...labels].filter(([id]) => !strokes.find((s) => s.id === id)?.rubbed));
  strokes.forEach((s, i) => {
    const shape = shapes[i];
    if (s.draw !== "pen" && !shape) return;
    // Rubbing something out never moves the rest: the sketch keeps the size it had with it.
    if (s.rubbed) {
      if (shape?.runs.length) box = join(box, grown(boxOf(shape.runs.flat())));
      if (shape) for (const l of labels.get(s.id) ?? []) box = join(box, grown(l.box));
      return;
    }
    const mine = labels.get(s.id) ?? [];
    const runs = s.draw === "pen" ? [penRun(s, w.unit)] : s.draw === "hatch" ? shape!.runs.flatMap((r) => (shape!.ring ? words : mine).reduce((rs, l) => rs.flatMap((x) => clear(x, l.box, 5)), [r])) : LINES.has(s.draw) ? besideWords(shape!, there) : shape!.runs;
    const lineBox = runs.length ? boxOf(runs.flat()) : mine[0].box;
    const over = { left: -lineBox.x, right: lineBox.x + lineBox.w - w.W, top: -lineBox.y, bottom: lineBox.y + lineBox.h - w.H }, most = Math.max(...Object.values(over));
    if (s.draw !== "pen" && sketch.kind === "sketch" && most > Math.max(w.W, w.H) * 0.03 + (s.draw === "axes" ? 40 : 0)) {
      const [ux, uy] = sketch.units, u = (n: number) => Math.round((n / w.unit) * 10) / 10;
      const where = most === over.left ? `at the left, to x = ${u(lineBox.x)}` : most === over.right ? `at the right, to x = ${u(lineBox.x + lineBox.w)}` : most === over.top ? `at the top, to y = ${u(lineBox.y)}` : `at the bottom, to y = ${u(lineBox.y + lineBox.h)}`;
      w.notes.push(`${s.id} leaves ${sketch.id} ${where}, so ${sketch.id} was made bigger there; its units are ${ux} by ${uy}`);
    }
    const thin = s.draw === "hatch" || s.draw === "angle";
    // The student's own line never changes the size of what it's drawn on: it may go over the edge.
    if (s.draw !== "pen") for (const b of [lineBox, ...mine.map((l) => l.box)]) box = join(box, grown(b));
    const drawn = s.draw === "pen" || s.draw === "dot" ? runs : runs.map((r, k) => byHand(r, `${s.id} ${k}`));
    const line = {
      id: s.id, kind: s.draw, runs: drawn, length: drawn.reduce((n, r) => n + lengthOf(r), 0),
      width: s.draw === "pen" ? 4 : s.draw === "dot" ? 5.4 : thin ? THIN : WIDTH, dash: s.draw !== "pen" && !!s.dash, color: s.draw === "pen" ? "you" as const : s.color ?? "ink",
      labels: mine, box: lineBox,
      says: s.draw === "pen" ? s.seen : [s.label, s.draw === "axes" ? [s.across?.label, s.up?.label].filter(Boolean).join(", ") : "", s.label ? "" : KIND_WORDS[s.draw] ?? s.draw].filter(Boolean).join(" "),
    };
    lines.push({ ...line, seconds: strokeSeconds(line) });
  });
  return { lines, box, fit: Math.max(w.fit, box.w), unit: w.unit, dropped: w.dropped, notes: w.notes };
}
const grown = (b: Box, by = 4): Box => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by });
/** A line or an arrow that starts or ends on the words inside a stroke starts or ends beside them. */
function besideWords(shape: Shape, labels: Map<string, SketchLabel[]>): Pt[][] {
  const [way, ...rest] = shape.runs;
  let cut = way;
  for (const [id, mine] of labels) for (const l of mine) {
    if (id === shape.stroke.id || !(within(cut[0], l.box) || within(cut.at(-1)!, l.box))) continue;
    const long = clear(cut, l.box, 4).sort((a, b) => lengthOf(b) - lengthOf(a))[0];
    if (long && lengthOf(long) > 20) cut = long;
  }
  return [cut, ...rest];
}
const penRun = (s: PenStroke, unit: number): Pt[] => (s.path.length > 1 ? s.path : [s.path[0], s.path[0]]).map(([x, y]) => [x * unit, y * unit]);

function strokeSeconds({ kind, length, labels }: Pick<SketchLine, "kind" | "length" | "labels">): number {
  if (kind === "pen") return 0;
  const line = length ? Math.min(HAND.most, Math.max(HAND.least, length / HAND.speed)) : 0;
  const words = labels.reduce((n, l) => n + l.text.replace(/\\[a-zA-Z]+|[${}^_\\*]/g, "").length, 0);
  return line + (words ? Math.min(HAND.labelMost, Math.max(HAND.labelLeast, words * HAND.glyph)) : 0) + HAND.lift;
}
/** How long the label of a stroke takes, of its seconds. */
export const labelShare = (line: SketchLine): number => (line.labels.length ? Math.min(0.75, (line.seconds - HAND.lift - (line.length ? Math.min(HAND.most, Math.max(HAND.least, line.length / HAND.speed)) : 0)) / line.seconds) : 0);

/** How long a hand takes to draw a sketch, or only the strokes named. */
export function sketchSeconds(sketch: Sketch, only?: ReadonlySet<string>): number {
  return layoutSketch(sketch).lines.reduce((sum, l) => sum + (!only || only.has(l.id) ? l.seconds : 0), 0);
}

/** The height a sketch takes at a width in board pixels, its own room included. */
export function sketchHeight(sketch: Sketch, width: number, layout = layoutSketch(sketch)): number {
  return (layout.box.h * (width - 2 * SKETCH_PAD.x)) / layout.fit + 2 * SKETCH_PAD.y;
}

/* ---------- changing a sketch: the same on the server and on the page ---------- */

/** A sketch as he wrote it, as it stays on the board. */
export const newSketch = ({ id, place, units, strokes }: { id: string; place: Sketch["place"]; units: number[]; strokes: Stroke[] }): Sketch =>
  ({ type: "sketch", kind: "sketch", id, place: { ...place, h: null }, units, strokes: strokes.map((s) => ({ ...s, n: 0 })) });

/** With more strokes on it. A name that is there already is drawn anew, where it was in the order. */
export function withStrokes(sketch: Sketch, strokes: readonly (Stroke | PenStroke)[]): Sketch {
  const n = Math.max(0, ...sketch.strokes.map((s) => s.n ?? 0)) + 1;
  const fresh = new Map(strokes.map((s) => [s.id, { ...s, n }]));
  const kept = sketch.strokes.map((s): DrawnStroke => { const f = fresh.get(s.id); fresh.delete(s.id); return f ?? s; });
  return { ...sketch, strokes: [...kept, ...fresh.values()] };
}
/** With strokes rubbed out. They stay in the list unseen, so what was drawn around them or from them stays where it is; a line of
 *  the student's that nothing starts from is simply gone. */
export const withoutStrokes = (sketch: Sketch, ids: readonly string[]): Sketch => {
  const rubbed = Math.max(0, ...sketch.strokes.map((s) => s.n ?? 0)) + 1, his = JSON.stringify(sketch.strokes.filter((s) => s.draw !== "pen"));
  return { ...sketch, strokes: sketch.strokes.flatMap((s) => (!ids.includes(s.id) || s.rubbed ? [s] : s.draw === "pen" && !his.includes(s.id) ? [] : [{ ...s, rubbed }])) };
};

/** The strokes to see, by name. */
export const strokesIn = (sketch: Sketch): string[] => sketch.strokes.filter((s) => !s.rubbed).map((s) => s.id);

/** A thing after he drew more on it, rubbed something out of it or marked it. Marks go with the thing they are on. */
export function changedBy(item: AnyThing, by: Extract<WrittenItem, { type: "draw" | "rub" | "mark" }>): AnyThing {
  switch (by.type) {
    case "draw":
      return item.type === "sketch" ? withStrokes(item, by.strokes) : item;
    case "rub": {
      const { strokes } = by;
      if (!strokes) return { ...item, marks: item.marks?.filter((m) => m.by !== "him") };
      const next = { ...item, marks: item.marks?.filter((m) => m.by === "him" || !strokes.includes(m.id)) };
      return next.type === "sketch" ? withoutStrokes(next, strokes) : next;
    }
    case "mark": {
      const { how, words, to, color } = by, { part } = splitPart(by.id);
      const same = (m: NonNullable<AnyThing["marks"]>[number]) => m.by === "him" && m.how === how && m.part === part && m.words === words && m.to === to;
      return { ...item, marks: [...(item.marks ?? []).filter((m) => !same(m)), { by: "him", how, part, words, to, ...(color && { color }) }] };
    }
  }
}

/** "s1.ball" into the thing and the part of it. */
export function splitPart(ref: string): { id: string; part: string | null } {
  const dot = ref.indexOf(".");
  return dot < 0 ? { id: ref, part: null } : { id: ref.slice(0, dot), part: ref.slice(dot + 1) };
}
