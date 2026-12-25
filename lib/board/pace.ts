// How long he takes to put a thing up, so that writing and drawing keep step with his voice (lib/client/board-player.ts plans
// with it, components/board/writeIn.ts and Drawing.tsx carry it out). Pure.
import { placeWidth } from "./place";
import { newSketch, sketchSeconds, wordsSize } from "./sketch";
import { TYPE_SCALE } from "./sizes";
import { COLUMN_PX, type StreamItem, type Thing } from "./types";

/** The size of each kind's type in board pixels (components/board/board.css). */
export const TYPE_PX = { heading: 44, text: 28, note: 24, formula: 34 } as const;
/** Writing: board pixels of line a second, a moment for the hand to go back between lines, and the least and most a text takes. */
export const WRITING = { speed: 560, lineGap: 0.1, least: 0.3, most: 4.2 };
/** A hand can hurry when the sentence is short, down to this share of its own time. */
export const HURRY = 0.4;
/** A widget or a thing taken away fades, a moved thing glides, a mark is one short line: about this long. */
const FADE_S = 0.45;

export function writeSeconds(item: Extract<Thing, { type: "write" }>): number {
  const font = TYPE_PX[item.kind] * TYPE_SCALE[item.size ?? "m"], width = placeWidth(item.place) * COLUMN_PX - 28;
  const text = item.kind === "formula" ? `$${item.text.replace(/\$/g, "")}$` : item.text;
  const all = wordsSize(text, font, Infinity).w, { lines } = wordsSize(text, font, width);
  return Math.min(WRITING.most, Math.max(WRITING.least, all / WRITING.speed + (lines - 1) * WRITING.lineGap));
}

/** About how long it takes to put this up at an easy pace, in seconds. */
export function putUpSeconds(item: StreamItem): number {
  switch (item.type) {
    case "write": return writeSeconds(item);
    case "sketch": return sketchSeconds(newSketch(item));
    // Alone they can't be laid out, because they start from strokes that are there: about what a stroke with its label takes.
    case "draw": return item.strokes.reduce((n, s) => n + 0.75 + Math.min(1, (s.label ?? "").length * 0.035), 0);
    default: return FADE_S;
  }
}
