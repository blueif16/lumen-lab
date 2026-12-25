// The student's own pen on a board: what a line of theirs looks like and what it is about, in words he can read ("a ring
// around s1.ball"), and how it goes onto the board. Pure and the same on the server and the page.
import { boxOf, comesBack, lengthOf, SKETCH_PAD, withoutStrokes, withStrokes, type Box, type Pt } from "./sketch";
import { rectPx } from "./place";
import { BOARD_COLUMNS, COLUMN_PX, ROW_PX, type AnyThing, type BoardEvent, type BoardThing, type PenStroke, type Rect, type Sketch } from "./types";

/** Something a line can be about: a thing, a stroke of a sketch, or some words, by the name he knows it by. */
export interface Near { name: string; box: Box }

type Look = "dot" | "ring" | "line" | "arrow" | "tick" | "wave" | "curve";
const far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** What a line looks like on its own. */
export function lookOf(path: readonly Pt[]): Look {
  const length = lengthOf(path), start = path[0], end = path.at(-1)!;
  if (length < 14) return "dot";
  if (comesBack(path)) return "ring";
  if (far(start, end) / length > 0.9) return "line";
  // One stroke with its head: out to the furthest point, then short barbs near it.
  const tip = path.reduce((best, p, i) => (far(start, p) > far(start, path[best]) ? i : best), 0);
  const out = path.slice(0, tip + 1), back = lengthOf(path.slice(tip));
  if (tip > 0 && far(start, path[tip]) / lengthOf(out) > 0.86 && back > 8) {
    if (back < length * 0.55 && far(path[tip], end) < far(start, path[tip]) * 0.45) return "arrow";
  }
  // Down a little, then up a lot: a tick.
  const low = path.reduce((best, p, i) => (p[1] > path[best][1] ? i : best), 0);
  if (low > 0 && low < path.length - 1 && far(start, path[low]) / lengthOf(path.slice(0, low + 1)) > 0.85 && far(path[low], end) / lengthOf(path.slice(low)) > 0.85
    && far(path[low], end) > far(start, path[low]) * 1.3 && end[0] > path[low][0]) return "tick";
  let turns = 0, last = 0;
  for (let i = 2; i < path.length; i++) {
    const s = Math.sign((path[i - 1][0] - path[i - 2][0]) * (path[i][1] - path[i - 1][1]) - (path[i - 1][1] - path[i - 2][1]) * (path[i][0] - path[i - 1][0]));
    if (s && last && s !== last) turns++;
    if (s) last = s;
  }
  return turns > 4 ? "wave" : "curve";
}

const touches = (a: Box, b: Box, by = 0) => a.x < b.x + b.w + by && b.x < a.x + a.w + by && a.y < b.y + b.h + by && b.y < a.y + a.h + by;
const mid = (b: Box): Pt => [b.x + b.w / 2, b.y + b.h / 2];
const within = (p: Pt, b: Box, by = 0) => p[0] > b.x - by && p[0] < b.x + b.w + by && p[1] > b.y - by && p[1] < b.y + b.h + by;
/** How far a point is from a box: 0 inside it. */
const offBox = (p: Pt, b: Box) => Math.hypot(Math.max(b.x - p[0], 0, p[0] - b.x - b.w), Math.max(b.y - p[1], 0, p[1] - b.y - b.h));
const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);
const smallest = (near: readonly Near[]) => [...near].sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h);

/**
 * A line of the student's in words. `near` is everything it could be about, the finer things too (strokes, words); all of it
 * in the same pixels as the line.
 */
export function seenAs(path: readonly Pt[], near: readonly Near[]): string {
  const look = lookOf(path), b = boxOf(path), start = path[0], end = path.at(-1)!;
  /** The finest thing at a point, or the nearest one within reach. */
  const at = (p: Pt): string | null => {
    const on = smallest(near.filter((n) => within(p, n.box, 6)));
    if (on.length) return on[0].name;
    const close = [...near].sort((x, y) => offBox(p, x.box) - offBox(p, y.box))[0];
    return close && offBox(p, close.box) < 48 ? close.name : null;
  };
  const by = (p: Pt) => { const name = at(p); return name ? ` at ${name}` : ""; };
  if (look === "ring") {
    const held = near.filter((n) => within(mid(n.box), b) && n.box.w < b.w * 1.25 && n.box.h < b.h * 1.4);
    // What is held whole, without naming both a thing and its parts.
    const outer = held.filter((n) => !held.some((o) => o !== n && (n.name.startsWith(`${o.name}.`) || n.name.endsWith(` in ${o.name}`) || n.name.endsWith(` on ${o.name}`) || n.name.includes(` on ${o.name}.`))));
    if (outer.length) return `a ring around ${listed(outer.slice(0, 4).map((n) => n.name))}`;
    const name = at(mid(b));
    return name ? `a ring on ${name}` : "a ring around an empty part of the board";
  }
  if (look === "arrow" || look === "line" || look === "curve") {
    const tip = look === "arrow" ? path.reduce((best, p) => (far(start, p) > far(start, best) ? p : best), start) : end;
    const from = at(start), to = at(tip), kind = look === "arrow" ? "an arrow" : look === "line" ? "a line" : "a curved line";
    if (from && to && from !== to) return `${kind} from ${from} to ${to}`;
    if (look === "line" && b.w > b.h * 3.5) {
      const above = smallest(near.filter((n) => n.box.x < b.x + b.w && n.box.x + n.box.w > b.x && touches(b, n.box, 14)));
      const words = above.filter((n) => mid(b)[1] > n.box.y + n.box.h * 0.68), through = above.filter((n) => Math.abs(mid(b)[1] - mid(n.box)[1]) < n.box.h * 0.22 && b.w > n.box.w * 0.6);
      if (through.length) return `a line through ${through[0].name}`;
      if (words.length) return `a line under ${words[0].name}`;
    }
    if (look === "arrow") return to ? `an arrow to ${to}` : from ? `an arrow away from ${from}` : "an arrow on an empty part of the board";
    return `${kind}${by(mid(b)) || by(start)}`;
  }
  const name = by(mid(b));
  return look === "dot" ? `a dot${name}` : look === "tick" ? `a tick${name}` : `a scribble, or writing you can't read,${name || " on an empty part of the board"}`;
}

/**
 * People draw an arrow in two goes, the line and then its head. Whether `path` is the head for a line drawn just before it: one
 * or two short strokes at an end of it. Gives what the two are together, from what the line alone was seen as.
 */
export function headFor(path: readonly Pt[], line: { path: readonly Pt[]; seen: string }): string | null {
  const [, kind, rest] = /^a (curved )?line( from .+)$/.exec(line.seen) ?? [], long = lengthOf(line.path), length = lengthOf(path);
  if (!rest || length < 8 || length > Math.max(50, long * 0.6)) return null;
  const at = (end: Pt) => Math.min(...path.map((p) => far(p, end))) < 16;
  // Its corner, or its own end, is at the end of the line, and it doesn't go on from there.
  const [start, end] = [line.path[0], line.path.at(-1)!], back = (from: Pt, to: Pt) => path.every((p) => (p[0] - to[0]) * (to[0] - from[0]) + (p[1] - to[1]) * (to[1] - from[1]) < 14 * far(from, to));
  if (at(end) && back(start, end)) return `${kind ? "a curved" : "an"} arrow${rest}`;
  if (at(start) && back(end, start)) return `an arrow${rest.replace(/^ from (.+) to (.+)$/, " from $2 to $1")}`;
  return null;
}

/** Fewer points where a line is nearly straight, and no more than `most`. */
export function thin(path: readonly Pt[], most = 160): Pt[] {
  let off = 0.7, out: Pt[] = [];
  do {
    const keep = new Set([0, path.length - 1]);
    const split = (a: number, b: number) => {
      let worst = 0, at = -1;
      const d = far(path[a], path[b]) || 1;
      for (let i = a + 1; i < b; i++) {
        const [px, py] = path[i], [ax, ay] = path[a], [bx, by] = path[b];
        const away = d === 1 ? far(path[i], path[a]) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / d;
        if (away > worst) [worst, at] = [away, i];
      }
      if (worst > off && at > 0) { keep.add(at); split(a, at); split(at, b); }
    };
    split(0, path.length - 1);
    out = path.filter((_, i) => keep.has(i)).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
    off *= 1.7;
  } while (out.length > most);
  return out;
}

/** The cells a line covers, with a little room, for a drawing of theirs on an empty part of the board. One in the board's margin, beside its columns or above its rows, has the nearest. */
export function cellsAround(b: Box): Rect {
  const first = (at: number, size: number, most = Infinity) => Math.min(most, Math.max(1, Math.floor((at - 18) / size) + 1));
  const last = (to: number, size: number, from: number, most = Infinity) => Math.min(most, Math.max(from, Math.ceil((to + 18) / size)));
  const col = first(b.x, COLUMN_PX, BOARD_COLUMNS), row = first(b.y, ROW_PX);
  return { col, row, w: last(b.x + b.w, COLUMN_PX, col, BOARD_COLUMNS) - col + 1, h: last(b.y + b.h, ROW_PX, row) - row + 1 };
}
/** A drawing of theirs with all its lines on it. On the board they may reach over its edge, into the margin; on its own nothing is there. */
export function wholeDrawing(s: Sketch): Sketch {
  const lines = s.strokes.flatMap((x) => (x.draw === "pen" && !x.rubbed ? x.path : []));
  if (s.kind !== "pen" || !lines.length) return s;
  const b = boxOf(lines.map(([x, y]): Pt => [x, y])), room = 3; // half a line, with its edge
  const near = (n: number) => Math.round(n * 100) / 100;
  const left = Math.max(0, room - b.x), top = Math.max(0, room - b.y), [w, h] = s.units;
  const units = [Math.max(w, b.x + b.w + room) + left, Math.max(h, b.y + b.h + room) + top];
  if (!left && !top && units[0] === w && units[1] === h) return s;
  return { ...s, units, strokes: s.strokes.map((x) => (x.draw === "pen" ? { ...x, path: x.path.map(([px, py]) => [near(px + left), near(py + top)]) } : x)) };
}
/** Two rects as one. */
export function joinRects(a: Rect, b: Rect): Rect {
  const col = Math.min(a.col, b.col), row = Math.min(a.row, b.row);
  return { col, row, w: Math.max(a.col + a.w, b.col + b.w) - col, h: Math.max(a.row + a.h, b.row + b.h) - row };
}

/** A drawing of the student's own, or theirs made as big as `rect`: its lines stay where they are on the board. */
export function penSketch(id: string, rect: Rect, stroke: PenStroke, old?: { sketch: Sketch; rect: Rect }): Sketch {
  const px = rectPx(rect), was = old && rectPx(old.rect);
  const [dx, dy] = was ? [was.left - px.left, was.top - px.top] : [0, 0];
  const moved = (old?.sketch.strokes ?? []).map((s) => (s.draw === "pen" ? { ...s, path: s.path.map(([x, y]) => [x + dx, y + dy]) } : s));
  return {
    type: "sketch", kind: "pen", id, place: { where: "cell", of: null, col: rect.col, row: rect.row, w: rect.w, h: null },
    units: [px.width - 2 * SKETCH_PAD.x, px.height - 2 * SKETCH_PAD.y], strokes: [...moved, stroke], ...(old?.sketch.size && { size: old.sketch.size }),
  };
}

/** Every line of the student's pen there is, by its thing: MOST_PEN_LINES at most (types.ts). */
export const penLines = (things: readonly BoardThing[]): { thing: string; stroke: string }[] =>
  things.flatMap((t) => [
    ...(t.item.marks ?? []).flatMap((m) => (m.by === "student" ? [{ thing: t.id, stroke: m.id }] : [])),
    ...(t.item.type === "sketch" ? t.item.strokes.flatMap((s) => (s.draw === "pen" && !s.rubbed ? [{ thing: t.id, stroke: s.id }] : [])) : []),
  ]);

/** The thing after a line was drawn on it or rubbed out of it. null: nothing is left of it. */
export function penOn(item: AnyThing, e: Extract<BoardEvent, { type: "drew" | "rubbed" }>, rect: Rect | null): AnyThing | null {
  if (e.type === "drew") {
    const stroke: PenStroke = { ...e.stroke, draw: "pen" };
    if (item.type !== "sketch") return { ...item, marks: [...(item.marks ?? []), { by: "student", ...stroke }] };
    if (e.rect && item.kind === "pen" && rect) return penSketch(item.id, e.rect, stroke, { sketch: item, rect });
    return withStrokes(item, [stroke]);
  }
  if (item.type !== "sketch") return { ...item, marks: item.marks?.filter((m) => m.by !== "student" || m.id !== e.stroke) };
  const mine = item.strokes.some((s) => s.id === e.stroke && s.draw === "pen");
  if (!mine) return item;
  const next = withoutStrokes(item, [e.stroke]);
  return next.kind === "pen" && next.strokes.every((s) => s.rubbed) ? null : next;
}

/** What is on the board after a line of the student's pen: the page's own list, and the dev page's. */
export function afterPen(things: readonly BoardThing[], e: Extract<BoardEvent, { type: "drew" | "rubbed" }>, turn: number): BoardThing[] {
  const there = things.find((t) => t.id === e.id);
  if (!there) {
    if (e.type !== "drew" || !e.rect) return [...things];
    return [...things, { id: e.id, item: penSketch(e.id, e.rect, { ...e.stroke, draw: "pen" }), rect: e.rect, status: "ready", error: null, turn }];
  }
  const item = penOn(there.item, e, there.rect);
  if (!item) return things.filter((t) => t !== there);
  return things.map((t) => (t === there ? { ...t, item, rect: (e.type === "drew" && e.rect) || t.rect } : t));
}
