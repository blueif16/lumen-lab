// Where things are when a picture is looked into (docs/design/picture.md): how far in, which part, and where on the stage a spot
// comes out. Pure: ImageWidget draws what this says, and tests/images/geometry.test.ts holds it to it. Fractions are of the
// picture, from its top left corner; everything else is in the stage's own pixels.
import type { Box } from "@/lib/images/schema";

export interface Size { w: number; h: number }
export interface Point { x: number; y: number }
export interface Rect extends Point, Size {}
/** The point of the picture in the middle of the stage, and how far in: 1 is the whole picture. */
export interface View { cx: number; cy: number; k: number }

export const WHOLE: View = { cx: 0.5, cy: 0.5, k: 1 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The picture at k = 1: as big as fits the stage. */
export function fitted(stage: Size, natural: Size): Size {
  const f = Math.min(stage.w / natural.w, stage.h / natural.h);
  return { w: natural.w * f, h: natural.h * f };
}

/** How far in is still worth it: a pixel of the picture as two on the screen, and always 4 times, for a small picture too. */
export const deepest = (natural: Size, fit: Size, scale = 1) => clamp((natural.w / (fit.w * scale || 1)) * 2, 4, 10);

/** The view with nothing of the stage left empty that the picture could fill. */
export function held(v: View, stage: Size, fit: Size, most = 10): View {
  const k = clamp(v.k, 1, most);
  const along = (c: number, room: number, side: number) => {
    const half = room / 2 / (side * k);
    return half < 0.5 ? clamp(c, half, 1 - half) : 0.5; // also while the stage has no height yet, and half is no number
  };
  return { k, cx: along(v.cx, stage.w, fit.w), cy: along(v.cy, stage.h, fit.h) };
}

/** The picture on the stage. */
export function plate(v: View, stage: Size, fit: Size): Rect {
  const w = fit.w * v.k;
  const h = fit.h * v.k;
  return { x: stage.w / 2 - v.cx * w, y: stage.h / 2 - v.cy * h, w, h };
}

export const toStage = (p: Point, on: Rect): Point => ({ x: on.x + p.x * on.w, y: on.y + p.y * on.h });
export const toPicture = (p: Point, on: Rect): Point => ({ x: (p.x - on.x) / on.w, y: (p.y - on.y) / on.h });
export const boxOnStage = (b: Box, on: Rect): Rect => ({ x: on.x + b.x * on.w, y: on.y + b.y * on.h, w: b.w * on.w, h: b.h * on.h });
export const middle = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Further in or out, with the picture's point under `at` (stage) staying where it is, as under a finger. */
export function zoomed(v: View, k: number, at: Point, stage: Size, fit: Size, most: number): View {
  const p = toPicture(at, plate(v, stage, fit));
  const to = clamp(k, 1, most);
  return held({ k: to, cx: p.x + (stage.w / 2 - at.x) / (fit.w * to), cy: p.y + (stage.h / 2 - at.y) / (fit.h * to) }, stage, fit, most);
}

/** The view that shows a spot with what is around it: it takes a bit under half of the stage. */
export function viewOf(b: Box, stage: Size, fit: Size, most: number): View {
  const k = Math.min((0.46 * stage.w) / (b.w * fit.w), (0.46 * stage.h) / (b.h * fit.h), 0.7 * most);
  const m = middle(b);
  return held({ cx: m.x, cy: m.y, k }, stage, fit, most);
}

/**
 * The way from one view to another that the eye can follow (van Wijk and Nuij, 2003): between two spots far apart it goes out,
 * across and in again. `ms` grows with the way, so a short hop is quick and a long one isn't a jump.
 */
export function flight(from: View, to: View, fit: Size, stage: Size): { ms: number; at: (t: number) => View } {
  const rho = 1.3;
  const x0 = from.cx * fit.w, y0 = from.cy * fit.h, x1 = to.cx * fit.w, y1 = to.cy * fit.h;
  const w0 = stage.w / from.k, w1 = stage.w / to.k;
  const d = Math.hypot(x1 - x0, y1 - y0);
  let length: number;
  let where: (s: number) => { u: number; w: number };
  if (d < 0.5) {
    const sign = w1 < w0 ? -1 : 1;
    length = Math.abs(Math.log(w1 / w0)) / rho;
    where = (s) => ({ u: 0, w: w0 * Math.exp(sign * rho * s) });
  } else {
    const r2 = rho * rho;
    const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d * d) / (2 * w0 * r2 * d);
    const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d * d) / (2 * w1 * r2 * d);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    length = (r1 - r0) / rho;
    where = (s) => {
      const u = (w0 / (r2 * d)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
      return { u, w: (w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0) };
    };
  }
  return {
    ms: clamp(320 + length * 340, 320, 1200),
    at: (t) => {
      if (t >= 1) return to;
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      const { u, w } = where(e * length);
      return { cx: (x0 + (x1 - x0) * u) / fit.w, cy: (y0 + (y1 - y0) * u) / fit.h, k: stage.w / w };
    },
  };
}

/** The outline drawn around a spot: a little bigger than it, never smaller than a finger, round for a roundish thing. */
export function ringOf(b: Box, on: Rect, least: number): Rect & { r: number } {
  const s = boxOnStage(b, on);
  const long = Math.max(s.w, s.h) / Math.max(1, Math.min(s.w, s.h));
  const grow = long < 1.7 ? 1.22 : 1.12;
  const w = Math.max(least, s.w * grow);
  const h = Math.max(least, s.h * grow);
  return { x: s.x + s.w / 2 - w / 2, y: s.y + s.h / 2 - h / 2, w, h, r: long < 1.7 ? Math.max(w, h) / 2 : Math.min(w, h) / 2 };
}

/* ---------- finding ---------- */

/** The spot they tapped, of those with a place: the smallest one there, since a small thing lies on a big one. `slack` in stage px. */
export function hit(p: Point, boxes: (Box | undefined)[], on: Rect, slack: number): number {
  let best = -1;
  boxes.forEach((b, i) => {
    if (!b) return;
    const s = boxOnStage(b, on);
    const at = toStage(p, on);
    const dx = Math.max(slack - s.w / 2, slack / 2);
    const dy = Math.max(slack - s.h / 2, slack / 2);
    if (at.x < s.x - dx || at.x > s.x + s.w + dx || at.y < s.y - dy || at.y > s.y + s.h + dy) return;
    if (best < 0 || b.w * b.h < boxes[best]!.w * boxes[best]!.h) best = i;
  });
  return best;
}

export type Way = { x: "left" | "right" | null; y: "up" | "down" | null; near: boolean };
/** From where they tapped to the nearest of `boxes`: which one, which way, and whether it is close. Null when there is none. */
export function nearest(p: Point, boxes: (Box | undefined)[], natural: Size): { index: number; way: Way } | null {
  let best: { index: number; dx: number; dy: number; d: number } | null = null;
  const unit = Math.min(natural.w, natural.h);
  boxes.forEach((b, index) => {
    if (!b) return;
    // To the edge of the thing, so that beside a big thing is near it.
    const gap = (v: number, lo: number, size: number) => (v < lo ? lo - v : v > lo + size ? lo + size - v : 0);
    const dx = (gap(p.x, b.x, b.w) * natural.w) / unit;
    const dy = (gap(p.y, b.y, b.h) * natural.h) / unit;
    const d = Math.hypot(dx, dy);
    if (!best || d < best.d) best = { index, dx, dy, d };
  });
  if (!best) return null;
  const { index, dx, dy, d } = best as { index: number; dx: number; dy: number; d: number };
  // Only the ways that matter: a little up on a long way to the left is "to the left".
  const x = Math.abs(dx) > d * 0.38 ? (dx < 0 ? "left" : "right") : null;
  const y = Math.abs(dy) > d * 0.38 ? (dy < 0 ? "up" : "down") : null;
  return { index, way: { x, y, near: d < 0.14 } };
}

export type Side = "left" | "right" | "above" | "below";
/** Where what a miss says stands beside the place they tapped: never on the way it sends them, if another side has the `room`. */
export function sideFor(p: Point, way: Way, stage: Size, room: Size): Side {
  const free: Record<Side, boolean> = { left: p.x >= room.w, right: stage.w - p.x >= room.w, above: p.y >= room.h, below: stage.h - p.y >= room.h };
  const there = [way.y && (way.y === "down" ? "below" : "above"), way.x].filter(Boolean) as Side[];
  const back = [way.y && (way.y === "down" ? "above" : "below"), way.x && (way.x === "right" ? "left" : "right")].filter(Boolean) as Side[];
  const beside = (["above", "below", "left", "right"] as const).filter((s) => !there.includes(s) && !back.includes(s));
  return [...back, ...beside, ...there].find((s) => free[s]) ?? (p.y > stage.h / 2 ? "above" : "below");
}

/* ---------- the names beside the marks ---------- */

/**
 * Where each name goes: beside its mark, on the first side with room, or nowhere (null: it shows when the mark is pointed at).
 * A name never covers a mark or another name, and never runs out of the part of the picture in view (`room`)
 * or under the zoom buttons (`full`).
 */
export function names(marks: (Point | null)[], sizes: (Size | undefined)[], room: Rect, dot: number, full?: Rect | null): (Rect | null)[] {
  const gap = dot * 0.5 + 3;
  const cut = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const dots = marks.map((m) => m && { x: m.x - dot * 0.7, y: m.y - dot * 0.7, w: dot * 1.4, h: dot * 1.4 });
  const taken: Rect[] = full ? [full] : [];
  return marks.map((m, i) => {
    const s = sizes[i];
    if (!m || !s) return null;
    // Above and below, it may stand to one side, as long as it still touches the line up or down from its mark.
    const along = Math.min(room.x + room.w - 4 - s.w, Math.max(room.x + 4, m.x - s.w / 2));
    for (const at of [
      { x: m.x + gap, y: m.y - s.h / 2 }, { x: m.x - gap - s.w, y: m.y - s.h / 2 },
      { x: along, y: m.y + gap }, { x: along, y: m.y - gap - s.h },
    ]) {
      const r = { ...at, w: s.w, h: s.h };
      if (r.x < room.x + 4 || r.y < room.y + 4 || r.x + r.w > room.x + room.w - 4 || r.y + r.h > room.y + room.h - 4) continue;
      if (taken.some((t) => cut(r, t)) || dots.some((d, j) => d && j !== i && cut(r, d))) continue;
      taken.push(r);
      return r;
    }
    return null;
  });
}

/* ---------- the room ---------- */

const WIDE = "\\u1100-\\u11ff\\u2e80-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff\\uff00-\\uff60";
const isWide = new RegExp(`[${WIDE}]`);
/** What can't be broken: a word with the hyphen after it, or one wide character with what may not start a line. */
const PIECES = new RegExp(`\\s+|[${WIDE}][、。，！？：；）」』》]*|[^\\s${WIDE}-]+-?|-`, "g");

/** About how wide a text is, in heights of its type: a Chinese, Japanese or Korean character is as wide as it is high, others about half. */
export function emOf(text: string): number {
  let em = 0;
  for (const c of text) em += isWide.test(c) ? 1 : 0.58;
  return em;
}
/** About how many lines a text takes. */
export const lines = (text: string, width: number, px: number): number => (text ? Math.max(1, Math.ceil((emOf(text) * px * 1.06) / Math.max(px, width))) : 0);

/**
 * A name in lines of about the same length, none longer than `most` (in heights of its type) unless one word is. The page breaks it
 * there, so the plate behind a name is as wide as its words and not as wide as it was allowed to be.
 */
export function tagLines(name: string, most: number): string[] {
  const pieces = name.trim().match(PIECES) ?? [];
  const wrap = (width: number) => {
    const out: string[] = [];
    let line = "";
    for (const piece of pieces) {
      if (line && emOf(line + piece.trimEnd()) > width) { out.push(line.trimEnd()); line = ""; }
      line = line || piece.trim() ? line + piece : line;
    }
    return line.trim() ? [...out, line.trimEnd()] : out;
  };
  const n = wrap(most).length;
  for (let width = emOf(name) / n; width < most; width += 0.25) if (wrap(width).length <= n) return wrap(width);
  return wrap(most);
}

/** The size for a heading whose longest word has to fit `width`: `most` em, or less for a very long word, so it isn't cut in two. */
export function headSize(text: string, width: number, rem: number, most = 1.1): number {
  const longest = Math.max(1, ...(text.match(PIECES) ?? []).map((p) => emOf(p.trim())));
  return Math.round(clamp(width / (longest * 1.08 * rem), Math.min(most, 0.8), most) * 100) / 100;
}

export interface Dock {
  /** Where the words go, and how wide they are beside the picture. */
  at: "side" | "below"; size: number;
  /** Beside the picture with room for every spot as a list, the opened one unfolded. Otherwise one spot shows at a time. */
  list: boolean;
  /** Under the picture, whether the end of a search has its room from the start. Where that would make the picture small, it scrolls. */
  end: boolean;
}
export interface Says {
  /** The question or the caption that opens it, and for a search what stands at its end (under a picture that takes no room of its own). */
  head: string | null; end?: string | null;
  spots: { name: string; says: string }[];
  /** While they search, every text has a line under it: how many are left, or what to look for. */
  search?: boolean;
}
/** Under a picture its words take this much of the box at most, and scroll beyond (picture.css, .pic-read). */
const MOST_BELOW = 0.46;
/** What the end of a search may cost the picture under which it stands, as a part of the picture's height. */
const END_COSTS = 0.07;
/**
 * Beside the picture or under it: whichever leaves the picture bigger, from what there is to say. A caption alone goes under it,
 * as captions do, unless the picture gains a lot. `rem` is the size of the type.
 */
export function dock(box: Size, natural: Size, rem: number, says: Says): Dock {
  const LINE = 1.42 * rem;
  const { head, end = null, spots, search } = says;
  if (!head && !spots.length) return { at: "below", size: 0, list: false, end: false };
  const narrow = box.w < 34 * rem;
  const wide = box.w - (narrow || !spots.length ? 1.8 : 12) * rem;
  const quiet = search ? 1.25 * rem : 0;
  const texts = [
    lines(head ?? "", wide, rem * 1.1) * LINE + rem,
    ...spots.map((s) => lines(s.says, wide, rem) * LINE + 1.5 * rem + quiet),
  ];
  const under = (text: number) => Math.min(MOST_BELOW * box.h, text) + (narrow ? 3 : 0) * rem + 3 * rem;
  const texted = Math.max(...texts);
  const ended = search && end ? Math.max(texted, (1.1 + lines(end, wide, rem)) * LINE + 1.5 * rem) : texted;
  const ends = ended <= MOST_BELOW * box.h && under(ended) - under(texted) <= END_COSTS * (box.h - under(texted));
  const below = spots.length ? under(ends ? ended : texted) : lines(head ?? "", wide, rem) * LINE + 2.8 * rem;
  const size = clamp(box.w * 0.34, rem * 13, rem * 22);
  const area = (w: number, h: number) => { const f = fitted({ w: Math.max(1, w), h: Math.max(1, h) }, natural); return f.w * f.h; };
  const gain = area(box.w - size, box.h) / area(box.w, box.h - below);
  if (gain < (spots.length ? 1 : 1.2) || box.w - size < 8 * rem) return { at: "below", size: 0, list: false, end: ends };
  const text = size - 1.8 * rem;
  const long = Math.max(0, ...spots.map((s) => lines(s.says, text - 1.4 * rem, rem)));
  const top = Math.max(lines(head ?? "", text, rem * 1.1) * LINE * 1.05, end ? lines(end, text, rem) * LINE + 1.5 * rem : 0);
  const all = top + spots.reduce((h, s) => h + lines(s.name, text - 1.4 * rem, rem) * 1.3 * rem + rem, 0) + long * LINE + 11 * rem;
  return { at: "side", size, list: spots.length > 1 && all <= box.h, end: true };
}

/** In words for him: which part of the picture is in view, and how much larger. */
export function viewText(v: View): string {
  if (v.k < 1.15) return "whole picture";
  const x = v.cx < 0.36 ? "left" : v.cx > 0.64 ? "right" : "";
  const y = v.cy < 0.36 ? "upper" : v.cy > 0.64 ? "lower" : "";
  const part = x && y ? `${y} ${x}` : y ? `${y} middle` : x ? `middle ${x}` : "middle";
  return `the ${part}, ${v.k.toFixed(1)} times larger`;
}
