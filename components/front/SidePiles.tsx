"use client";
// The two sides of the course pages (docs/design/courses.md): shapes fall into the margins beside the page and pile up on the
// window's floor. They stay there while the page scrolls past, and every scroll shakes them a little. As on the front page
// they roll away from the pointer, and a click on an empty spot beside the page drops one more (pile.ts). They carry no
// content, and a window without room at its sides has none.
import { useEffect, useRef } from "react";
import Matter from "matter-js";
import { grad, Look, type Kind } from "./Look";
import { answer as answerTo, bodyFor, clock, drawItems, newEngine, seeded, type Item } from "./pile";
import "./front.css";
import "./courses.css";

const you = "var(--color-you)", him = "var(--color-companion)", answer = "var(--color-answer)", slide = "var(--color-slide)";

interface Piece { kind: Kind; fill: string; w: number; h?: number }
/** In the order they fall, so the first lie at the bottom. No kind or colour twice in a row; the widest is WIDEST. */
const WIDEST = 1.5;
const LEFT: Piece[] = [
  { kind: "pill", fill: grad(you, him), w: 1.5, h: 0.72 }, { kind: "square", fill: answer, w: 0.9 }, { kind: "circle", fill: you, w: 0.95 }, { kind: "dome", fill: slide, w: 1.4, h: 0.7 },
  { kind: "ring", fill: him, w: 0.85 }, { kind: "stand", fill: grad(answer, slide), w: 0.6, h: 1.3 }, { kind: "clover", fill: you, w: 0.9 }, { kind: "circle", fill: him, w: 0.6 },
  { kind: "pill", fill: grad(slide, you), w: 1.4, h: 0.62 }, { kind: "square", fill: him, w: 0.7 }, { kind: "dome", fill: answer, w: 1.3, h: 0.65 }, { kind: "ring", fill: slide, w: 0.75 },
];
const RIGHT: Piece[] = [
  { kind: "dome", fill: him, w: 1.5, h: 0.75 }, { kind: "circle", fill: slide, w: 0.95 }, { kind: "pill", fill: grad(answer, him), w: 1.45, h: 0.68 }, { kind: "square", fill: you, w: 0.85 },
  { kind: "clover", fill: answer, w: 0.9 }, { kind: "ring", fill: you, w: 0.8 }, { kind: "stand", fill: grad(him, you), w: 0.62, h: 1.25 }, { kind: "circle", fill: answer, w: 0.65 },
  { kind: "square", fill: slide, w: 0.75 }, { kind: "pill", fill: grad(you, slide), w: 1.35, h: 0.6 }, { kind: "ring", fill: him, w: 0.85 }, { kind: "dome", fill: you, w: 1.2, h: 0.6 },
];
/** A wide window takes the list twice. */
const SETS = [[...LEFT, ...RIGHT], [...RIGHT, ...LEFT]];
const SPARE: Piece[] = [
  { kind: "circle", fill: you, w: 0.7 }, { kind: "clover", fill: him, w: 0.8 }, { kind: "square", fill: slide, w: 0.65 }, { kind: "ring", fill: answer, w: 0.7 },
  { kind: "dome", fill: him, w: 1.1, h: 0.55 }, { kind: "pill", fill: grad(you, answer), w: 1.2, h: 0.55 },
];
/** How much of its box each kind fills, and how much of a side the pile takes. */
const AREA: Record<Kind, number> = { circle: 0.79, pill: 0.9, stand: 0.9, square: 0.95, ring: 0.79, dome: 0.79, clover: 0.8 };
const FILL = 0.36, GAP = 14;

export function SidePiles() {
  const layer = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const spares = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const box = layer.current, page = box?.parentElement?.querySelector<HTMLElement>(".c-page");
    if (!box || !page) return;
    let undo = () => {};

    const build = (fall: boolean) => {
      undo(); undo = () => {};
      for (const el of els.current) if (el) el.style.display = "none";
      if (getComputedStyle(box).display === "none") return;
      const W = box.clientWidth, H = box.clientHeight, at = page.getBoundingClientRect(), pad = parseFloat(getComputedStyle(page).paddingLeft);
      const room = at.left + pad - GAP;
      if (room < 60) return;
      const u = Math.min(112, (room - 8) / WIDEST);

      const { Bodies, Body, Composite, Engine } = Matter;
      const engine = newEngine(), items: Item[] = [], random = seeded(7);
      const wall = (x: number, y: number, w: number, h: number) => Bodies.rectangle(x, y, w, h, { isStatic: true, friction: 0.8 });
      Composite.add(engine.world, [
        wall(W / 2, H + 40, W * 2, 80), wall(-40, -H * 2, 80, H * 8), wall(W + 40, -H * 2, 80, H * 8),
        wall(room + 40, -H * 2, 80, H * 8), wall(W - room - 40, -H * 2, 80, H * 8),
      ]);
      SETS.forEach((set, side) => {
        let taken = 0, y = -u;
        for (const [i, p] of set.entries()) {
          if (taken > room * H * FILL) break;
          const el = els.current[side * set.length + i];
          if (!el) continue;
          const w = p.w * u, h = (p.h ?? p.w) * u, half = Math.min(room / 2, Math.max(w, h) / 2 + 2);
          const x = half + random() * (room - 2 * half);
          const made = bodyFor(p.kind, side ? W - x : x, y, w, h, (random() - 0.5) * 0.7);
          Body.setVelocity(made.body, { x: 0, y: 6 });
          el.style.display = "";
          items.push({ ...made, w, h, el });
          taken += w * h * AREA[p.kind];
          // Where there's room for several side by side, they fall closer together.
          y -= Math.max(w, h) * Math.min(1.1, (WIDEST * u * 1.4) / room);
        }
      });
      Composite.add(engine.world, items.map((i) => i.body));
      const draw = () => drawItems(items);
      const time = clock(engine, draw);
      if (fall) time.wake(); else for (let i = 0; i < 600; i++) Engine.update(engine, 1000 / 60);
      draw();
      const off = answerTo({
        layer: box, engine, items, wake: time.wake, size: u, scroll: true,
        spare: SPARE.flatMap((x, i) => { const el = spares.current[i]; return el ? [{ el, kind: x.kind, w: x.w, h: x.h ?? x.w }] : []; }),
        room: (x) => x < room || x > W - room,
      });
      undo = () => { time.stop(); off(); };
    };

    build(true);
    // A window of another size: they stand where they'd have come to rest in it.
    let size = `${box.clientWidth}x${box.clientHeight}`, wait: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      const now = `${box.clientWidth}x${box.clientHeight}`;
      if (now === size) return;
      size = now;
      clearTimeout(wait); wait = setTimeout(() => build(false), 200);
    });
    ro.observe(box);
    return () => { clearTimeout(wait); ro.disconnect(); undo(); };
  }, []);

  return (
    <div ref={layer} aria-hidden className="c-sides">
      {SETS.flat().map((p, i) => <div key={i} ref={(el) => { els.current[i] = el; }} className="f-piece" style={{ display: "none" }}><Look p={p} /></div>)}
      {SPARE.map((p, i) => <div key={i} ref={(el) => { spares.current[i] = el; }} className="f-piece" style={{ display: "none" }}><Look p={p} /></div>)}
    </div>
  );
}
