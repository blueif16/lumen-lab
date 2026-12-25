// Where things go on a board (docs/design/board.md, "Placement"). Pure: the page and the tests use the same code.
// Everything here is in columns and rows from 1, never in pixels, except the few helpers at the end that say so.
import { HIS_MARGIN } from "./room";
import { BOARD_COLUMNS, COLUMN_PX, ROW_PX, type Place, type Rect } from "./types";

/** A thing that already has its rect. */
export interface Placed { id: string; rect: Rect }

/** How many rows a thing needs: a number, or a function of the width it ends up with (text wraps differently when narrower). */
export type Measure = number | ((w: number) => number);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const whole = (n: number | null | undefined, fallback: number) => (n == null || !Number.isFinite(n) ? fallback : Math.round(n));

/** The last row a rect covers. */
export const bottom = (r: Rect) => r.row + r.h - 1;

/** Whether two rects share at least one cell. */
export const overlaps = (a: Rect, b: Rect) =>
  a.col <= b.col + b.w - 1 && b.col <= a.col + a.w - 1 && a.row <= bottom(b) && b.row <= bottom(a);

/** Top to bottom, and left to right within a row: the way a reader goes. */
export function readingOrder<T extends Placed>(placed: readonly T[]): T[] {
  return [...placed].sort((a, b) => a.rect.row - b.rect.row || a.rect.col - b.rect.col);
}

/** How many rows the board needs for what's on it. 0 when it's empty. */
export const boardRows = (placed: readonly Placed[]) => placed.reduce((n, p) => Math.max(n, bottom(p.rect)), 0);

/** The width a place ends up with: 1 to 12 columns, and for a cell no more than what is left of its row. */
export function placeWidth(place: Place): number {
  const w = clamp(whole(place.w, BOARD_COLUMNS), 1, BOARD_COLUMNS);
  if (place.where !== "cell") return w;
  return Math.min(w, BOARD_COLUMNS - clamp(whole(place.col, 1), 1, BOARD_COLUMNS) + 1);
}

/** Moves a rect down until it overlaps nothing in `placed`. Every row between here and the bottom of a thing it overlaps
 *  would overlap that same thing, so it can jump straight below it. */
export function settle(rect: Rect, placed: readonly Placed[]): Rect {
  let row = rect.row;
  for (;;) {
    const at = { ...rect, row };
    const hit = placed.filter((p) => overlaps(at, p.rect));
    if (!hit.length) return at;
    row = Math.min(...hit.map((p) => bottom(p.rect))) + 1;
  }
}

/** Where a new line starts after `last`: column 1, below everything that shares a row with it. */
function belowLine(last: Rect, placed: readonly Placed[]): number {
  const line = placed.filter((p) => p.rect.row <= bottom(last) && bottom(p.rect) >= last.row);
  return Math.max(bottom(last), ...line.map((p) => bottom(p.rect))) + 1;
}

/**
 * Turns a place as the companion wrote it into a rect on the board.
 * - next: after the last thing in reading order, to its right if it fits on that row, else at column 1 below everything on
 *   that row. On an empty board: the top left.
 * - right: to the right of `of`, on its row. If it doesn't fit there, below `of` instead.
 * - below: under `of`, starting in its column (moved left if it would run off the board).
 * - right and below with an `of` that isn't on the board (or none): like next.
 * - cell: at `col`, `row` (1 when missing); the width is cut to what is left of that row.
 * The height is `measure` (the rows text needs), else `h`, else 1; when both are there, the larger. Then, if the rect would
 * overlap anything, it moves down until it doesn't.
 * `placed` is everything else on the board: leave out the thing being placed itself when it is moved or written again.
 */
export function resolvePlace(place: Place, placed: readonly Placed[], measure?: Measure): Rect {
  const w = placeWidth(place);
  const measured = typeof measure === "function" ? measure(w) : measure;
  const rows = [measured, place.h].filter((n): n is number => n != null && Number.isFinite(n)).map((n) => Math.ceil(n));
  const h = Math.max(1, ...rows);
  const fit = (col: number) => clamp(col, 1, BOARD_COLUMNS - w + 1);

  const after = (target: Rect | undefined): Rect => {
    if (!target) return { col: 1, row: 1, w, h };
    const col = target.col + target.w;
    return col + w - 1 <= BOARD_COLUMNS ? { col, row: target.row, w, h } : { col: 1, row: belowLine(target, placed), w, h };
  };

  let start: Rect;
  const of = place.of == null ? undefined : placed.find((p) => p.id === place.of)?.rect;
  switch (place.where) {
    case "cell":
      start = { col: clamp(whole(place.col, 1), 1, BOARD_COLUMNS), row: Math.max(1, whole(place.row, 1)), w, h };
      break;
    case "below":
      start = of ? { col: fit(of.col), row: bottom(of) + 1, w, h } : after(readingOrder(placed).at(-1)?.rect);
      break;
    case "right":
      if (!of) start = after(readingOrder(placed).at(-1)?.rect);
      else if (of.col + of.w + w - 1 <= BOARD_COLUMNS) start = { col: of.col + of.w, row: of.row, w, h };
      else start = { col: fit(of.col), row: bottom(of) + 1, w, h };
      break;
    default:
      start = after(readingOrder(placed).at(-1)?.rect);
  }
  return settle(start, placed);
}

/**
 * Makes room for a thing that was just made bigger where it is (resized, or its type made bigger): it keeps its place, and
 * everything it now covers moves down, as little as it can, and so does whatever those land on. Things it doesn't reach stay
 * where they are. Returns only the things that moved, with their new rects. `others` must not include `fixed` itself.
 */
export function makeRoom(fixed: Placed, others: readonly Placed[]): Placed[] {
  const settled: Placed[] = [fixed];
  const moved: Placed[] = [];
  for (const p of readingOrder(others)) {
    const rect = settled.some((s) => overlaps(s.rect, p.rect)) ? settle(p.rect, settled) : p.rect;
    if (rect !== p.rect) moved.push({ id: p.id, rect });
    settled.push({ id: p.id, rect });
  }
  return moved;
}

/* ---------- how a board fits the room it has ---------- */

export interface Fit {
  /** How much smaller the board is drawn. Never above 1: on a wide screen the sheet stays its own size, in the middle. */
  scale: number;
  columns: number;
  /** Paper around the columns, in board pixels. */
  left: number; right: number; top: number;
  /** Its things stand one below another (`stack`). */
  stacked: boolean;
}
/** Paper around twelve columns, in board pixels, and the ground on both sides of the sheet, in the screen's (board.css). */
const WIDE = { paper: 64, top: 40, gutter: 24 };
/**
 * Below this scale twelve columns side by side are too small: beside the slide, on a tablet and on a phone. The type in a widget
 * is never under 15 px on the screen, and it is made for a box 40 by 24 of that, 600 by 360 (runtime.js, bestPx). A usual one,
 * 8 columns by 12 rows, is that big at three quarters. In less, its buttons and words take the room of what it is there to show.
 */
const SMALLEST = 0.75;
/** Then its things stand one below another, on fewer columns. All in screen pixels: at the left he stands (room.ts), at the top the tools of the first thing. */
const STACKED = { columns: [6, 8], columnPx: 58, gutter: 10, left: HIS_MARGIN - 10, right: 10, top: 40 };

/** How the board is drawn in a pane of this width. */
export function fitBoard(width: number): Fit {
  const wide = Math.min(1, (width - 2 * WIDE.gutter) / (BOARD_COLUMNS * COLUMN_PX + 2 * WIDE.paper));
  if (wide >= SMALLEST) return { scale: wide, columns: BOARD_COLUMNS, left: WIDE.paper, right: WIDE.paper, top: WIDE.top, stacked: false };
  const room = width - 2 * STACKED.gutter, columns = clamp(Math.floor(room / STACKED.columnPx), STACKED.columns[0], STACKED.columns[1]);
  const scale = clamp((room - STACKED.left - STACKED.right) / (columns * COLUMN_PX), 0.05, 1);
  return { scale, columns, left: STACKED.left / scale, right: STACKED.right / scale, top: STACKED.top / scale, stacked: true };
}

/** Screen pixels between the newest thing and his words under it, what stays free above a thing as tall as the board's part of the screen, and the height of his words when they take one line. */
const AIR = 16, LEAST_ABOVE = 8, ONE_LINE = 64;
const above = (scale: number) => 2 * ROW_PX * scale + 12;
/** How far above the bottom the newest thing ends: clear of his words, which cover `covered` pixels there, and no lower than where they are short. */
const below = (scale: number, covered: number) => Math.max(above(scale), covered + AIR);

/**
 * How far down the board is scrolled to show a thing: all of it, and clear of his words, however high they are. Nothing moves when
 * that is so already. In screen pixels: the thing in what is scrolled, `now` how far that is, `height` how much of it is seen.
 */
export function revealAt(thing: { top: number; bottom: number }, now: number, height: number, scale: number, covered: number): number {
  const low = below(scale, covered);
  // Where it is nearly as tall as the room, all of it counts for more than what stays free above it.
  const high = Math.max(LEAST_ABOVE, Math.min(above(scale), height - low - (thing.bottom - thing.top)));
  return Math.max(0, Math.min(Math.max(now, thing.bottom + low - height), thing.top - high));
}

/** What stays in view above his words when they grow: the newest thing, or on a board opened again, where nothing is new yet, the last
 *  thing on it (`ids`, in their order) if the student is at that. */
export const keptInView = (newest: string | null, ids: string[], inView: (id: string) => boolean): string | null => {
  const last = ids.at(-1);
  return newest ?? (last && inView(last) ? last : null);
};

/** A widget lower than this on the screen can't be used, however little room there is: 18 lines of its smallest type. */
const LEAST_PX = 270;
/** How many rows a widget gets on such a board: the height on the screen that it has on a wide one, as long as all of it can be seen at once over a line of his words. */
export const stackedRows = (h: number, scale: number, height: number) =>
  Math.min(Math.ceil(h / scale), Math.max(Math.floor((height - below(scale, ONE_LINE) - LEAST_ABOVE) / scale / ROW_PX), Math.ceil(LEAST_PX / scale / ROW_PX)));

/* ---------- one below another ---------- */

export interface Shown extends Placed { kind: "write" | "sketch" | "pen" | "widget" }
export interface Stack {
  /** Where each thing is shown. */
  rects: Map<string, Rect>;
  /** Where on the board something belongs that was put on an empty part of the stack. */
  onBoard: (shown: Rect) => Rect;
}
/**
 * The same board where it has little room (`fitBoard`): its things one below another in reading order, `columns` wide in all, so
 * that what is written and what a widget shows stay big enough. Only how they are shown; their rects on the board stay as they are, and he
 * reads those. `rowsOf`: how tall a thing is in the width it gets here. A drawing of the student's own stays as far below what
 * is above it as they drew it, and in its columns.
 */
export function stack(things: readonly Shown[], columns: number, rowsOf: (id: string, w: number) => number): Stack {
  const rects = new Map<string, Rect>();
  // Below each thing: the last row shown so far, and the last row the same things cover on the board.
  const lows = [{ shown: 0, board: 0 }];
  let shown = 0, board = 0;
  for (const { id, rect, kind } of readingOrder(things)) {
    const low = lows[lows.length - 1], w = kind === "write" || kind === "widget" ? columns : Math.min(columns, rect.w), h = rowsOf(id, w);
    if (kind === "pen") {
      const at = { col: Math.min(rect.col, columns - w + 1), row: low.shown + Math.max(rect.row - low.board, rects.size ? 2 : 1), w, h };
      rects.set(id, at);
      shown = Math.max(shown, bottom(at));
      board = Math.max(board, bottom(rect));
      continue;
    }
    // Things that stood side by side get a row between them; a gap he left stays, but never more than one row.
    const gap = !rects.size ? 0 : rect.row <= board ? 1 : Math.min(1, rect.row - board - 1);
    rects.set(id, { col: 1, row: shown + gap + 1, w, h });
    shown += gap + h;
    board = Math.max(board, bottom(rect));
    lows.push({ shown, board });
  }
  return {
    rects,
    onBoard: (r) => { const low = lows.findLast((l) => l.shown < r.row) ?? lows[0]; return { ...r, row: low.board + r.row - low.shown }; },
  };
}

/** The most rows a thing can be tall, as the companion may give it (placeSchema's h). */
export const MAX_THING_ROWS = 40;

/**
 * A rect made `w` columns wide and `h` rows tall from its top left corner, in whole columns and rows: at least one of each, no
 * wider than what is left of its row, and no taller than MAX_THING_ROWS unless `floor` needs it. `floor` is the fewest rows it
 * may have (text: the rows its words need at that width).
 */
export function resizeRect(origin: Rect, w: number, h: number, floor = 1): Rect {
  return {
    ...origin,
    w: clamp(whole(w, origin.w), 1, BOARD_COLUMNS - origin.col + 1),
    h: Math.max(clamp(whole(h, origin.h), 1, MAX_THING_ROWS), Math.ceil(floor)),
  };
}

/* ---------- pixels: the board's own (BOARD_WIDTH_PX wide), before it is scaled to the screen ---------- */

/** A rect in board pixels. */
export const rectPx = (r: Rect) => ({ left: (r.col - 1) * COLUMN_PX, top: (r.row - 1) * ROW_PX, width: r.w * COLUMN_PX, height: r.h * ROW_PX });

/** The rows a height in board pixels takes. Half a pixel of rounding never costs a row. */
export const rowsFor = (px: number) => Math.max(1, Math.ceil((px - 0.5) / ROW_PX));

/** The grid cell nearest to a top left corner in board pixels, for a thing `w` columns wide: it stays on the board. */
export function snap(x: number, y: number, w: number): { col: number; row: number } {
  return { col: clamp(Math.round(x / COLUMN_PX) + 1, 1, BOARD_COLUMNS - clamp(w, 1, BOARD_COLUMNS) + 1), row: Math.max(1, Math.round(y / ROW_PX) + 1) };
}
