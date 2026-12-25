// How the front page's pile falls (Shapes.tsx draws it). Only sizes go in and bodies come out, so it can be tried at every window
// size without a page (tests/explore/pile.test.ts). The drop is seeded, so the pile comes to rest the same way on every visit.
import Matter from "matter-js";
import { grad, type Kind } from "./Look";
import { bodyFor, newEngine, seeded, SOFT, type Item } from "./pile";

const { Bodies, Body, Composite, Events } = Matter;

export type Where = "left" | "right" | "mid";
/** Sizes are in units of u. */
export interface Piece { kind: Kind; w: number; h?: number; fill: string; where: Where }

export const you = "var(--color-you)", him = "var(--color-companion)", answer = "var(--color-answer)", slide = "var(--color-slide)";
const COLOURS = [you, him, answer, slide];

const SIDE: Omit<Piece, "where">[][] = [
  [
    { kind: "pill", w: 2.6, h: 1, fill: grad(you, him) },
    { kind: "circle", w: 1, fill: him },
    { kind: "dome", w: 1.8, h: 0.9, fill: answer },
    { kind: "square", w: 1, fill: slide },
    { kind: "ring", w: 0.9, fill: you },
    { kind: "stand", w: 0.7, h: 1.6, fill: grad(him, answer) },
    { kind: "clover", w: 1, fill: him },
    { kind: "circle", w: 0.7, fill: answer },
    { kind: "pill", w: 2.1, h: 0.85, fill: grad(slide, you) },
    { kind: "circle", w: 0.55, fill: you },
    { kind: "square", w: 0.75, fill: answer },
    { kind: "dome", w: 1.2, h: 0.6, fill: slide },
  ],
  [
    { kind: "pill", w: 2.6, h: 1, fill: grad(answer, slide) },
    { kind: "circle", w: 1, fill: you },
    { kind: "square", w: 0.9, fill: answer },
    { kind: "dome", w: 1.7, h: 0.85, fill: him },
    { kind: "ring", w: 1, fill: him },
    { kind: "clover", w: 0.9, fill: slide },
    { kind: "stand", w: 0.65, h: 1.5, fill: grad(you, him) },
    { kind: "circle", w: 0.75, fill: slide },
    { kind: "pill", w: 2.1, h: 0.85, fill: grad(him, answer) },
    { kind: "circle", w: 0.55, fill: answer },
    { kind: "ring", w: 0.7, fill: slide },
    { kind: "square", w: 0.7, fill: you },
  ],
];

// Under the demo: their kinds and colours are fixed here, never the same as the piece before, and only some pills; their
// sizes follow the room there at build time, and the ones that don't fit are hidden.
const BED = 34;
const BAG: Kind[] = ["circle", "pill", "square", "ring", "dome", "clover", "stand", "circle", "square", "dome", "ring"];
const UNDER: Omit<Piece, "where">[] = (() => {
  const rand = seeded(1129);
  const out: Omit<Piece, "where">[] = [];
  let kind: Kind | null = null, colour = "";
  const long = (k: Kind | null) => k === "pill" || k === "stand" || k === "dome";
  for (let i = 0; i < BED; i++) {
    let next: Kind;
    do next = BAG[Math.floor(rand() * BAG.length)]; while (next === kind || (long(next) && long(kind)));
    let c: string;
    do c = COLOURS[Math.floor(rand() * COLOURS.length)]; while (c === colour);
    const to = COLOURS.filter((x) => x !== c)[Math.floor(rand() * 3)];
    out.push({ kind: next, w: 1, fill: long(next) && rand() < 0.5 ? grad(c, to) : c });
    kind = next; colour = c;
  }
  return out;
})();

/** Every piece of the pile, in the order they're drawn. */
export const ALL: Piece[] = [
  ...SIDE[0].map((p) => ({ ...p, where: "left" as const })),
  ...SIDE[1].map((p) => ({ ...p, where: "right" as const })),
  ...UNDER.map((p) => ({ ...p, where: "mid" as const })),
];

/** How much of its box each kind fills, to size the pile to its room. */
const FILLS: Record<Kind, number> = { circle: 0.79, ring: 0.79, pill: 0.9, stand: 0.9, square: 0.95, dome: 0.79, clover: 0.9 };
const UNITS = SIDE.map((side) => side.reduce((sum, p) => sum + p.w * (p.h ?? p.w) * FILLS[p.kind], 0));
/** The share of the room beside the demo the pile fills. */
const FILL = 0.58;
/** The most a button leans, in radians (5 degrees): enough to see that it fell there, and its words still read like any others. */
export const LEAN = 0.087;

export interface Box { x: number; y: number; w: number; h: number }
/** The first view as it's laid out: its width, its floor, the demo and the buttons under it. */
export interface Room { W: number; floor: number; demo: Box; buttons: Box[] }

/** The pile in this room, about to fall: a body for each of ALL (null: there's no room for that one), and the buttons' own. */
export function dropPile({ W, floor, demo, buttons: btns }: Room) {
  const btnBottom = Math.max(...btns.map((b) => b.y + b.h));
  const gap = 10;
  const room = { w: demo.x - 2 * gap, h: floor };
  // The pieces fill about FILL of the room beside the demo, and the widest (2.6 u) still fits across it.
  const u = Math.max(30, Math.min(130, room.w / 2.75, Math.sqrt((FILL * room.w * room.h) / Math.max(...UNITS))));
  const engine = newEngine();
  const still = { isStatic: true, friction: 0.8 };
  Composite.add(engine.world, [
    Bodies.rectangle(W / 2, floor + 40, W * 3, 80, still),
    Bodies.rectangle(-40, floor / 2 - 600, 80, floor + 1400, still),
    Bodies.rectangle(W + 40, floor / 2 - 600, 80, floor + 1400, still),
    Bodies.rectangle(demo.x + demo.w / 2, demo.y + demo.h / 2, demo.w, demo.h, still),
  ]);
  const rand = seeded(20261220);
  // Under the demo, in rows from the floor up: a bed under the demo and the buttons, which are wider than a small demo, then
  // the room beside the buttons. Each piece takes its own size, never close to its neighbour's, the gaps vary, and each drops a little into
  // its place, so the buttons land on an uneven bed and lean.
  const slots: { x: number; y: number; w: number; h: number; angle: number }[] = [];
  const pool = ALL.map((p, i) => ({ p, i })).filter(({ p }) => p.where === "mid");
  let next = 0;
  // `even`: the row right under the buttons keeps its heights close, so they lean only a little.
  const row = (x0: number, x1: number, bottom: number, rowH: number, even = false) => {
    if (rowH < 22 || x1 - x0 < rowH * 0.6) return;
    const placed: { k: number; w: number; h: number; space: number }[] = [];
    let used = 0, last = 0;
    while (next < pool.length) {
      const kind = pool[next].p.kind;
      let h = rowH * (even ? 0.86 + rand() * 0.14 : 0.5 + rand() * 0.5);
      if (!even && Math.abs(h - last) < rowH * 0.15) h = last > rowH * 0.72 ? last - rowH * 0.25 : last + rowH * 0.2;
      let w = h;
      if (kind === "pill") w = h * (1.4 + rand() * 0.9);
      else if (kind === "stand") { h = rowH * (0.9 + rand() * 0.1); w = h * (0.48 + rand() * 0.12); }
      else if (kind === "dome") { h = even ? h : rowH * (0.45 + rand() * 0.3); w = 2 * h; }
      else if (kind === "square") w = h * (0.85 + rand() * 0.35);
      const space = placed.length ? gap * (0.2 + rand() * 1.6) : 0;
      if (used + space + w > x1 - x0) break;
      used += space + w; last = h;
      placed.push({ k: next++, w, h, space });
    }
    if (!placed.length) return;
    // What is left over goes into the gaps unevenly, as things that fell would leave it. Not under the buttons: an end would
    // sink into the one big gap.
    const left = x1 - x0 - used, shares = placed.map(() => (even ? 1 : rand())), total = shares.reduce((a, b) => a + b, 0) || 1;
    let x = x0;
    placed.forEach((q, j) => {
      x += q.space + (left * shares[j]) / total;
      const lift = even ? 0 : rand() * (rowH - q.h);
      slots[q.k] = { x: x + q.w / 2, y: bottom - q.h / 2 - 1 - lift, w: q.w, h: q.h, angle: (rand() - 0.5) * 0.3 };
      x += q.w;
    });
  };
  const lo = Math.min(...btns.map((b) => b.x)), hi = Math.max(...btns.map((b) => b.x + b.w));
  const strip = floor - btnBottom;
  const rows = Math.max(1, Math.round(strip / (0.85 * u)));
  for (let r = 0; r < rows; r++) row(Math.min(demo.x, lo) - gap, Math.max(demo.x + demo.w, hi) + gap, floor - (r * strip) / rows, strip / rows, r === rows - 1);
  const beside = btnBottom - (demo.y + demo.h) - 6;
  row(demo.x, lo - gap, btnBottom, beside);
  row(hi + gap, demo.x + demo.w, btnBottom, beside);

  const count = { left: 0, right: 0 };
  const pieces: (Item | null)[] = ALL.map((p, i) => {
    if (p.where === "mid") {
      const slot = slots[pool.findIndex((q) => q.i === i)];
      return slot ? { ...bodyFor(p.kind, slot.x, slot.y, slot.w, slot.h, slot.angle), w: slot.w, h: slot.h, el: null } : null;
    }
    const size = 0.85 + rand() * 0.3;
    const w = p.w * u * size, h = (p.h ?? p.w) * u * size;
    const span = p.where === "left" ? [gap + w / 2, demo.x - gap - w / 2] : [demo.x + demo.w + gap + w / 2, W - gap - w / 2];
    const x = span[1] > span[0] ? span[0] + rand() * (span[1] - span[0]) : (span[0] + span[1]) / 2;
    const y = -140 - count[p.where]++ * 1.6 * u;
    const made = bodyFor(p.kind, x, y, w, h, (rand() - 0.5) * 0.9);
    Body.setVelocity(made.body, { x: 0, y: 2 + rand() * 2 });
    return { ...made, w, h, el: null };
  });

  // The buttons: the same family, dropped a little from where they are laid out onto the bed, where they lean as it lets them.
  const keys = btns.map((b, i) => {
    const body = Bodies.rectangle(b.x + b.w / 2, b.y + b.h / 2 - 12, b.w, b.h, { ...SOFT, angle: (i ? 1 : -1) * 0.04, chamfer: { radius: b.h / 2 } });
    return { body, at: { x: b.x + b.w / 2, y: b.y + b.h / 2 } };
  });
  Composite.add(engine.world, [...pieces.flatMap((p) => p?.body ?? []), ...keys.map((k) => k.body)]);
  // How the pieces under them roll is chance, so how far a button leans isn't left to it.
  Events.on(engine, "afterUpdate", () => {
    for (const { body } of keys) {
      if (Math.abs(body.angle) <= LEAN) continue;
      Body.setAngle(body, Math.sign(body.angle) * LEAN);
      Body.setAngularVelocity(body, 0);
    }
  });
  return { engine, u, pieces, keys };
}
