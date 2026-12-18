"use client";
// The art behind the search page: one canvas, one animation loop, time that only counts up, paused while the tab is hidden
// or the art is scrolled away (docs/design/explore.md). It moves for everyone (the user's decision of Dec 17). Pointing at a
// piece names it; clicking it hands its topic to the page; dragging and clicking elsewhere belong to the look.
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Subject } from "@/lib/catalog";
import { construction } from "./construction";
import { conversation } from "./conversation";
import { firmament } from "./firmament";
import { readPalette } from "./palette";
import type { Look, LookName, Piece, Scene } from "./types";

const MAKE: Record<LookName, () => Look> = { firmament, conversation, construction };

export function Art({ look, focus, calmRef, onPick, className }: {
  look: LookName;
  focus: Subject | null;
  /** The box and its heading: the art keeps quiet behind it. */
  calmRef: RefObject<HTMLElement | null>;
  onPick: (piece: Piece) => void;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<Piece | null>(null);
  const focusRef = useRef(focus);
  const pick = useRef(onPick);
  useEffect(() => { focusRef.current = focus; pick.current = onPick; });

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    readPalette(); // the colours are the outside tokens in app/globals.css
    const art = MAKE[look]();
    const serif = getComputedStyle(document.documentElement).getPropertyValue("--font-display").trim() || "Georgia, serif";
    const scene: Scene = { w: 1, h: 1, px: NaN, py: NaN, focus: null, hovered: null, calm: { x: 0, y: 0, rx: 1, ry: 1 }, phone: false, serif };
    let dpr = 1;

    const measure = () => {
      const r = el.getBoundingClientRect();
      // Leaving the page shrinks the canvas to nothing before it goes: keep the last size, there is nothing to draw.
      if (r.width < 2 || r.height < 2) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      scene.w = r.width; scene.h = r.height; scene.phone = r.width < 640;
      el.width = Math.round(r.width * dpr); el.height = Math.round(r.height * dpr);
      const c = calmRef.current?.getBoundingClientRect();
      scene.calm = c ? { x: c.left - r.left + c.width / 2, y: c.top - r.top + c.height / 2, rx: c.width / 2, ry: c.height / 2 } : { x: r.width / 2, y: r.height / 2, rx: r.width / 4, ry: r.height / 6 };
      art.resize(scene);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (calmRef.current) ro.observe(calmRef.current);
    // The words inside the art need their own scripts loaded before the canvas can draw them.
    void document.fonts?.load(`32px ${serif}`, "Αα ῥεῖ Жж 字知 الجبر ज्ञान").catch(() => {});

    const drag = { active: false, down: false, x0: 0, y0: 0, x: 0, y: 0, vx: 0, vy: 0, at: 0 };
    // The loop.
    let raf = 0, last = 0, t = 0, onScreen = true, hoveredId: string | null = null;
    const frame = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      t += dt;
      scene.focus = focusRef.current;
      // The box moves (it rises while they type), so the quiet place behind it follows it.
      const c = calmRef.current?.getBoundingClientRect(), r = el.getBoundingClientRect();
      if (c) scene.calm = { x: c.left - r.left + c.width / 2, y: c.top - r.top + c.height / 2, rx: c.width / 2, ry: c.height / 2 };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      art.draw(ctx, scene, t, dt);
      // What's under the pointer, now that everything has moved.
      let best: { piece: Piece; x: number; y: number; d: number } | null = null;
      if (Number.isFinite(scene.px) && !drag.active) {
        for (const sp of art.spots()) {
          const d = Math.hypot(sp.x - scene.px, sp.y - scene.py);
          if (d < sp.r && (!best || d < best.d)) best = { piece: sp.piece, x: sp.x, y: sp.y, d };
        }
      }
      const id = best?.piece.id ?? null;
      if (id !== hoveredId) { hoveredId = id; scene.hovered = id; setShown(best?.piece ?? null); el.style.cursor = best ? "pointer" : "grab"; }
      if (best && label.current) {
        const lw = label.current.offsetWidth, lh = label.current.offsetHeight;
        const right = best.x < scene.w * 0.62;
        const x = Math.max(12, Math.min(scene.w - lw - 12, right ? best.x + 26 : best.x - lw - 26));
        const y = Math.max(76, Math.min(scene.h - lh - 12, best.y - lh / 2));
        label.current.style.transform = `translate(${x}px, ${y}px)`;
      }
      raf = requestAnimationFrame(frame);
    };
    const run = () => { if (!raf && onScreen && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const vis = () => (document.hidden ? stop() : run());
    document.addEventListener("visibilitychange", vis);
    const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) run(); else stop(); });
    io.observe(el);
    run();

    // The pointer: hover, drag, click.
    const local = (e: PointerEvent) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
    const move = (e: PointerEvent) => {
      const [x, y] = local(e);
      scene.px = x; scene.py = y;
      if (!drag.down) return;
      if (!drag.active && Math.hypot(x - drag.x0, y - drag.y0) > 6) { drag.active = true; el.style.cursor = "grabbing"; }
      if (drag.active) {
        const now = performance.now(), ddt = Math.max(1, now - drag.at) / 1000;
        const dx = x - drag.x, dy = y - drag.y;
        drag.vx = drag.vx * 0.6 + (dx / ddt) * 0.4; drag.vy = drag.vy * 0.6 + (dy / ddt) * 0.4;
        art.drag?.(scene, x, y, dx, dy);
        drag.x = x; drag.y = y; drag.at = now;
      }
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const [x, y] = local(e);
      Object.assign(drag, { down: true, active: false, x0: x, y0: y, x, y, vx: 0, vy: 0, at: performance.now() });
      scene.px = x; scene.py = y;
      art.press?.(scene, x, y);
      el.setPointerCapture(e.pointerId);
    };
    const up = (e: PointerEvent) => {
      if (!drag.down) return;
      const [x, y] = local(e);
      drag.down = false;
      if (drag.active) {
        drag.active = false;
        el.style.cursor = "grab";
        art.release?.(scene, x, y, performance.now() - drag.at > 80 ? 0 : drag.vx, drag.vy);
        return;
      }
      const hit = art.spots().filter((sp) => Math.hypot(sp.x - x, sp.y - y) < sp.r).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
      if (hit) pick.current(hit.piece);
      else art.tap?.(scene, x, y, t);
    };
    const leave = () => { if (!drag.down) { scene.px = NaN; scene.py = NaN; } };
    const cancel = () => { drag.down = false; drag.active = false; };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointercancel", cancel);
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", vis);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointercancel", cancel);
    };
  }, [look, calmRef]);

  return (
    <div className={className}>
      <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full touch-pan-y select-none" style={{ cursor: "grab" }} />
      <div ref={label} aria-hidden className="pointer-events-none absolute top-0 left-0 z-10 w-[17rem]" style={{ opacity: shown ? 1 : 0, transition: "opacity 220ms ease" }}>
        {shown && (
          <div key={shown.id} className="out-fade rounded-xl border border-navy/15 bg-paper-raised/90 px-4 py-3 shadow-[0_18px_50px_rgb(21_24_58/0.18)] backdrop-blur-sm" style={{ animationDuration: "260ms" }}>
            <p className="font-display text-[19px] leading-snug text-navy">{shown.title}</p>
            <p className="mt-1 text-[13.5px] leading-relaxed text-navy-soft">{shown.note}</p>
          </div>
        )}
      </div>
    </div>
  );
}
