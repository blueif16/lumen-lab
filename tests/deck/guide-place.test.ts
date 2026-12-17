// The companion points at the right thing, keeps itself and its bubble off it, and never leaves the stage.
import { describe, expect, it } from "vitest";
import { around, mascotSize, placeGuide, traceOf, underlineOf } from "../../components/guide/place";
import { fitCanvas, onStage, type Rect } from "../../components/deck/place";
import type { BBox, FrameTarget } from "../../lib/types";

const STAGES = [{ w: 1920, h: 1010 }, { w: 1440, h: 830 }, { w: 1280, h: 650 }, { w: 900, h: 700 }, { w: 1600, h: 600 }];
const thing = (n: number, bbox: BBox, kind: FrameTarget["kind"] = "text"): FrameTarget => ({ n, kind, text: `Thing ${n}`, bbox });
const hits = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const inside = (r: Rect, w: number, h: number) => r.x >= 0 && r.y >= 0 && r.x + r.w <= w + 0.01 && r.y + r.h <= h + 0.01;
const bubble = { w: 330, h: 110 };

function random(seed: number) {
  let a = seed;
  return () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
}

describe("where the companion goes", () => {
  it("every place on the slide, at every size: tip on the thing, body and bubble off it and on the stage", () => {
    for (const stage of STAGES) {
      const slide = fitCanvas(stage);
      for (const [w, h] of [[0.05, 0.03], [0.2, 0.1], [0.5, 0.04], [0.15, 0.35], [0.4, 0.3]]) {
        for (let x = 0; x <= 1 - w; x += (1 - w) / 6) for (let y = 0; y <= 1 - h; y += (1 - h) / 6) {
          const at = thing(1, [x, y, x + w, y + h]);
          const p = placeGuide({ stage, move: "point", at, to: null, targets: [at], bubble });
          const r = onStage(at.bbox, slide);
          const where = `${JSON.stringify(stage)} ${JSON.stringify(at.bbox)}`;
          expect(inside(p.body, stage.w, stage.h), `body on the stage ${where}`).toBe(true);
          expect(inside(p.bubble!, stage.w, stage.h), `bubble on the stage ${where}`).toBe(true);
          expect(hits(p.bubble!, r), `bubble off the target ${where}`).toBe(0);
          expect(hits(p.bubble!, p.body), `bubble off the body ${where}`).toBe(0);
          // The tip is on it, or next to it where the body would leave the stage otherwise.
          const off = Math.hypot(Math.max(0, r.x - p.tip.x, p.tip.x - r.x - r.w), Math.max(0, r.y - p.tip.y, p.tip.y - r.y - r.h));
          expect(off, `tip on the target ${where}`).toBeLessThan(mascotSize(stage));
          if (r.w * r.h > mascotSize(stage) ** 2 * 2) expect(hits(p.body, r) / (p.body.w * p.body.h), `body off the target ${where}`).toBeLessThan(0.62);
        }
      }
    }
  });

  it("the bubble stays close to the body", () => {
    const at = thing(1, [0.4, 0.4, 0.6, 0.5]);
    const p = placeGuide({ stage: STAGES[1], move: "point", at, to: null, targets: [at], bubble });
    const gap = Math.hypot(Math.max(0, p.bubble!.x - p.body.x - p.body.w, p.body.x - p.bubble!.x - p.bubble!.w), Math.max(0, p.bubble!.y - p.body.y - p.body.h, p.body.y - p.bubble!.y - p.bubble!.h));
    expect(gap).toBeLessThan(12);
  });

  it("near the right edge its body is on the left", () => {
    const at = thing(1, [0.96, 0.45, 1, 0.55]);
    const stage = { w: 1600, h: 900 };
    expect(placeGuide({ stage, move: "point", at, to: null, targets: [at], bubble }).side).toBe("left");
  });

  it("keeps the bubble off the other words, unless that would take it away from the companion", () => {
    const next = random(7);
    let touched = 0;
    for (const stage of STAGES) for (let k = 0; k < 40; k++) {
      // Text on the left half, free space on the right.
      const targets = Array.from({ length: 8 }, (_, i) => thing(i + 1, [0.05, 0.1 + i * 0.1, 0.25 + next() * 0.2, 0.15 + i * 0.1]));
      const at = targets[k % 8];
      const { bubble: b } = placeGuide({ stage, move: "underline", at, to: null, targets, bubble });
      const slide = fitCanvas(stage);
      const hidden = targets.reduce((sum, t) => sum + hits(b!, onStage(t.bbox, slide)), 0);
      if (hidden) touched++;
      expect(hidden / (bubble.w * bubble.h), "never more than a corner").toBeLessThan(0.08);
    }
    expect(touched / (STAGES.length * 40)).toBeLessThan(0.03);
  });

  it("between two things: the tip ends on the second, and the bubble covers neither", () => {
    const [a, b] = [thing(1, [0.1, 0.4, 0.25, 0.55], "box"), thing(2, [0.6, 0.4, 0.75, 0.55], "box")];
    for (const stage of STAGES) {
      const slide = fitCanvas(stage);
      const p = placeGuide({ stage, move: "trace", at: a, to: b, targets: [a, b], bubble });
      const [ra, rb] = [onStage(a.bbox, slide), onStage(b.bbox, slide)];
      expect(hits(p.bubble!, ra) + hits(p.bubble!, rb)).toBe(0);
      expect(p.tip.x).toBeGreaterThan(rb.x - 1);
    }
  });

  it("a picture that fills the slide: the bubble lies in it, off its labels", () => {
    const figure = thing(1, [0.03, 0.2, 0.97, 0.95], "figure");
    const labels = Array.from({ length: 12 }, (_, i) => thing(i + 2, [0.08 + (i % 4) * 0.1, 0.25 + Math.floor(i / 4) * 0.2, 0.15 + (i % 4) * 0.1, 0.3 + Math.floor(i / 4) * 0.2], "label"));
    const stage = { w: 1280, h: 650 };
    const p = placeGuide({ stage, move: "ring", at: figure, to: null, targets: [figure, ...labels], bubble });
    expect(inside(p.bubble!, stage.w, stage.h)).toBe(true);
    for (const l of labels) expect(hits(p.bubble!, onStage(l.bbox, fitCanvas(stage)))).toBe(0);
  });

  it("with nothing to point at it waits low on the right, off the words", () => {
    for (const stage of STAGES) {
      const targets = [thing(1, [0.05, 0.05, 0.9, 0.15], "title"), thing(2, [0.6, 0.85, 0.97, 0.97])];
      const p = placeGuide({ stage, move: "none", at: null, to: null, targets, bubble });
      const slide = fitCanvas(stage);
      expect(p.tip.y).toBeGreaterThan(stage.h * 0.45);
      for (const t of targets) {
        expect(hits(p.body, onStage(t.bbox, slide)), JSON.stringify(stage)).toBe(0);
        expect(hits(p.bubble!, onStage(t.bbox, slide)), JSON.stringify(stage)).toBe(0);
      }
    }
  });

  it("is quick, also on a full slide", () => {
    const next = random(3);
    const targets = Array.from({ length: 80 }, (_, i) => { const [x, y] = [next() * 0.9, next() * 0.9]; return thing(i + 1, [x, y, x + 0.08, y + 0.05]); });
    const t0 = performance.now();
    for (let i = 0; i < 40; i++) placeGuide({ stage: STAGES[0], move: "point", at: targets[i], to: null, targets, bubble });
    expect((performance.now() - t0) / 40).toBeLessThan(40);
  });

  it("a bubble bigger than the stage still stays on it", () => {
    const p = placeGuide({ stage: { w: 300, h: 200 }, move: "none", at: null, to: null, targets: [], bubble: { w: 500, h: 400 } });
    expect(inside(p.bubble!, 300, 200)).toBe(true);
  });
});

describe("the marks", () => {
  const slide = { x: 0, y: 0, w: 1600, h: 900 };
  it("a line under a few words, and down the side of a passage", () => {
    const short = underlineOf({ x: 100, y: 100, w: 400, h: 40 }, slide);
    expect(short.from.y).toBe(short.to.y);
    expect(short.from.y).toBeGreaterThan(140);
    const long = underlineOf({ x: 100, y: 100, w: 400, h: 200 }, slide);
    expect([long.from.x, long.to.y]).toEqual([long.to.x, 300]);
    expect(long.from.x).toBeLessThan(100);
  });
  it("a ring with air around it, and never off the stage", () => {
    expect(around({ x: 100, y: 100, w: 50, h: 50 }, slide, { w: 1600, h: 900 }).x).toBeLessThan(100);
    expect(inside(around({ x: 0, y: 0, w: 1600, h: 900 }, slide, { w: 1600, h: 900 }), 1600, 900)).toBe(true);
  });
  it("a trace from edge to edge, in every direction", () => {
    expect(traceOf({ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 0, w: 100, h: 100 })).toEqual({ from: { x: 100, y: 50 }, to: { x: 300, y: 50 } });
    expect(traceOf({ x: 0, y: 300, w: 100, h: 100 }, { x: 0, y: 0, w: 100, h: 100 })).toEqual({ from: { x: 50, y: 300 }, to: { x: 50, y: 100 } });
    expect(traceOf({ x: 0, y: 0, w: 400, h: 400 }, { x: 100, y: 100, w: 50, h: 50 })).toEqual({ from: { x: 200, y: 200 }, to: { x: 125, y: 125 } });
  });
});
