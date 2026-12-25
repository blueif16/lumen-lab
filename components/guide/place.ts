// Where the companion goes, in pixels on the stage. Pure, so every edge can be tested. Its tip is on the thing it talks
// about, its body beside it, and its bubble near the body where it covers the least.
import type { FrameTarget, Move } from "../../lib/types";
import { PRINT } from "../../lib/slide-kit/messages";
import { fitCanvas, onStage, type Rect, type Size } from "../deck/place";

export interface Point { x: number; y: number }
export type GuideSide = "right" | "left";

export interface GuideInput {
  stage: Size;
  move: Move;
  at: FrameTarget | null;
  to: FrameTarget | null;
  /** Everything on the slide, so that the bubble can keep off it. */
  targets: FrameTarget[];
  /** Where the slide has something on it, words and drawing: PRINT in lib/slide-kit/messages.ts. Until it's there, the targets' boxes have to do. */
  print?: string;
  /** The shapes its bubble can have, the usual one first: the same words fit in somewhere else when they run wide. Empty: nothing to say. */
  bubble: Size[];
  /** A button that always stands with it: on the side away from the tip, or under it where that hides less. */
  beside?: Size | null;
  /** A card lies over the slide and the companion has something to add to it. It stands beside it then, whatever else it points at. */
  card?: Rect | null;
  /** Several things he has marked, and the words beside them, on the stage. With nothing else to point at he stands at one of the things. */
  drawn?: { things: Rect[]; words: Rect[] };
  /** Where it is now, when it's still about the same thing. Something new in the bubble shouldn't make it jump. */
  was?: GuidePlace | null;
  /** How much higher the bubble can get while the student types or speaks. It starts where there's room for that. */
  room?: number;
  /** Panels the student opened over the stage (settings, the course map). He and his bubble keep out from under them. */
  panels?: Rect[];
  /** The cards and the places of a game that is still to be played. He and his button keep off them, also when he only waits. */
  game?: Rect[];
  /** How much of the stage can be seen at once, when the slide is larger than the screen (deck/phone.tsx). He stays in one view with what he points at. */
  view?: Size | null;
}
export interface GuidePlace {
  tip: Point;
  side: GuideSide;
  /** Its square box. */
  body: Rect;
  beside: Rect | null;
  bubble: Rect | null;
  /** The slide is so full of a game that he or his button lies on something it's played with, wherever he stands. */
  onGame?: boolean;
}

/** Big enough to see the face, and in step with the slide. */
export const mascotSize = (stage: Size) => Math.round(Math.max(38, Math.min(66, fitCanvas(stage).w * 0.036)));

/** Where Mascot.tsx has its tip, measured from the side it's on. */
const TIP = 1 / 16;
const GAP = 6;
const EDGE = 8;
/** Between it and the buttons beside it. */
const NEXT_TO = 4;
const STEP = 24;

/*
 * The costs, measured on a slide of this width, so that every window size comes out alike.
 */
const WIDTH = 1400;
/** Covering something at all, and what it costs by the pixel while there's no print to say where in its box it is. */
const COVERS: Record<FrameTarget["kind"], number> = { title: 1, text: 1, option: 1, card: 1, control: 1, label: 1.2, box: 0.7, arrow: 0.4, figure: 0.04 };
const AIR = 0.08;
/** What can be pressed is needed up to its edge, also where it has no words. */
const PRESSED: FrameTarget["kind"][] = ["option", "card", "control"];
const PER_PIXEL = 0.02;
/** Covering a cell of the print. Enough that on a full slide the bubble goes a little further for an empty place (measured on seven real ones). */
const PER_CELL = 14;
/** Touching words at all looks careless, even by a few pixels. */
const TOUCH = 50;
/** What stands beside the thing it talks about usually belongs to what it says: the bars beside their number, the next box in the chain. */
const SAME_ROW = 3;
/** Never, as long as there is anywhere else. */
const AVOID = 5000;
/** Any other shape than the usual one, which reads best. */
const RESHAPED = 50;
/** The button reads best beside it. */
const UNDER = 15;
/** Moving while the student reads: at all, and by a pixel. */
const MOVING = 120;
const MOVING_FAR = 0.4;
/** By the pixel, where the bubble couldn't grow as far as it may have to. */
const NO_ROOM = 3;

export const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const distance = (a: Rect, b: Rect) =>
  Math.hypot(Math.max(0, a.x - b.x - b.w, b.x - a.x - a.w), Math.max(0, a.y - b.y - b.h, b.y - a.y - a.h));
const isAbove = (a: Rect, b: Rect) => a.y + a.h <= b.y;
const centre = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

interface Spot {
  tip: Point; side: GuideSide; body: Rect; beside: Rect | null;
  /** The body and the button. */
  all: Rect;
  cost: number;
  /** The thing its tip is on. */
  on?: Rect;
}
const shift = (r: Rect, dx: number, dy: number): Rect => ({ ...r, x: r.x + dx, y: r.y + dy });
/** Its body where the tip is on this point, with the button beside or under it. */
function standAt(tip: Point, side: GuideSide, size: number, button: Size | null, under = false): Spot {
  const body = { x: side === "right" ? tip.x - size * TIP : tip.x - size * (1 - TIP), y: tip.y - size * TIP, w: size, h: size };
  if (!button) return { tip, side, body, beside: null, all: body, cost: 0 };
  // Beside it, the button is level with its round part, not with the tip above that.
  const beside = { ...button, ...(under ? { x: side === "right" ? body.x : body.x + size - button.w, y: body.y + size + NEXT_TO }
    : { x: side === "right" ? body.x + size + NEXT_TO : body.x - NEXT_TO - button.w, y: body.y + size * 0.56 - button.h / 2 }) };
  const x = Math.min(body.x, beside.x);
  return { tip, side, body, beside, all: { x, y: body.y, w: Math.max(body.x + size, beside.x + beside.w) - x, h: Math.max(size, beside.y + beside.h - body.y) }, cost: 0 };
}
/** Near the edge of what can be seen it moves in, as far as it has to. */
function moveIn(s: Spot, seen: Rect, cost: number): Spot {
  const dx = clamp(s.all.x, seen.x + 2, seen.x + seen.w - 2 - s.all.w) - s.all.x, dy = clamp(s.all.y, seen.y + 2, seen.y + seen.h - 2 - s.all.h) - s.all.y;
  return {
    ...s, tip: { x: s.tip.x + dx, y: s.tip.y + dy }, body: shift(s.body, dx, dy), beside: s.beside && shift(s.beside, dx, dy), all: shift(s.all, dx, dy),
    cost: cost + (Math.abs(dx) + Math.abs(dy)) * 8,
  };
}
const NOTHING = { things: [], words: [] };

/** Air at the edge of the view, and how much of it is left before something that is wider than it (deck/near.ts shows it so). */
const VIEW_EDGE = 6;
const BEFORE = 0.04;
/**
 * Where he can be seen together with all of these: anywhere on the stage, or when that is larger than the view, no farther from
 * them than the view reaches. Of something wider than the view its start is shown.
 */
export function seenWith(things: Rect[], stage: Size, view: Size | null): Rect {
  if (!view || !things.length) return { x: 0, y: 0, ...stage };
  const reach = (from: number, to: number, seen: number, all: number): [number, number] => {
    if (seen >= all) return [0, all];
    if (to - from > seen - VIEW_EDGE * 2) { const start = clamp(from - seen * BEFORE, 0, all - seen); return [start, start + seen]; }
    return [Math.max(0, to + VIEW_EDGE - seen), Math.min(all, from - VIEW_EDGE + seen)];
  };
  const [x0, x1] = reach(Math.min(...things.map((r) => r.x)), Math.max(...things.map((r) => r.x + r.w)), view.w, stage.w);
  const [y0, y1] = reach(Math.min(...things.map((r) => r.y)), Math.max(...things.map((r) => r.y + r.h)), view.h, stage.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Places for the tip on a thing's right, lower and left edge. Never the upper one, because the body hangs down from the tip.
 * Just outside it, so that the outline touches the thing and covers none of it. `high`: also level with its top, where the room
 * under it is needed.
 */
function spotsOn(r: Rect, seen: Rect, size: number, button: Size | null, inside = -3, high = false): Spot[] {
  const [inX, inY] = [inside, inside];
  const low = r.y + r.h - inY;
  const middle = r.y + r.h * (r.h > size * 1.5 ? 0.5 : 0.6);
  const spots: [number, number, GuideSide, number][] = [
    [r.x + r.w - inX, middle, "right", 0], [r.x + r.w * 0.8, low, "right", 6], [r.x + r.w * 0.5, low, "right", 8],
    [r.x + r.w * 0.5, low, "left", 10], [r.x + r.w * 0.2, low, "left", 12], [r.x + inX, middle, "left", 10],
    ...(high ? [r.y, r.y - size * 0.2].flatMap((y, i): [number, number, GuideSide, number][] => [[r.x + r.w - inX, y, "right", 14 + i], [r.x + inX, y, "left", 16 + i]]) : []),
  ];
  return spots.flatMap(([x, y, side, cost]) => (button ? [false, true] : [false]).map((under) =>
    ({ ...moveIn(standAt({ x, y }, side, size, button, under), seen, cost + (under ? UNDER : 0)), on: r })));
}

/**
 * What he's talking about right now (what he points at, both ends of a line he traces, everything he has marked) is never
 * covered by him, his button or his bubble while there's any other place. Covering anything else only costs (user, Dec 17:
 * "The only thing that we really don't want to block is the current elements we are talking about").
 */
const BLOCKS = 4;
function blocks(r: Rect, talked: Rect[], allowed = 0, air = BLOCKS): number {
  let sum = 0;
  for (const a of talked) {
    const area = overlap(r, { x: a.x - air, y: a.y - air, w: a.w + air * 2, h: a.h + air * 2 });
    if (area > allowed) sum += AVOID + area;
  }
  return sum;
}
/** Covering the words beside his marks: at all, and by the pixel. They can still make room for him. */
const SHOWN = 300;
const SHOWN_PIXEL = 0.3;
function hides(r: Rect, shown: Rect[]): number {
  let sum = 0;
  for (const a of shown) {
    const w = Math.min(r.x + r.w, a.x + a.w + 4) - Math.max(r.x, a.x - 4), h = Math.min(r.y + r.h, a.y + a.h + 4) - Math.max(r.y, a.y - 4);
    if (w > 0 && h > 0) sum += SHOWN + w * h * SHOWN_PIXEL;
  }
  return sum;
}

/** Adds up a map of costs, so that any rectangle of it can be looked up at once. */
function sumOf(print: string | undefined, slide: Rect, weight: (y: number) => number): (r: Rect) => number {
  if (!print) return () => 0;
  const { columns, rows } = PRINT;
  const row = columns + 1;
  const sums = new Float32Array(row * (rows + 1));
  const cell = slide.w / columns;
  for (let y = 0; y < rows; y++) {
    const each = weight(slide.y + (y + 0.5) * cell);
    let sum = 0;
    for (let x = 0; x < columns; x++) {
      if (print[y * columns + x] === "1") sum += each;
      sums[(y + 1) * row + x + 1] = sums[y * row + x + 1] + sum;
    }
  }
  return (r) => {
    const x0 = clamp(Math.floor((r.x - slide.x) / cell), 0, columns), x1 = clamp(Math.ceil((r.x + r.w - slide.x) / cell), 0, columns);
    const y0 = clamp(Math.floor((r.y - slide.y) / cell), 0, rows), y1 = clamp(Math.ceil((r.y + r.h - slide.y) / cell), 0, rows);
    return sums[y1 * row + x1] - sums[y0 * row + x1] - sums[y1 * row + x0] + sums[y0 * row + x0];
  };
}

/** With nothing to point at, it waits by the lower edge of the slide, as far right as there is room. `isFull`: there's none, so anywhere will do. */
function spotsAtRest(stage: Size, size: number, button: Size | null, isFull = false): Spot[] {
  const slide = fitCanvas(stage);
  const right = Math.min(stage.w - EDGE, slide.x + slide.w + size + EDGE) - size;
  const low = Math.min(stage.h - EDGE, slide.y + slide.h + size + EDGE) - size;
  const spots: Spot[] = [];
  const add = (x: number, y: number) => {
    const tip = { x: x + size * (1 - TIP), y: y + size * TIP };
    spots.push(moveIn(standAt(tip, "left", size, button), { x: 0, y: 0, ...stage }, (right - x) * 0.15 + (low - y) * 0.25));
  };
  if (isFull) {
    for (let y = low; y >= 0; y -= STEP / 2) for (let x = right; x >= 0; x -= STEP / 2) add(x, y);
    return spots;
  }
  for (let x = right; x >= slide.x + (button ? button.w + NEXT_TO : 0); x -= STEP) for (const y of [low, low - size * 0.6]) add(x, y);
  for (let y = low - STEP; y >= slide.y + slide.h * 0.15; y -= STEP) add(right, y);
  return spots;
}

/** A list from lo to hi in steps, with a few exact places in between. */
function along(lo: number, hi: number, exact: number[]): number[] {
  if (hi <= lo) return [lo];
  const out = exact.filter((v) => v >= lo && v <= hi);
  for (let v = lo; v < hi; v += STEP) out.push(v);
  return [...out, hi];
}

export function placeGuide({ stage, move, at, to, targets, print, bubble, beside = null, card = null, drawn = NOTHING, was = null, room = 0, panels = [], game = [], view = null }: GuideInput): GuidePlace {
  const slide = fitCanvas(stage);
  const size = mascotSize(stage);
  const aims = card ? [] : [at, to].flatMap((t) => (t ? [onStage(t.bbox, slide)] : []));
  const isAim = (t: FrameTarget) => t.n === at?.n || t.n === to?.n;
  const scale = slide.w / WIDTH;
  const last = aims.at(-1);
  // Its row: as high as the thing itself and a little more, because a number is often lower than the bars it counts.
  const reach = last ? Math.min(last.h, slide.h * 0.04) : 0;
  const rowCost = (top: number, bottom: number) => (last && bottom > last.y - reach && top < last.y + last.h + reach ? SAME_ROW : 1);
  const rects = targets.map((t) => ({ t, r: onStage(t.bbox, slide) }));
  const things = rects.filter(({ t }) => !isAim(t)).map(({ t, r }) => {
    const holds = t.kind === "box" && rects.filter((o) => o.t !== t && overlap(o.r, r) > o.r.w * o.r.h * 0.9).length > 1;
    const middle = r.y + r.h / 2;
    // A panel with several things in it is mostly air. They count by themselves.
    return { r, cost: holds ? AIR : COVERS[t.kind] * rowCost(middle, middle), whole: PRESSED.includes(t.kind) };
  });
  const printed = sumOf(print, slide, (y) => rowCost(y, y) * PER_CELL);
  const hidden = (r: Rect) => things.reduce((sum, t) => {
    const area = overlap(r, t.r);
    if (!area) return sum;
    if (!print) return sum + (area * PER_PIXEL / scale ** 2 + TOUCH) * t.cost;
    // The end of a short last line is in the box of the text, but there's nothing there to cover.
    const x = Math.max(r.x, t.r.x), y = Math.max(r.y, t.r.y);
    return t.whole || printed({ x, y, w: Math.min(r.x + r.w, t.r.x + t.r.w) - x, h: Math.min(r.y + r.h, t.r.y + t.r.h) - y }) ? sum + TOUCH * t.cost : sum + area * PER_PIXEL / scale ** 2 * AIR;
  }, 0) + (card && overlap(r, card) ? AVOID + overlap(r, card) : 0);
  const covered = (r: Rect) => printed(r) + hidden(r);
  const moved = (a: Point, b: Point | undefined | null) => {
    const far = b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    return far < 1 ? 0 : MOVING + far * MOVING_FAR;
  };
  // The line it traces belongs to what it shows, so the bubble keeps off that too.
  const line = move === "trace" && aims.length === 2 ? traceOf(aims[0], aims[1]) : null;
  const onLine = line ? Array.from({ length: 24 }, (_, i) => ({ x: line.from.x + (line.to.x - line.from.x) * i / 23, y: line.from.y + (line.to.y - line.from.y) * i / 23 })) : [];

  const talked = [...aims, ...drawn.things.filter((r) => r.w > 0)];
  const marked = drawn.things.filter((r) => r.w > 0);
  const seen = seenWith(card ? [card] : talked, stage, view);
  const free = game.filter((g) => !talked.some((r) => overlap(r, g) > 0));
  const priced = (all: Spot[]) => all.map((s) => ({
    ...s,
    // The tip touches what it points at. Its outline may graze the edge around it, and no more.
    cost: s.cost + covered(s.all) + hides(s.all, drawn.words) + moved(s.tip, was?.tip) + blocks(s.all, card ? [] : talked, (BLOCKS + 3) * size) + blocks(s.all, panels) + blocks(s.all, free, 0, 1),
  })).sort((a, b) => a.cost - b.cost);
  const isWaiting = !card && !talked.length;
  let spots = priced(card ? spotsOn(card, seen, size, beside, -size * TIP - 2) : last ? spotsOn(last, seen, size, beside, undefined, !!game.length)
    : marked.length ? marked.flatMap((r) => spotsOn(r, seen, size, beside)) : spotsAtRest(stage, size, beside));
  if (isWaiting && game.length && spots[0].cost >= AVOID) spots = priced(spotsAtRest(stage, size, beside, true));
  const placed = ({ tip, side, body, beside: button }: Spot, found: Rect | null): GuidePlace =>
    ({ tip, side, body, beside: button, bubble: found, ...(free.some((g) => overlap(body, g) > 0 || (button && overlap(button, g) > 0)) && { onGame: true }) });
  if (!bubble.length) return placed(spots[0], null);

  const shapes = bubble.map((b, i) => ({
    w: Math.min(b.w, stage.w - EDGE * 2), h: Math.min(b.h, stage.h - EDGE * 2),
    // While the student reads, the lines stay as they are.
    cost: (i ? RESHAPED : 0) + (was?.bubble && Math.abs(was.bubble.w - b.w) > 1 ? MOVING : 0),
  }));
  let best: { cost: number; spot: Spot; at: Rect } | null = null;
  for (const spot of spots) for (const { w, h, cost: shape } of shapes) {
    if (best && spot.cost + shape >= best.cost) continue;
    const { all: body } = spot;
    const xs = along(EDGE, stage.w - EDGE - w, [was?.bubble?.x ?? EDGE, body.x + body.w + GAP, body.x - GAP - w, body.x, body.x + body.w - w]);
    const ys = along(EDGE, stage.h - EDGE - h, [was?.bubble?.y ?? EDGE, body.y + body.h + GAP, body.y - GAP - h, body.y, body.y + body.h - h, body.y + (body.h - h) / 2]);
    for (const x of xs) for (const y of ys) {
      const r = { x, y, w, h };
      const gap = distance(r, body);
      // Close by, it reads as what the companion says. The farther off, the less.
      let cost = spot.cost + shape + Math.max(0, gap - GAP) / scale + Math.max(0, gap / scale - 160) * 3 + Math.hypot(centre(r).x - centre(body).x, centre(r).y - centre(body).y) * 0.04;
      if (gap < GAP - 1) cost += 400 + overlap(r, body);
      if (room) cost += Math.max(0, isAbove(r, body) ? EDGE + room - y : y + h + room - stage.h + EDGE) * NO_ROOM;
      cost += moved(r, was?.bubble);
      if (best && cost >= best.cost) continue;
      cost += blocks(r, talked) + blocks(r, panels) + hides(r, drawn.words);
      for (const p of onLine) if (p.x > x - 4 && p.x < x + w + 4 && p.y > y - 4 && p.y < y + h + 4) cost += 60;
      if (best && cost >= best.cost) continue;
      cost += printed(r);
      if (best && cost >= best.cost) continue;
      cost += hidden(r);
      if (!best || cost < best.cost) best = { cost, spot, at: r };
    }
  }
  return placed(best!.spot, best!.at);
}

/**
 * The student is typing or speaking, and the bubble gets higher with their words. It stays where it is and grows away from him.
 * null: there's no more room that way.
 */
export function growBubble(was: GuidePlace, h: number, stage: Size): GuidePlace | null {
  if (!was.bubble) return null;
  const { y, h: old } = was.bubble;
  const all = was.beside ? [was.body, was.beside] : [was.body];
  const bubble = { ...was.bubble, h, y: clamp(all.every((r) => isAbove(was.bubble!, r)) ? y + old - h : y, EDGE, stage.h - EDGE - h) };
  return all.some((r) => overlap(r, bubble) > 0) ? null : { ...was, bubble };
}

/** Where the small buttons come up: right beside it, on the stage, and off its bubble so that it can still be read. */
export function placeAround({ w, h }: Size, { body, beside, bubble, side }: GuidePlace, stage: Size): Point {
  const left = Math.min(body.x, beside?.x ?? body.x), right = Math.max(body.x + body.w, beside ? beside.x + beside.w : 0);
  const level = body.y + body.h * 0.56 - h / 2, low = body.y + body.h + NEXT_TO, high = body.y - NEXT_TO - h;
  const out = { right: [right + NEXT_TO, level], left: [left - NEXT_TO - w, level] };
  const spots = [out[side], [left, low], [right - w, low], [left, high], [right - w, high], out[side === "right" ? "left" : "right"]];
  const all = spots.map(([x, y], i) => {
    const r = { x: clamp(x, 2, stage.w - 2 - w), y: clamp(y, 2, stage.h - 2 - h), w, h };
    return { r, cost: i + [body, beside, bubble].reduce((sum, o) => sum + (o ? overlap(r, o) : 0), 0) };
  });
  return all.reduce((a, b) => (b.cost < a.cost ? b : a)).r;
}

/** How far beside a thing the tip still means it: between two lines of text it's on neither, and nobody hits a small label exactly. In pixels. */
const REACH = 18;

/** The thing under its tip while it's being carried: the smallest one, because things lie on panels and in drawings. */
export function thingAt(p: Point, targets: FrameTarget[], stage: Size): FrameTarget | null {
  const slide = fitCanvas(stage);
  const at = { ...p, w: 0, h: 0 };
  const all = targets.map((t) => { const r = onStage(t.bbox, slide); return { t, r, far: distance(at, r), area: r.w * r.h }; }).filter((x) => x.far <= REACH);
  const on = all.filter((x) => x.far === 0).reduce((a: typeof all[number] | null, b) => (a && a.area <= b.area ? a : b), null);
  // In an empty place of a drawing or a panel it's the thing in there that's right beside the tip.
  const near = all.filter((x) => x !== on && (!on || (x.area < on.area && overlap(x.r, on.r) > x.area * 0.9)));
  return (near.length ? near.reduce((a, b) => (b.far < a.far ? b : a)) : on)?.t ?? null;
}

/* ---------- the marks ---------- */

/** Where a word or a number can stand beside its thing, the best place first: x and y from -1 (before it) over 0 (level with its middle) to 1. */
const LABEL_SPOTS: [number, number][] = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]];

export interface Labelled { /** What it's beside, on the stage. */ at: Rect; size: Size }
/**
 * Puts a word beside each thing he marks: close by, off every marked thing and off the other words, and where it covers the
 * least. `things` are all the marked ones, also those without a word, and `his` is where the companion and its bubble are.
 */
export function placeLabels(labels: Labelled[], things: Rect[], stage: Size, print?: string, his: Rect[] = []): Rect[] {
  const slide = fitCanvas(stage);
  const printed = sumOf(print, slide, () => PER_CELL);
  const gap = slide.w * 0.012;
  const placed: Rect[] = [];
  for (const { at, size: { w, h } } of labels) {
    let best: { cost: number; r: Rect } | null = null;
    for (const far of [1, 2.5, 5]) for (const [i, [dx, dy]] of LABEL_SPOTS.entries()) {
      const side = (from: number, long: number, own: number, d: number) =>
        d > 0 ? from + long + gap * far : d < 0 ? from - gap * far - own : from + (long - own) / 2;
      const r = { x: clamp(side(at.x, at.w, w, dx), 4, stage.w - 4 - w), y: clamp(side(at.y, at.h, h, dy), 4, stage.h - 4 - h), w, h };
      const cost = i * 2 + far * 10 + printed(r) + hides(r, [...things, ...placed, ...his]) * 10;
      if (!best || cost < best.cost) best = { cost, r };
    }
    placed.push(best!.r);
  }
  return placed;
}

/** Taller than this share of the slide, words are a passage, and a line under its end would only mark the last one. */
const PASSAGE = 0.085;

export interface Line { from: Point; to: Point }
/** A line under a few words, or down the side of a whole passage. */
export function underlineOf(r: Rect, slide: Rect): Line {
  const off = slide.w * 0.005;
  return r.h > slide.h * PASSAGE
    ? { from: { x: r.x - off * 2, y: r.y }, to: { x: r.x - off * 2, y: r.y + r.h } }
    : { from: { x: r.x, y: r.y + r.h + off * 0.4 }, to: { x: r.x + r.w, y: r.y + r.h + off * 0.4 } };
}

/** A line of words is measured with the air its font has over and under the letters: this much of its height. */
const FONT_AIR = 0.16;
/**
 * With some air around it, but never off the stage. `others`: everything on the slide. Where one of them is right beside it, as
 * the small line over a title is, the edge goes through the middle between the two and not through that one.
 */
export function around(r: Rect, slide: Rect, stage: Size, others: Rect[] = []): Rect {
  const pad = slide.w * 0.007;
  /** How far it goes on one side. `gap`: from it to another thing there, less than nothing when their boxes run into each other. */
  const reach = (gaps: number[]) => Math.min(pad, ...gaps.map((gap) => gap / 2));
  const c = centre(r);
  const above: number[] = [], under: number[] = [], left: number[] = [], right: number[] = [];
  for (const o of others) {
    const m = centre(o);
    // Not the panel it's on, and not what is on it.
    if ((m.x > r.x && m.x < r.x + r.w && m.y > r.y && m.y < r.y + r.h) || (c.x > o.x && c.x < o.x + o.w && c.y > o.y && c.y < o.y + o.h)) continue;
    const side = { x: Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x), y: Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y) };
    // Boxes that run into each other by more than that air lie on each other, and nothing goes between them.
    if (side.x > 0 && side.x > side.y) { if (side.y <= Math.min(r.h, o.h) * FONT_AIR * 2) (m.y < c.y ? above : under).push(-side.y); }
    else if (side.y > 0 && side.x <= 0) (m.x < c.x ? left : right).push(-side.x);
  }
  const x = Math.max(3, r.x - reach(left)), y = Math.max(3, r.y - reach(above));
  return { x, y, w: Math.min(stage.w - 3, r.x + r.w + reach(right)) - x, h: Math.min(stage.h - 3, r.y + r.h + reach(under)) - y };
}

/** Where the straight way from the middle of one thing to the middle of another leaves the first and reaches the second. */
export function traceOf(a: Rect, b: Rect): Line {
  const [p, q] = [centre(a), centre(b)];
  const [dx, dy] = [q.x - p.x, q.y - p.y];
  const edge = (r: Rect) => Math.min(dx ? r.w / 2 / Math.abs(dx) : Infinity, dy ? r.h / 2 / Math.abs(dy) : Infinity);
  const [out, back] = [edge(a), edge(b)];
  // One inside the other, or on top of it: from middle to middle.
  if (!Number.isFinite(out + back) || out + back >= 0.95) return { from: p, to: q };
  return { from: { x: p.x + dx * out, y: p.y + dy * out }, to: { x: q.x - dx * back, y: q.y - dy * back } };
}
