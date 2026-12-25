// What stands over a board without being on it: he himself, the button under him, and the tools of a thing. Each goes where
// there are no words, as long as there is such a place, and is whole on the screen, below the bar. Pure: boxes in pixels, on
// the screen for him, in the board's own for the tools.
import type { Box } from "./sketch";

/** What the board tells the page about the room there is (BoardView, `onRects`). */
export interface BoardRoom {
  /** The part of the screen the board shows through: below the bar, and beside the slide. */
  view: Box;
  /** Where the words of each thing are: the lines of a text, the names on a drawing, all of a widget. */
  words: Record<string, Box[]>;
  /** Where the first thing of an empty board will stand. */
  first: { x: number; y: number };
}

export const touches = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const shared = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const within = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));

/* ---------- he ---------- */

/** His size on a board, and where his tip is in it, from the side it is on (components/guide/Mascot.tsx). */
export const HIM = 44;
const TIP = 1 / 16;
/** Between his tip and what he stands beside, and between him and the edges of the board's part of the screen. */
const OFF = 4, EDGE = 4;
/** What he needs beside a thing. A board whose things take its whole width keeps this much free on their left (`fitBoard`). */
export const HIS_MARGIN = Math.ceil(HIM * (1 - TIP)) + OFF + EDGE;

export interface Standing { x: number; y: number; /** The side of his tip his body is on. */ side: "left" | "right" }

/**
 * What he stands at: the thing or the stroke his line is about, else where he was last, as long as that isn't on the board yet or
 * when the line is over. Of a stroke that isn't there, or no longer, it's the drawing. Before he has talked about any: the first thing.
 */
export const standsAt = (about: string | null, last: string | null, there: Record<string, unknown>): string | null =>
  [about, about?.split(".")[0], last, last?.split(".")[0], ...Object.keys(there)].find((id) => id && there[id]) ?? null;

/** With his tip at the tip of his pen. */
export const alongWith = (pen: { x: number; y: number }): Standing => ({ x: pen.x - HIM * (1 - TIP), y: pen.y - HIM * TIP, side: "left" });

/* What a place costs. Words count more than anything, also when only a corner of him would lie on them. */
const ON_WORDS = 1000, ON_A_THING = 80, ON_THE_RIGHT = 40, BY_THE_PIXEL = 0.5, STEP = 24;

/**
 * Where he stands beside a thing: at the left of its top, his body on the left of his tip. Where that would cover words he
 * goes to the end of its line, or further down beside it. Scrolled away, he waits at the edge of the board nearest to it.
 * `others` are the boxes of everything else on the board, `caption` is where his words are, and `below` is what he has under
 * him (his button).
 */
export function standBy(thing: Box, own: readonly Box[], { view, words }: Pick<BoardRoom, "view" | "words">, others: readonly Box[], caption: Box | null, below = 0): Standing {
  const all = Object.values(words).flat();
  const level = Math.min(thing.h / 2, 24) - HIM * TIP;
  let best: { at: Standing; cost: number } | null = null;
  for (let down = 0; down === 0 || down <= thing.h - HIM; down += STEP) for (const side of ["left", "right"] as const) {
    const y0 = thing.y + level + down;
    // At the end of a line he stands where the words end, not where the empty rest of their column does.
    const ends = own.filter((b) => b.y < y0 + HIM && b.y + b.h > y0).map((b) => b.x + b.w);
    const x = within(side === "left" ? thing.x - OFF - HIM * (1 - TIP) : (ends.length ? Math.max(...ends) : thing.x + thing.w) + OFF - HIM * TIP,
      view.x + EDGE, view.x + view.w - EDGE - HIM);
    const under = caption && caption.x < x + HIM && x < caption.x + caption.w ? Math.min(caption.y, view.y + view.h) : view.y + view.h;
    const y = within(y0, view.y + EDGE, Math.max(view.y + EDGE, under - EDGE - HIM - below));
    const him = { x, y, w: HIM, h: HIM };
    const cost = (all.some((b) => touches(him, b)) ? ON_WORDS + all.reduce((n, b) => n + shared(him, b), 0) : 0)
      + (others.some((b) => touches(him, b)) ? ON_A_THING : 0) + (side === "right" ? ON_THE_RIGHT : 0) + down * BY_THE_PIXEL;
    if (!best || cost < best.cost) best = { at: { x, y, side }, cost };
  }
  return best!.at;
}

/** Where his button goes with its words on it: under him, whole, and on no words. null: there is no such place. */
export function buttonUnder(him: Standing, button: { w: number; h: number }, { view, words }: Pick<BoardRoom, "view" | "words">): { x: number; y: number } | null {
  const all = Object.values(words).flat(), y = him.y + HIM - 4;
  const outer = him.side === "left" ? him.x + HIM - button.w : him.x, middle = him.x + (HIM - button.w) / 2;
  const x = [outer, middle].find((left) => left >= view.x + EDGE && left + button.w <= view.x + view.w - EDGE && !all.some((b) => touches({ x: left, y, ...button }, b)));
  return x === undefined ? null : { x, y };
}

/* ---------- the tools of a thing ---------- */

/** Above its top right corner, in that corner, or below the lower right one. */
export type ToolSpot = "above" | "inside" | "below";
/** Between a thing and its tools, in screen pixels (board.css, .bd-tools). */
const GAP = 5, INSIDE = 6;

/**
 * Where the tools of a thing cover no words, neither its own nor those above it: the first of the three that is free, or the one
 * that hides the least. `px` is a pixel of the screen in the board's own, and `top` where the paper begins.
 */
export function toolSpot(thing: Box, bar: { w: number; h: number }, words: readonly Box[], px: number, top: number): ToolSpot {
  const right = thing.x + thing.w - bar.w;
  const spots: [ToolSpot, Box][] = [
    ["above", { ...bar, x: right, y: thing.y - GAP * px - bar.h }],
    ["inside", { ...bar, x: right - INSIDE * px, y: thing.y + INSIDE * px }],
    ["below", { ...bar, x: right, y: thing.y + thing.h + GAP * px }],
  ];
  const free = spots.filter(([, at]) => at.y >= top).map(([spot, at]) => ({ spot, hides: words.reduce((n, b) => n + shared(at, b), 0) }));
  return free.reduce((a, b) => (b.hides < a.hides ? b : a)).spot;
}
