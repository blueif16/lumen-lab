// Where things go on the stage, in pixels from its top left corner. Pure, so every edge can be tested.
import { CANVAS, type BBox } from "../../lib/types";

export interface Size { w: number; h: number }
export interface Rect extends Size { x: number; y: number }
export type Side = "right" | "left" | "below" | "above";
export interface Placement {
  x: number;
  y: number;
  side: Side;
  /** The card may grow this tall before it has to scroll. */
  maxHeight: number;
  /** False when there was no room beside the selection, so the card had to cover part of it. */
  clear: boolean;
}

/** The slide inside the stage: as large as fits, centred. SlideFrame letterboxes the same way. */
export function fitCanvas(stage: Size): Rect {
  const scale = Math.min(stage.w / CANVAS.width, stage.h / CANVAS.height);
  const w = CANVAS.width * scale;
  const h = CANVAS.height * scale;
  return { x: (stage.w - w) / 2, y: (stage.h - h) / 2, w, h };
}

export const onStage = ([x0, y0, x1, y1]: BBox, slide: Rect): Rect => ({
  x: slide.x + x0 * slide.w,
  y: slide.y + y0 * slide.h,
  w: (x1 - x0) * slide.w,
  h: (y1 - y0) * slide.h,
});

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

const TAB = { h: 20, between: 4, edge: 2 };
const apart = (a: Rect, b: Rect, by: number) =>
  a.x >= b.x + b.w + by || b.x >= a.x + a.w + by || a.y >= b.y + b.h + by || b.y >= a.y + a.h + by;

/**
 * Where each marker's tab goes: in the slide's own margin, level with what it's about. The margin is the one part of a slide
 * known to have no text in it, so a tab there never covers what's being read. Tabs on one spot stack, and never lie on
 * their own selection. Earlier ones are placed first, so a new question doesn't move them.
 */
export function placeTabs(spots: { anchor: Rect; w: number }[], stage: Size): Rect[] {
  const slide = fitCanvas(stage);
  const { h, between, edge } = TAB;
  const placed: Rect[] = [];
  for (const { anchor: a, w } of spots) {
    // Past the slide's edge when the stage has room there, otherwise just inside it.
    const left = Math.max(edge, slide.x - 3 - w);
    const right = Math.min(stage.w - edge - w, slide.x + slide.w + 3);
    const nearRight = slide.x + slide.w - (a.x + a.w) < a.x - slide.x;
    // Level with a line of text, or with the top of something tall.
    const level = clamp(a.h <= h * 2 ? a.y + (a.h - h) / 2 : a.y, edge, stage.h - edge - h);
    const others = spots.map((s) => s.anchor).filter((o) => o !== a);

    const search = (x: number, ok: (r: Rect) => boolean): Rect | null => {
      for (let d = 0; d <= stage.h; d += 2) {
        for (const y of [level + d, level - d]) {
          const r = { x, y, w, h };
          if (y >= edge && y + h <= stage.h - edge && placed.every((p) => apart(r, p, between)) && ok(r)) return r;
        }
      }
      return null;
    };
    const off = (r: Rect) => apart(r, a, 0);
    const clear = (r: Rect) => off(r) && others.every((o) => apart(r, o, 0));
    const sides = nearRight ? [right, left] : [left, right];
    const spot = search(sides[0], clear) ?? search(sides[1], clear) ?? search(sides[0], off) ?? search(sides[1], off);
    // Something as big as the slide leaves no margin. Then the tab has to lie on it.
    placed.push(spot ?? search(sides[0], () => true) ?? { x: sides[0], y: level, w, h });
  }
  return placed;
}

export interface PlaceInput {
  anchor: Rect;
  /** The card as it is now. */
  size: Size;
  stage: Size;
  /** Height to look for when choosing a side, for a card that is going to grow. */
  reserve?: number;
  /** The side it's already on. Kept while it still works, so a growing card doesn't jump. */
  keep?: Side | null;
  gap?: number;
  margin?: number;
}

/** Beside the selection, on the first side with room. Always fully inside the stage. */
export function placeCard({ anchor, size, stage, reserve = size.h, keep = null, gap = 14, margin = 12 }: PlaceInput): Placement {
  const right = anchor.x + anchor.w;
  const bottom = anchor.y + anchor.h;
  const inner = { w: stage.w - margin * 2, h: stage.h - margin * 2 };
  const room: Record<Side, number> = {
    right: stage.w - margin - (right + gap),
    left: anchor.x - gap - margin,
    below: stage.h - margin - (bottom + gap),
    above: anchor.y - gap - margin,
  };
  const want = Math.min(Math.max(reserve, size.h), inner.h);
  const need: Record<Side, number> = { right: size.w, left: size.w, below: want, above: want };
  // A card that has outgrown its side scrolls there. Only a side with no usable room is given up.
  const minimum: Record<Side, number> = { right: size.w, left: size.w, below: Math.min(want, 160), above: Math.min(want, 160) };

  const sides: Side[] = ["right", "left", "below", "above"];
  const kept = keep && room[keep] >= minimum[keep] ? keep : null;
  const fits = kept ?? sides.find((s) => room[s] >= need[s]) ?? null;
  const side = fits ?? sides.reduce((best, s) => (room[s] / need[s] > room[best] / need[best] ? s : best));

  const upDown = side === "below" || side === "above";
  const maxHeight = fits && upDown ? Math.min(room[side], inner.h) : inner.h;
  const h = Math.min(size.h, maxHeight);
  const x = side === "right" ? right + gap : side === "left" ? anchor.x - gap - size.w : anchor.x;
  const y = side === "below" ? bottom + gap : side === "above" ? anchor.y - gap - h : anchor.y;
  return {
    x: clamp(x, margin, stage.w - margin - size.w),
    y: clamp(y, margin, stage.h - margin - h),
    side, maxHeight, clear: fits !== null,
  };
}
