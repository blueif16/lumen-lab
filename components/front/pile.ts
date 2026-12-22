// What the piles of shapes share (Shapes.tsx on the front page, SidePiles.tsx on the course pages): a body for each kind of
// shape, drawing the shapes where their bodies are, a clock that runs only while something moves, and how a pile answers the
// person: shapes roll away from the pointer, and a click on an empty spot lets one more fall there.
import Matter from "matter-js";
import type { Kind } from "./Look";

const { Bodies, Body, Composite, Engine, Sleeping } = Matter;

/** How the shapes slide and bounce: soft things that come to rest. */
export const SOFT = { friction: 0.6, frictionStatic: 0.9, restitution: 0.1 };
export const newEngine = () => Engine.create({ enableSleeping: true, gravity: { x: 0, y: 1, scale: 0.0016 } });

export interface Item { body: Matter.Body; off: { x: number; y: number }; w: number; h: number; el: HTMLElement | null }

/** A small seeded random, so a pile is the same on every visit. */
export function seeded(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A body for a shape whose box is w by h centred on (x, y), and where its box's centre sits from the body's own centre (a
 *  dome's centre of mass is lower than its box's), so the shape is drawn where the body is. */
export function bodyFor(kind: Kind, x: number, y: number, w: number, h: number, angle: number) {
  const body = kind === "pill" || kind === "stand" ? Bodies.rectangle(x, y, w, h, { ...SOFT, chamfer: { radius: Math.min(w, h) / 2 } })
    : kind === "square" ? Bodies.rectangle(x, y, w, h, { ...SOFT, chamfer: { radius: Math.min(w, h) * 0.24 } })
    : kind === "dome" ? Bodies.rectangle(x, y, w, h, { ...SOFT, chamfer: { radius: [h * 0.98, h * 0.98, 0, 0] } })
    : Bodies.circle(x, y, (kind === "clover" ? 0.47 : 0.5) * w, SOFT);
  const off = { x: (body.bounds.min.x + body.bounds.max.x) / 2 - body.position.x, y: (body.bounds.min.y + body.bounds.max.y) / 2 - body.position.y };
  Body.setPosition(body, { x: x - off.x, y: y - off.y });
  Body.setAngle(body, angle);
  return { body, off };
}

export function drawItems(items: Item[]) {
  for (const { body, off, w, h, el } of items) {
    if (!el) continue;
    const c = Math.cos(body.angle), s = Math.sin(body.angle);
    const x = body.position.x + off.x * c - off.y * s, y = body.position.y + off.x * s + off.y * c;
    el.style.width = `${w}px`; el.style.height = `${h}px`;
    el.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px) rotate(${body.angle}rad)`;
  }
}

const STEP = 1000 / 60;

/** Runs the engine while anything in it moves, at the same speed on every screen, and then stops until the next `wake`. */
export function clock(engine: Matter.Engine, draw: () => void) {
  let frame = 0, last = 0, owed = 0, until = 0;
  const tick = (now: number) => {
    owed += Math.min(50, now - (last || now - STEP));
    last = now;
    for (; owed >= STEP; owed -= STEP) Engine.update(engine, STEP);
    draw();
    const moving = Composite.allBodies(engine.world).some((b) => !b.isStatic && !b.isSleeping);
    frame = moving && now < until ? requestAnimationFrame(tick) : 0;
  };
  return {
    wake() { until = performance.now() + 9000; if (!frame) { last = 0; frame = requestAnimationFrame(tick); } },
    stop() { cancelAnimationFrame(frame); frame = 0; },
  };
}

const CONTROLS = 'a, button, input, textarea, select, label, summary, iframe, video, dialog, [role="tab"]';
/** Nothing to press under the pointer: the page's own empty space. */
export const isEmptySpace = (target: EventTarget | null) => target instanceof Element && !target.closest(CONTROLS);

/** Sent on window while someone rolls the shapes: the front page's instructor says, once, what else they can do. */
export const TOUCHED = "lumen:shapes";

const limit = (x: number, most: number) => Math.max(-most, Math.min(most, x));

/**
 * The pile answers the person. `room` says where a new shape may fall; `spare` are shapes kept out of sight for that, the
 * oldest used again when they run out. `scroll`: the pile is shaken by the page's scrolling too. Gives the clean-up.
 */
export function answer({ layer, engine, items, wake, spare, size, room, scroll = false }: {
  layer: HTMLElement; engine: Matter.Engine; items: Item[]; wake: () => void;
  spare: { el: HTMLElement; kind: Kind; w: number; h: number }[]; size: number; room: (x: number, y: number) => boolean; scroll?: boolean;
}) {
  let last: { x: number; y: number; t: number } | null = null, lastScroll = window.scrollY, used = 0, told = -Infinity;
  const falling = new Map<HTMLElement, Item>();
  const at = (e: PointerEvent) => { const b = layer.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  // Matter doesn't wake a sleeping shape when what it lies on rolls away, so all of them wake together.
  const wakeAll = () => { for (const i of items) if (!i.body.isStatic) Sleeping.set(i.body, false); wake(); };

  const onMove = (e: PointerEvent) => {
    const p = at(e), t = performance.now(), before = last;
    last = { ...p, t };
    if (!before || t - before.t > 120) return;
    const per = 16 / Math.max(6, t - before.t), vx = (p.x - before.x) * per, vy = (p.y - before.y) * per, speed = Math.hypot(vx, vy);
    if (speed < 0.6) return;
    const hit = items.filter(({ body, w, h }) => !body.isStatic && Math.hypot(body.position.x - p.x, body.position.y - p.y) < Math.max(w, h) / 2 + 18);
    if (!hit.length) return;
    wakeAll();
    for (const { body } of hit) {
      const dx = body.position.x - p.x, dy = body.position.y - p.y, d = Math.hypot(dx, dy) || 1, push = Math.min(5, 1 + speed * 0.14);
      Body.setVelocity(body, { x: limit(body.velocity.x + (dx / d) * push + vx * 0.06, 9), y: limit(body.velocity.y + (dy / d) * push * 0.7 + vy * 0.06 - 0.8, 9) });
      Body.setAngularVelocity(body, limit(body.angularVelocity + (vx * -dy + vy * dx) / (d * 700), 0.12));
    }
    if (t - told > 500) { told = t; window.dispatchEvent(new CustomEvent(TOUCHED)); }
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 || !isEmptySpace(e.target) || !spare.length) return;
    const p = at(e);
    if (!room(p.x, p.y)) return;
    const s = spare[used++ % spare.length];
    const old = falling.get(s.el);
    if (old) { Composite.remove(engine.world, old.body); items.splice(items.indexOf(old), 1); }
    const w = s.w * size, h = s.h * size;
    const item: Item = { ...bodyFor(s.kind, p.x, p.y, w, h, (Math.random() - 0.5) * 0.8), w, h, el: s.el };
    Body.setVelocity(item.body, { x: (Math.random() - 0.5) * 4, y: -5 });
    s.el.style.display = "";
    falling.set(s.el, item);
    items.push(item);
    Composite.add(engine.world, item.body);
    wakeAll();
  };

  const onScroll = () => {
    const by = window.scrollY - lastScroll;
    lastScroll = window.scrollY;
    if (Math.abs(by) < 6) return;
    wakeAll();
    // One notch of the wheel is about 100 px, and lifts them some 20 px; scrolling on keeps them in the air, not flying off.
    for (const { body } of items) if (!body.isStatic) Body.setVelocity(body, { x: limit(body.velocity.x + (Math.random() - 0.5) * 2, 4), y: limit(body.velocity.y - Math.min(4.2, Math.abs(by) * 0.045), 4.5) });
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", onDown);
  if (scroll) window.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerdown", onDown);
    window.removeEventListener("scroll", onScroll);
    for (const s of spare) s.el.style.display = "none";
  };
}
