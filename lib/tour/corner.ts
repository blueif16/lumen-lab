// Which corner of the stage the tour's card sits in. It never covers what he's talking about (docs/design/tour.md, "It never
// covers what he's talking about"). Pure: rectangles in, a corner out.

export interface Box { x: number; y: number; w: number; h: number }
export type Corner = "bottomLeft" | "topLeft" | "topRight" | "bottomRight";
/** Tried in this order: the bottom left is where the eye goes last on a slide, and the furthest from his toolbar buttons. */
export const CORNERS: Corner[] = ["bottomLeft", "topLeft", "topRight", "bottomRight"];

/** What's on the stage that the card should leave free. `aim`: what he points at, which it covers only when nothing else will do. */
export interface Thing extends Box { aim?: boolean }

const GAP = 16;

export function cornerBox(corner: Corner, stage: { w: number; h: number }, card: { w: number; h: number }): Box {
  const x = corner.endsWith("Left") ? GAP : stage.w - card.w - GAP;
  const y = corner.startsWith("top") ? GAP : stage.h - card.h - GAP;
  return { x, y, w: card.w, h: card.h };
}

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * The corner to use. It stays where it is while its place is free, takes the first free one otherwise, and when every corner
 * touches something, the one that covers least, keeping clear of what he points at whenever any corner can.
 */
export function pickCorner(stage: { w: number; h: number }, card: { w: number; h: number }, things: Thing[], current: Corner | null): Corner {
  const cost = (c: Corner) => {
    const box = cornerBox(c, stage, card);
    let aim = 0;
    let other = 0;
    for (const t of things) {
      const o = overlap(box, t);
      if (t.aim) aim += o;
      else other += o;
    }
    return { aim, other };
  };
  const costs = new Map(CORNERS.map((c) => [c, cost(c)]));
  const isFree = (c: Corner) => costs.get(c)!.aim === 0 && costs.get(c)!.other === 0;
  if (current && isFree(current)) return current;
  const free = CORNERS.find(isFree);
  if (free) return free;
  const clearOfAim = CORNERS.filter((c) => costs.get(c)!.aim === 0);
  const pool = clearOfAim.length ? clearOfAim : CORNERS;
  return pool.reduce((best, c) => {
    const a = costs.get(c)!;
    const b = costs.get(best)!;
    return a.aim + a.other < b.aim + b.other ? c : best;
  });
}
