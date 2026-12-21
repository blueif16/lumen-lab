"use client";
// The shapes beside the demo, as a pile (docs/design/front.md; the user's reference: shapes that "observe a physical law").
// A small physics simulation (matter-js) drops simple shapes on each side of the demo, and they come to rest on the floor of
// the first view, on the demo's frame and on each other: pills, circles, rounded squares, rings and clovers, flat or with a
// gradient from one meaning colour into the next (docs/UI.md). The two buttons under the demo are pieces of the same pile:
// they drop a little where they are laid out and rest on the same floor, and the gaps beside them under the demo are filled
// with small pieces, so everything sits on something. The drop is seeded, so the pile comes to rest the same way on every
// visit. The shapes carry no content.
//
// How big the pieces are follows the room beside the demo, so the pile fills about the same share of it on every screen.
// With reduced motion the simulation runs to its end at once and the pile just stands there.
import { useEffect, useRef } from "react";
import Matter from "matter-js";

type Kind = "circle" | "pill" | "square" | "ring" | "clover";
type Where = "left" | "right" | "mid";
/** Sizes are in units of u. */
interface Piece { kind: Kind; w: number; h?: number; fill: string; where: Where }

const you = "var(--color-you)", him = "var(--color-companion)", answer = "var(--color-answer)", slide = "var(--color-slide)";
const grad = (a: string, b: string) => `linear-gradient(90deg in oklab, ${a}, ${b})`;

const SIDE: Omit<Piece, "where">[][] = [
  [
    { kind: "pill", w: 2.6, h: 1, fill: grad(you, him) },
    { kind: "circle", w: 1, fill: him },
    { kind: "pill", w: 1.9, h: 0.8, fill: answer },
    { kind: "square", w: 1, fill: slide },
    { kind: "ring", w: 0.9, fill: you },
    { kind: "pill", w: 1.6, h: 0.7, fill: grad(him, answer) },
    { kind: "clover", w: 1, fill: him },
    { kind: "circle", w: 0.7, fill: answer },
    { kind: "pill", w: 2.1, h: 0.85, fill: grad(slide, you) },
    { kind: "circle", w: 0.55, fill: you },
    { kind: "square", w: 0.75, fill: answer },
    { kind: "pill", w: 1.3, h: 0.6, fill: slide },
  ],
  [
    { kind: "pill", w: 2.6, h: 1, fill: grad(answer, slide) },
    { kind: "circle", w: 1, fill: you },
    { kind: "square", w: 0.9, fill: answer },
    { kind: "pill", w: 1.8, h: 0.8, fill: him },
    { kind: "ring", w: 1, fill: him },
    { kind: "clover", w: 0.9, fill: slide },
    { kind: "pill", w: 1.5, h: 0.7, fill: grad(you, him) },
    { kind: "circle", w: 0.75, fill: slide },
    { kind: "pill", w: 2.1, h: 0.85, fill: grad(him, answer) },
    { kind: "circle", w: 0.55, fill: answer },
    { kind: "ring", w: 0.7, fill: slide },
    { kind: "pill", w: 1.3, h: 0.6, fill: you },
  ],
];
// Under the demo: a bed of pieces under the buttons and pieces beside them, so the buttons rest on shapes. Their kinds and
// colours are fixed here; their sizes follow the room there at build time, and the ones that don't fit are hidden.
const BED = 30;
const KINDS: Kind[] = ["pill", "circle", "pill", "square", "pill", "ring", "circle", "pill", "clover", "pill"];
const FILLS_UNDER = [grad(you, him), answer, slide, grad(him, answer), you, him, grad(slide, you), answer, grad(answer, slide), slide, him, you];
const UNDER: Omit<Piece, "where">[] = Array.from({ length: BED }, (_, i) => {
  const kind = KINDS[(i * 7) % KINDS.length];
  return { kind, w: 1, fill: FILLS_UNDER[(i * 5) % FILLS_UNDER.length] };
});
const ALL: Piece[] = [
  ...SIDE[0].map((p) => ({ ...p, where: "left" as const })),
  ...SIDE[1].map((p) => ({ ...p, where: "right" as const })),
  ...UNDER.map((p) => ({ ...p, where: "mid" as const })),
];
/** How much of its box each kind fills, to size the pile to its room. */
const FILLS: Record<Kind, number> = { circle: 0.79, ring: 0.79, pill: 0.9, square: 0.95, clover: 0.9 };
const UNITS = SIDE.map((side) => side.reduce((sum, p) => sum + p.w * (p.h ?? p.w) * FILLS[p.kind], 0));
/** The share of the room beside the demo the pile fills. */
const FILL = 0.58;

/** A small seeded random, so the pile is the same on every visit. */
function seeded(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const flat = (fill: string) => fill.match(/var\(--[a-z-]+\)/)?.[0] ?? fill;

function Look({ p }: { p: Piece }) {
  if (p.kind === "clover") {
    return (
      // An SVG fill takes one colour, so a clover given a gradient takes its first colour.
      <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden style={{ color: flat(p.fill), display: "block" }}>
        <g fill="currentColor"><circle cx="28" cy="28" r="28" /><circle cx="72" cy="28" r="28" /><circle cx="28" cy="72" r="28" /><circle cx="72" cy="72" r="28" /><rect x="22" y="22" width="56" height="56" /></g>
      </svg>
    );
  }
  // A ring is a disc with its middle cut out, so its thickness follows its size.
  return <span className="f-prim-body" data-kind={p.kind} style={{ background: p.kind === "ring" ? `radial-gradient(closest-side, transparent 60%, ${p.fill} 61%)` : p.fill }} />;
}

export function Shapes() {
  const scope = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const layer = scope.current;
    const section = layer?.parentElement;
    if (!layer || !section) return;
    const buttons = [...section.querySelectorAll<HTMLElement>('[data-front="tutorial"], [data-front="video"]')];
    let frame = 0, alive = true;

    const build = (animate: boolean) => {
      cancelAnimationFrame(frame);
      for (const b of buttons) b.style.transform = "";
      if (getComputedStyle(layer).display === "none") return; // no pile on narrow screens; the buttons stay as laid out
      const box = section.getBoundingClientRect();
      const rel = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.left - box.left, y: b.top - box.top, w: b.width, h: b.height }; };
      const W = box.width;
      const demoEl = section.querySelector('[data-front="demo"]');
      if (!demoEl || buttons.length === 0) return;
      const demo = rel(demoEl);
      const btns = buttons.map(rel);
      const floor = box.height;
      const btnBottom = Math.max(...btns.map((b) => b.y + b.h));
      const gap = 10;
      const room = { w: demo.x - 2 * gap, h: floor };
      // The pieces fill about FILL of the room beside the demo, and the widest (2.6 u) still fits across it.
      const u = Math.max(30, Math.min(130, room.w / 2.75, Math.sqrt((FILL * room.w * room.h) / Math.max(...UNITS))));

      const { Engine, Bodies, Composite, Body } = Matter;
      const engine = Engine.create({ enableSleeping: true, gravity: { x: 0, y: 1, scale: 0.0016 } });
      const still = { isStatic: true, friction: 0.8 };
      Composite.add(engine.world, [
        Bodies.rectangle(W / 2, floor + 40, W * 3, 80, still),
        Bodies.rectangle(-40, floor / 2 - 600, 80, floor + 1400, still),
        Bodies.rectangle(W + 40, floor / 2 - 600, 80, floor + 1400, still),
        Bodies.rectangle(demo.x + demo.w / 2, demo.y + demo.h / 2, demo.w, demo.h, still),
      ]);
      const rand = seeded(20261220);
      const soft = { friction: 0.6, frictionStatic: 0.9, restitution: 0.1 };
      const shape = (p: Piece, x: number, y: number, w: number, h: number, angle: number) =>
        p.kind === "pill" ? Bodies.rectangle(x, y, w, h, { ...soft, angle, chamfer: { radius: h / 2 } })
        : p.kind === "square" ? Bodies.rectangle(x, y, w, h, { ...soft, angle, chamfer: { radius: Math.min(w, h) * 0.24 } })
        : Bodies.circle(x, y, (p.kind === "clover" ? 0.47 : 0.5) * w, { ...soft, angle });

      // Under the demo, in rows laid from the floor up: the bed under the buttons across the demo's width, then the room
      // beside the buttons. In each row the pieces are of uneven height, and the pills stretch to close the row, so the
      // buttons land on an uneven bed and lean a little.
      const slots: { x: number; y: number; w: number; h: number }[] = [];
      const pool = ALL.map((p, i) => ({ p, i })).filter(({ p }) => p.where === "mid");
      let next = 0;
      const row = (x0: number, x1: number, bottom: number, rowH: number) => {
        if (rowH < 22 || x1 - x0 < rowH * 0.8) return;
        const placed: { k: number; w: number; h: number }[] = [];
        let used = 0;
        while (next < pool.length) {
          const p = pool[next].p;
          const h = rowH * (0.74 + rand() * 0.26);
          const w = p.kind === "pill" ? h * (1.5 + rand() * 1.4) : p.kind === "square" ? h * (1 + rand() * 0.25) : h;
          if (used + w + (placed.length ? gap * 0.6 : 0) > x1 - x0) break;
          used += w + (placed.length ? gap * 0.6 : 0);
          placed.push({ k: next++, w, h });
        }
        if (!placed.length) return;
        const pills = placed.filter((q) => pool[q.k].p.kind === "pill");
        const left = x1 - x0 - used;
        if (pills.length) for (const q of pills) q.w += left / pills.length;
        let x = x0 + (pills.length ? 0 : left / 2);
        for (const q of placed) { slots[q.k] = { x: x + q.w / 2, y: bottom - q.h / 2 - 1, w: q.w, h: q.h }; x += q.w + gap * 0.6; }
      };
      const lo = Math.min(...btns.map((b) => b.x)), hi = Math.max(...btns.map((b) => b.x + b.w));
      const strip = floor - btnBottom;
      const rows = Math.max(1, Math.round(strip / (0.85 * u)));
      for (let r = 0; r < rows; r++) row(demo.x - gap, demo.x + demo.w + gap, floor - (r * strip) / rows, strip / rows);
      const beside = btnBottom - (demo.y + demo.h) - 6;
      row(demo.x, lo - gap, btnBottom, beside);
      row(hi + gap, demo.x + demo.w, btnBottom, beside);

      const count = { left: 0, right: 0 };
      const pieces = ALL.map((p, i) => {
        const el = els.current[i];
        if (p.where === "mid") {
          const slot = slots[pool.findIndex((q) => q.i === i)];
          if (!slot) { if (el) el.style.display = "none"; return null; }
          if (el) el.style.display = "";
          return { body: shape(p, slot.x, slot.y, slot.w, slot.h, (rand() - 0.5) * 0.12), w: slot.w, h: slot.h, el };
        }
        const size = 0.85 + rand() * 0.3;
        const w = p.w * u * size, h = (p.h ?? p.w) * u * size;
        const span = p.where === "left" ? [gap + w / 2, demo.x - gap - w / 2] : [demo.x + demo.w + gap + w / 2, W - gap - w / 2];
        const x = span[1] > span[0] ? span[0] + rand() * (span[1] - span[0]) : (span[0] + span[1]) / 2;
        const y = -140 - count[p.where]++ * 1.45 * u;
        const body = shape(p, x, y, w, h, (rand() - 0.5) * 0.9);
        Body.setVelocity(body, { x: 0, y: 2 + rand() * 2 });
        return { body, w, h, el };
      }).filter((p) => p !== null);

      // The buttons: the same family, dropped a little from where they are laid out.
      const keys = btns.map((b, i) => {
        const body = Bodies.rectangle(b.x + b.w / 2, b.y + b.h / 2 - 12, b.w, b.h, { ...soft, angle: (i ? 1 : -1) * 0.04, chamfer: { radius: b.h / 2 } });
        return { body, at: { x: b.x + b.w / 2, y: b.y + b.h / 2 }, el: buttons[i] };
      });
      Composite.add(engine.world, [...pieces.map((p) => p.body), ...keys.map((k) => k.body)]);

      const draw = () => {
        for (const { body, w, h, el } of pieces) {
          if (el) { el.style.width = `${w}px`; el.style.height = `${h}px`; el.style.transform = `translate(${body.position.x - w / 2}px, ${body.position.y - h / 2}px) rotate(${body.angle}rad)`; }
        }
        for (const { body, at, el } of keys) el.style.transform = `translate(${body.position.x - at.x}px, ${body.position.y - at.y}px) rotate(${body.angle}rad)`;
        layer.dataset.ready = "";
      };
      if (!animate) { for (let i = 0; i < 900; i++) Engine.update(engine, 1000 / 60); draw(); return; }
      const t0 = performance.now();
      const tick = () => {
        if (!alive) return;
        Engine.update(engine, 1000 / 60);
        draw();
        const done = [...pieces, ...keys].every(({ body }) => body.isSleeping) || performance.now() - t0 > 9000;
        if (!done) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Once the demo has its size, the pile falls. A new width builds it again, settled at once.
    const start = setTimeout(() => build(!calm), 350);
    let last = section.getBoundingClientRect().width, wait: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      const width = section.getBoundingClientRect().width;
      if (Math.abs(width - last) < 2) return;
      last = width;
      clearTimeout(wait);
      wait = setTimeout(() => build(false), 200);
    });
    ro.observe(section);
    return () => {
      alive = false; clearTimeout(start); clearTimeout(wait); cancelAnimationFrame(frame); ro.disconnect();
      for (const b of buttons) b.style.transform = "";
    };
  }, []);

  return (
    <div ref={scope} className="f-pile" aria-hidden data-front="shapes">
      {ALL.map((p, i) => (
        <div key={i} ref={(el) => { els.current[i] = el; }} className="f-piece" data-where={p.where}><Look p={p} /></div>
      ))}
    </div>
  );
}
