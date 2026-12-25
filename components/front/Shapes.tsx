"use client";
// The shapes beside the demo, as a pile (docs/design/front.md; the user's reference: shapes that "observe a physical law").
// A small physics simulation (matter-js) drops simple shapes on each side of the demo, and they come to rest on the floor of
// the first view, on the demo's frame and on each other: pills lying and standing, circles, rounded squares, rings, domes and
// clovers, flat or with a gradient from one meaning colour into the next (docs/UI.md). The two buttons under the demo are
// pieces of the same pile: they drop a little onto a bed of pieces under them, and pieces fill the room beside them, so
// everything rests on something. The drop is seeded, so the pile comes to rest the same way on every visit. After that it
// answers the visitor (pile.ts): the shapes roll away from the pointer, and a click on an empty spot drops one more. The
// buttons stay where they came to rest, so they can always be pressed. The shapes carry no content.
//
// Like things that really fell, no two neighbours are the same: the pieces under the demo never repeat a kind or a colour
// next to each other, their sizes jump, and the gaps between them vary. How big the side pieces are follows the room beside
// the demo, so the pile fills about the same share of it on every screen. It falls for everyone, whatever the computer's own
// setting for movement (user, Dec 17, 2026: docs/UI.md).
import { useEffect, useRef } from "react";
import Matter from "matter-js";
import { ALL, answer, dropPile, him, slide, you, type Piece } from "./drop";
import { grad, Look } from "./Look";
import { answer as answerTo, clock, drawItems } from "./pile";

/** Kept out of sight for the clicks on an empty spot. */
const SPARE: Piece[] = [
  { kind: "circle", w: 0.8, fill: you }, { kind: "clover", w: 0.85, fill: answer }, { kind: "pill", w: 1.5, h: 0.62, fill: grad(him, answer) }, { kind: "ring", w: 0.8, fill: slide },
  { kind: "square", w: 0.75, fill: him }, { kind: "dome", w: 1.3, h: 0.65, fill: you }, { kind: "circle", w: 0.6, fill: slide }, { kind: "pill", w: 1.4, h: 0.6, fill: grad(you, him) },
].map((x) => ({ ...x, where: "mid" as const }) as Piece);

export function Shapes() {
  const scope = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const spares = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const layer = scope.current;
    const section = layer?.parentElement;
    if (!layer || !section) return;
    const buttons = [...section.querySelectorAll<HTMLElement>('[data-front="tutorial"], [data-front="video"]')];
    let undo = () => {};

    const build = (animate: boolean) => {
      undo();
      for (const b of buttons) b.style.transform = "";
      if (getComputedStyle(layer).display === "none") return; // no pile on narrow screens; the buttons stay as laid out
      const box = section.getBoundingClientRect();
      const rel = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.left - box.left, y: b.top - box.top, w: b.width, h: b.height }; };
      const W = box.width;
      const demoEl = section.querySelector('[data-front="demo"]');
      if (!demoEl || buttons.length === 0) return;
      const demo = rel(demoEl), floor = box.height;
      const { engine, u, pieces: fallen, keys } = dropPile({ W, floor, demo, buttons: buttons.map(rel) });
      const pieces = fallen.flatMap((p, i) => {
        const el = els.current[i];
        if (el) el.style.display = p ? "" : "none";
        return p && el ? [{ ...p, el }] : [];
      });

      const draw = () => {
        drawItems(pieces);
        keys.forEach(({ body, at }, i) => { buttons[i].style.transform = `translate(${body.position.x - at.x}px, ${body.position.y - at.y}px) rotate(${body.angle}rad)`; });
        layer.dataset.ready = "";
      };
      const time = clock(engine, draw);
      // The buttons have come to rest by now. From here they stay put, and the pile answers the visitor.
      let off = () => {};
      const open = () => {
        for (const k of keys) Matter.Body.setStatic(k.body, true);
        off = answerTo({
          layer, engine, items: pieces, wake: time.wake, size: u,
          spare: SPARE.flatMap((x, i) => { const el = spares.current[i]; return el ? [{ el, kind: x.kind, w: x.w, h: x.h ?? x.w }] : []; }),
          room: (x, y) => x > 0 && x < W && y > 0 && y < floor && !(x > demo.x - 20 && x < demo.x + demo.w + 20 && y > demo.y - 20 && y < demo.y + demo.h + 20),
        });
      };
      let wait: ReturnType<typeof setTimeout> | undefined;
      if (animate) { time.wake(); wait = setTimeout(open, 2200); }
      else { for (let i = 0; i < 900; i++) Matter.Engine.update(engine, 1000 / 60); draw(); open(); }
      undo = () => { clearTimeout(wait); time.stop(); off(); };
    };

    // Once the demo has its size, the pile falls. A new width builds it again, settled at once.
    const start = setTimeout(() => build(true), 350);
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
      clearTimeout(start); clearTimeout(wait); undo(); ro.disconnect();
      for (const b of buttons) b.style.transform = "";
    };
  }, []);

  return (
    <div ref={scope} className="f-pile" aria-hidden data-front="shapes">
      {ALL.map((p, i) => (
        <div key={i} ref={(el) => { els.current[i] = el; }} className="f-piece" data-where={p.where}><Look p={p} /></div>
      ))}
      {SPARE.map((p, i) => (
        <div key={i} ref={(el) => { spares.current[i] = el; }} className="f-piece" style={{ display: "none" }}><Look p={p} /></div>
      ))}
    </div>
  );
}
