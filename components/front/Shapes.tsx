"use client";
// The shapes beside the demo, as a pile (docs/design/front.md; the user's reference: shapes that "observe a physical law").
// A small physics simulation (matter-js) drops simple shapes on each side of the demo, and they come to rest on the floor of
// the first view, on the demo's frame, on the buttons and on each other: pills, circles, rounded squares, rings and a
// clover, flat or with a gradient from one meaning colour into the next (docs/UI.md). The drop is seeded, so the pile comes
// to rest the same way on every visit. They carry no content.
//
// With reduced motion the simulation runs to its end at once and the pile just stands there. GSAP lifts the whole pile a
// little as the page scrolls.
import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import Matter from "matter-js";

gsap.registerPlugin(useGSAP, ScrollTrigger);

type Kind = "circle" | "pill" | "square" | "ring" | "clover";
/** Sizes are in units of u, which follows the width of the screen. */
interface Piece { kind: Kind; w: number; h?: number; fill: string }

const you = "var(--color-you)", him = "var(--color-companion)", answer = "var(--color-answer)", slide = "var(--color-slide)";
const grad = (a: string, b: string) => `linear-gradient(90deg in oklab, ${a}, ${b})`;

const SIDES: Record<"left" | "right", Piece[]> = {
  left: [
    { kind: "pill", w: 2.4, h: 0.95, fill: grad(you, him) },
    { kind: "circle", w: 0.95, fill: him },
    { kind: "pill", w: 1.9, h: 0.8, fill: answer },
    { kind: "square", w: 1, fill: slide },
    { kind: "ring", w: 0.9, fill: you },
    { kind: "pill", w: 1.6, h: 0.7, fill: grad(him, answer) },
    { kind: "clover", w: 1, fill: him },
    { kind: "circle", w: 0.7, fill: answer },
    { kind: "pill", w: 2, h: 0.85, fill: grad(slide, you) },
  ],
  right: [
    { kind: "pill", w: 2.6, h: 1, fill: grad(answer, slide) },
    { kind: "circle", w: 1, fill: you },
    { kind: "square", w: 0.9, fill: answer },
    { kind: "pill", w: 1.8, h: 0.8, fill: him },
    { kind: "ring", w: 1, fill: him },
    { kind: "clover", w: 0.9, fill: slide },
    { kind: "pill", w: 1.5, h: 0.7, fill: grad(you, him) },
    { kind: "circle", w: 0.75, fill: slide },
    { kind: "pill", w: 2.1, h: 0.85, fill: grad(him, answer) },
  ],
};
const ALL = [...SIDES.left.map((p) => ({ ...p, side: "left" as const })), ...SIDES.right.map((p) => ({ ...p, side: "right" as const }))];

/** A small seeded random, so the pile is the same on every visit. */
function seeded(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function Look({ p }: { p: Piece }) {
  if (p.kind === "clover") {
    return (
      <svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden style={{ color: p.fill, display: "block" }}>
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
    let frame = 0, alive = true;

    const build = (animate: boolean) => {
      cancelAnimationFrame(frame);
      const box = section.getBoundingClientRect();
      const W = box.width, H = box.height;
      const rel = (el: Element | null) => {
        const b = el?.getBoundingClientRect();
        return b ? { x: b.left - box.left, y: b.top - box.top, w: b.width, h: b.height } : null;
      };
      const demo = rel(section.querySelector('[data-front="demo"]'));
      const choices = rel(section.querySelector('[data-front="choices"] > *:first-child')?.parentElement ?? null);
      if (!demo) return;
      const u = Math.min(92, Math.max(56, W * 0.054));
      const { Engine, Bodies, Composite, Body } = Matter;
      const engine = Engine.create({ enableSleeping: true, gravity: { x: 0, y: 1, scale: 0.0016 } });
      const still = { isStatic: true, friction: 0.8 };
      const walls = [
        Bodies.rectangle(W / 2, H + 40, W * 3, 80, still),
        Bodies.rectangle(-40, H / 2 - 400, 80, H * 3, still),
        Bodies.rectangle(W + 40, H / 2 - 400, 80, H * 3, still),
        Bodies.rectangle(demo.x + demo.w / 2, demo.y + demo.h / 2, demo.w, demo.h, still),
      ];
      if (choices) walls.push(Bodies.rectangle(choices.x + choices.w / 2, choices.y + choices.h / 2, choices.w, choices.h, still));
      const rand = seeded(20261220);
      const count = { left: 0, right: 0 };
      const bodies = ALL.map((p) => {
        const w = p.w * u, h = (p.h ?? p.w) * u;
        const room = p.side === "left" ? [12 + w / 2, demo.x - 12 - w / 2] : [demo.x + demo.w + 12 + w / 2, W - 12 - w / 2];
        const x = room[1] > room[0] ? room[0] + rand() * (room[1] - room[0]) : (room[0] + room[1]) / 2;
        const y = -120 - count[p.side]++ * 1.25 * u;
        const opts = { friction: 0.6, frictionStatic: 0.9, restitution: 0.12, angle: (rand() - 0.5) * 1.2 };
        const body = p.kind === "pill" ? Bodies.rectangle(x, y, w, h, { ...opts, chamfer: { radius: h / 2 } })
          : p.kind === "square" ? Bodies.rectangle(x, y, w, h, { ...opts, chamfer: { radius: w * 0.24 } })
          : Bodies.circle(x, y, (p.kind === "clover" ? 0.47 : 0.5) * w, opts);
        Body.setVelocity(body, { x: 0, y: 2 + rand() * 2 });
        return { body, w, h };
      });
      Composite.add(engine.world, [...walls, ...bodies.map((b) => b.body)]);

      const draw = () => bodies.forEach(({ body, w, h }, i) => {
        const el = els.current[i];
        if (el) { el.style.width = `${w}px`; el.style.height = `${h}px`; el.style.transform = `translate(${body.position.x - w / 2}px, ${body.position.y - h / 2}px) rotate(${body.angle}rad)`; }
      });
      layer.dataset.ready = "";
      if (!animate) { for (let i = 0; i < 900; i++) Engine.update(engine, 1000 / 60); draw(); return; }
      const t0 = performance.now();
      const tick = () => {
        if (!alive) return;
        Engine.update(engine, 1000 / 60);
        draw();
        const done = bodies.every(({ body }) => body.isSleeping) || performance.now() - t0 > 9000;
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
    return () => { alive = false; clearTimeout(start); clearTimeout(wait); cancelAnimationFrame(frame); ro.disconnect(); };
  }, []);

  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.to(scope.current, { y: -70, ease: "none", scrollTrigger: { trigger: scope.current, start: "bottom bottom", end: "bottom top", scrub: 0.6 } });
    });
    return () => mm.revert();
  }, { scope });

  return (
    <div ref={scope} className="f-pile" aria-hidden data-front="shapes">
      {ALL.map((p, i) => (
        <div key={i} ref={(el) => { els.current[i] = el; }} className="f-piece" data-side={p.side}><Look p={p} /></div>
      ))}
    </div>
  );
}
