// The companion points at the right thing, keeps itself and its bubble off it, and never leaves the stage.
import { describe, expect, it } from "vitest";
import { around, growBubble, mascotSize, placeAround, placeGuide, placeLabels, seenWith, thingAt, traceOf, underlineOf } from "../../components/guide/place";
import { fitCanvas, onStage, type Rect } from "../../components/deck/place";
import { PRINT } from "../../lib/slide-kit/messages";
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
          const p = placeGuide({ stage, move: "point", at, to: null, targets: [at], bubble: [bubble] });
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
    const p = placeGuide({ stage: STAGES[1], move: "point", at, to: null, targets: [at], bubble: [bubble] });
    const gap = Math.hypot(Math.max(0, p.bubble!.x - p.body.x - p.body.w, p.body.x - p.bubble!.x - p.bubble!.w), Math.max(0, p.bubble!.y - p.body.y - p.body.h, p.body.y - p.bubble!.y - p.bubble!.h));
    expect(gap).toBeLessThan(12);
  });

  it("near the right edge its body is on the left", () => {
    const at = thing(1, [0.96, 0.45, 1, 0.55]);
    const stage = { w: 1600, h: 900 };
    expect(placeGuide({ stage, move: "point", at, to: null, targets: [at], bubble: [bubble] }).side).toBe("left");
  });

  it("keeps the bubble off the other words, unless that would take it away from the companion", () => {
    const next = random(7);
    let touched = 0;
    for (const stage of STAGES) for (let k = 0; k < 40; k++) {
      // Text on the left half, free space on the right.
      const targets = Array.from({ length: 8 }, (_, i) => thing(i + 1, [0.05, 0.1 + i * 0.1, 0.25 + next() * 0.2, 0.15 + i * 0.1]));
      const at = targets[k % 8];
      const { bubble: b } = placeGuide({ stage, move: "underline", at, to: null, targets, bubble: [bubble] });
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
      const p = placeGuide({ stage, move: "trace", at: a, to: b, targets: [a, b], bubble: [bubble] });
      const [ra, rb] = [onStage(a.bbox, slide), onStage(b.bbox, slide)];
      expect(hits(p.bubble!, ra) + hits(p.bubble!, rb)).toBe(0);
      expect(p.tip.x).toBeGreaterThan(rb.x - 1);
    }
  });

  it("a picture that fills the slide: the bubble lies in it, off its labels", () => {
    const figure = thing(1, [0.03, 0.2, 0.97, 0.95], "figure");
    const labels = Array.from({ length: 12 }, (_, i) => thing(i + 2, [0.08 + (i % 4) * 0.1, 0.25 + Math.floor(i / 4) * 0.2, 0.15 + (i % 4) * 0.1, 0.3 + Math.floor(i / 4) * 0.2], "label"));
    const stage = { w: 1280, h: 650 };
    const p = placeGuide({ stage, move: "ring", at: figure, to: null, targets: [figure, ...labels], bubble: [bubble] });
    expect(inside(p.bubble!, stage.w, stage.h)).toBe(true);
    for (const l of labels) expect(hits(p.bubble!, onStage(l.bbox, fitCanvas(stage)))).toBe(0);
  });

  it("with nothing to point at it waits low on the right, off the words", () => {
    for (const stage of STAGES) {
      const targets = [thing(1, [0.05, 0.05, 0.9, 0.15], "title"), thing(2, [0.6, 0.85, 0.97, 0.97])];
      const p = placeGuide({ stage, move: "none", at: null, to: null, targets, bubble: [bubble] });
      const slide = fitCanvas(stage);
      expect(p.tip.y).toBeGreaterThan(stage.h * 0.45);
      for (const t of targets) {
        expect(hits(p.body, onStage(t.bbox, slide)), JSON.stringify(stage)).toBe(0);
        expect(hits(p.bubble!, onStage(t.bbox, slide)), JSON.stringify(stage)).toBe(0);
      }
    }
  });

  /* A slide as its frame describes it: what has words is on the list, and the print says where anything is at all. */
  const printOf = (boxes: BBox[]) => Array.from({ length: PRINT.columns * PRINT.rows }, (_, i) => {
    const [x, y] = [(i % PRINT.columns + 0.5) / PRINT.columns, (Math.floor(i / PRINT.columns) + 0.5) / PRINT.rows];
    return boxes.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1) ? "1" : "0";
  }).join("");
  const title = thing(1, [0.05, 0.05, 0.95, 0.2], "title"); // two lines, and the second is short
  const lines: BBox[] = [[0.05, 0.05, 0.95, 0.12], [0.05, 0.13, 0.2, 0.2]];

  it("three rows of bars, each with its number: the bubble leaves the row alone that the number belongs to", () => {
    const tops = [0.3, 0.46, 0.62];
    const numbers = tops.map((y, i) => thing(i + 2, [0.82, y + 0.02, 0.86, y + 0.08], "label"));
    const bars = tops.map((y): BBox => [0.5, y, 0.78, y + 0.1]);
    const figure = thing(9, [0.05, 0.25, 0.95, 0.75], "figure");
    const takeaway = thing(10, [0.05, 0.82, 0.95, 0.93], "box");
    const targets = [title, figure, ...numbers, takeaway];
    const print = printOf([...lines, ...bars, ...numbers.map((t) => t.bbox), [0.1, 0.84, 0.9, 0.91]]);
    for (const stage of STAGES) numbers.forEach((at, i) => {
      const p = placeGuide({ stage, move: "point", at, to: null, targets, print, bubble: [bubble] });
      const [x, y, w, h] = Object.values(onStage(bars[i], fitCanvas(stage)));
      expect(hits(p.bubble!, { x, y, w, h }) / (w * h), `${JSON.stringify(stage)} row ${i}`).toBeLessThan(0.05);
    });
  });

  it("nothing to point at, and a drawing below the title: the bubble goes where the slide is empty", () => {
    const drawing: BBox = [0.05, 0.36, 0.95, 0.97];
    const targets = [title, thing(2, drawing, "figure")];
    for (const stage of STAGES) {
      const slide = fitCanvas(stage);
      const p = placeGuide({ stage, move: "none", at: null, to: null, targets, print: printOf([...lines, drawing]), bubble: [bubble] });
      const covered = [lines[0], lines[1], drawing].reduce((sum, b) => sum + hits(p.bubble!, onStage(b, slide)), 0);
      expect(covered / (bubble.w * bubble.h), JSON.stringify(stage)).toBeLessThan(0.1);
    }
  });

  it("stays where it is while the student reads, unless something comes up right under it", () => {
    const at = thing(2, [0.1, 0.4, 0.3, 0.5], "box");
    const ask = { stage: STAGES[1], move: "ring" as const, at, to: null, targets: [title, at], bubble: [bubble] };
    const was = placeGuide({ ...ask, print: printOf([...lines, at.bbox]) });
    expect(placeGuide({ ...ask, was, print: printOf([...lines, at.bbox, [0.8, 0.8, 0.9, 0.9]]) })).toEqual(was);
    const slide = fitCanvas(ask.stage);
    const under: BBox = [(was.bubble!.x - slide.x) / slide.w, (was.bubble!.y - slide.y) / slide.h, (was.bubble!.x + bubble.w - slide.x) / slide.w, (was.bubble!.y + bubble.h - slide.y) / slide.h];
    expect(placeGuide({ ...ask, was, print: printOf([...lines, at.bbox, under]) }).bubble).not.toEqual(was.bubble);
  });

  it("is quick, also on a full slide", () => {
    const next = random(3);
    const targets = Array.from({ length: 80 }, (_, i) => { const [x, y] = [next() * 0.9, next() * 0.9]; return thing(i + 1, [x, y, x + 0.08, y + 0.05]); });
    const t0 = performance.now();
    const print = printOf(targets.map((t) => t.bbox));
    for (let i = 0; i < 40; i++) placeGuide({ stage: STAGES[0], move: i % 2 ? "point" : "none", at: i % 2 ? targets[i] : null, to: null, targets, print, bubble: [bubble] });
    expect((performance.now() - t0) / 40).toBeLessThan(40);
  });

  it("the words take another shape where the usual one would hide something", () => {
    // Free is only a low band across the slide, and the thing is right above it.
    const full: BBox[] = [[0.02, 0.02, 0.98, 0.5], [0.02, 0.68, 0.98, 0.98]];
    const at = thing(1, [0.4, 0.4, 0.5, 0.5]);
    const stage = STAGES[1];
    const ask = { stage, move: "point" as const, at, to: null, targets: [at, thing(2, full[0], "figure"), thing(3, full[1])], print: printOf(full) };
    const [usual, wide] = [{ w: 380, h: 190 }, { w: 620, h: 105 }];
    expect(placeGuide({ ...ask, bubble: [usual, wide] }).bubble).toMatchObject(wide);
    expect(placeGuide({ ...ask, print: printOf([]), targets: [at], bubble: [usual, wide] }).bubble).toMatchObject(usual);
  });

  it("the button that goes with it: on the stage, off the body, the bubble and what it points at", () => {
    const beside = { w: 104, h: 32 };
    for (const stage of STAGES) for (const bbox of [[0.4, 0.4, 0.6, 0.5], [0.9, 0.9, 1, 1], [0, 0, 0.1, 0.05], [0.95, 0.1, 1, 0.2]] as BBox[]) {
      const at = thing(1, bbox);
      const p = placeGuide({ stage, move: "point", at, to: null, targets: [at], bubble: [bubble], beside });
      expect(inside(p.beside!, stage.w, stage.h)).toBe(true);
      expect([hits(p.beside!, p.body), hits(p.beside!, p.bubble!)]).toEqual([0, 0]);
      expect(hits(p.beside!, onStage(bbox, fitCanvas(stage))) / (beside.w * beside.h)).toBeLessThan(0.3);
      // The small buttons come up off all three.
      const strip = { w: 320, h: 40 };
      const around = { ...strip, ...placeAround(strip, p, stage) };
      expect(inside(around, stage.w, stage.h)).toBe(true);
      expect(hits(around, p.body) + hits(around, p.beside!)).toBe(0);
    }
  });

  it("while the student types, the bubble grows away from him and nothing else moves", () => {
    const beside = { w: 104, h: 32 };
    const room = 108;
    for (const stage of STAGES) for (let x = 0; x <= 0.9; x += 0.15) for (let y = 0; y <= 0.9; y += 0.15) {
      const at = thing(1, [x, y, x + 0.1, y + 0.08]);
      const first = placeGuide({ stage, move: "point", at, to: null, targets: [at], bubble: [bubble], beside, room });
      const where = `${JSON.stringify(stage)} ${x} ${y}`;
      for (let h = bubble.h; h <= bubble.h + room; h += 24) {
        const p = growBubble(first, h, stage);
        expect(p, where).not.toBeNull();
        expect([p!.tip, p!.body, p!.beside, p!.bubble!.x], where).toEqual([first.tip, first.body, first.beside, first.bubble!.x]);
        expect(inside(p!.bubble!, stage.w, stage.h), where).toBe(true);
        expect(hits(p!.bubble!, p!.body) + hits(p!.bubble!, p!.beside!), where).toBe(0);
        // One of its edges stays where it was.
        expect(Math.min(Math.abs(p!.bubble!.y - first.bubble!.y), Math.abs(p!.bubble!.y + h - first.bubble!.y - bubble.h)), where).toBeLessThan(1);
      }
    }
  });

  it("several marks with words: every word is on the stage, off all the things and off the others, and he keeps off them all", () => {
    const things = [[0.1, 0.3, 0.3, 0.36], [0.1, 0.4, 0.35, 0.46], [0.1, 0.5, 0.28, 0.56], [0.6, 0.6, 0.95, 0.95]] as BBox[];
    const sizes = [{ w: 28, h: 28 }, { w: 28, h: 28 }, { w: 28, h: 28 }, { w: 190, h: 28 }];
    for (const stage of STAGES) {
      const rects = things.map((b) => onStage(b, fitCanvas(stage)));
      const labels = placeLabels(rects.map((at, i) => ({ at, size: sizes[i] })), rects, stage, printOf(things));
      const p = placeGuide({ stage, move: "none", at: null, to: null, targets: things.map((b, i) => thing(i + 1, b)), print: printOf(things), bubble: [bubble], drawn: { things: rects, words: labels } });
      labels.forEach((l, i) => {
        expect(inside(l, stage.w, stage.h)).toBe(true);
        for (const r of rects) expect(hits(l, r)).toBe(0);
        for (const other of labels.slice(i + 1)) expect(hits(l, other)).toBe(0);
        expect(hits(l, p.bubble!) + hits(l, p.body)).toBe(0);
      });
      for (const r of rects) expect(hits(r, p.bubble!)).toBe(0);
    }
  });

  it("lines right under each other are all marked, and he has a place of his own on one: the words make room for him", () => {
    const things = [0, 1, 2].map((i): BBox => [0.07, 0.2 + i * 0.053, 0.5 - i * 0.04, 0.24 + i * 0.053]);
    for (const stage of STAGES) {
      const rects = things.map((b) => onStage(b, fitCanvas(stage)));
      const wanted = rects.map((at) => ({ at, size: { w: 28, h: 28 } }));
      const targets = things.map((b, i) => thing(i + 1, b));
      const p = placeGuide({ stage, move: "underline", at: targets[0], to: null, targets, print: printOf(things), bubble: [bubble], beside: { w: 104, h: 32 }, drawn: { things: rects.slice(1), words: placeLabels(wanted, rects, stage, printOf(things)) } });
      const his = [p.body, p.beside!, p.bubble!];
      for (const l of placeLabels(wanted, rects, stage, printOf(things), his)) for (const r of [...his, ...rects]) expect(hits(l, r), JSON.stringify(stage)).toBe(0);
    }
  });

  it("on a full slide he and his bubble cover other things if they must, but never the thing he's talking about", () => {
    // Four columns of six lines each: there's nowhere to stand that covers nothing.
    const targets = Array.from({ length: 24 }, (_, i) => thing(i + 1, [0.03 + (i % 4) * 0.24, 0.12 + Math.floor(i / 4) * 0.14, 0.23 + (i % 4) * 0.24, 0.2 + Math.floor(i / 4) * 0.14]));
    for (const stage of STAGES) {
      const slide = fitCanvas(stage);
      const size = mascotSize(stage);
      for (const at of targets) for (const move of ["point", "ring", "underline"] as const) {
        const p = placeGuide({ stage, move, at, to: null, targets, bubble: [bubble], beside: { w: 90, h: 32 } });
        const r = onStage(at.bbox, slide);
        const where = `${JSON.stringify(stage)} ${at.n} ${move}`;
        expect(hits(p.bubble!, r), `bubble ${where}`).toBe(0);
        expect(hits(p.beside!, r), `button ${where}`).toBe(0);
        // The tip touches it; the outline grazes its edge at most.
        expect(hits(p.body, r), `body ${where}`).toBeLessThanOrEqual(size * 2);
      }
    }
  });

  it("several marked things: the bubble covers none of them", () => {
    const targets = Array.from({ length: 6 }, (_, i) => thing(i + 1, [0.1 + (i % 3) * 0.3, 0.2 + Math.floor(i / 3) * 0.4, 0.3 + (i % 3) * 0.3, 0.35 + Math.floor(i / 3) * 0.4], "box"));
    for (const stage of STAGES) {
      const slide = fitCanvas(stage);
      const things = [targets[0], targets[2], targets[4]].map((t) => around(onStage(t.bbox, slide), slide, stage));
      const p = placeGuide({ stage, move: "none", at: null, to: null, targets, bubble: [bubble], drawn: { things, words: [] } });
      for (const r of things) expect(hits(p.bubble!, r), JSON.stringify(stage)).toBe(0);
    }
  });

  it("an open panel (settings on the right, the course map on the left): he and his bubble keep out from under it", () => {
    for (const stage of STAGES) {
      const slide = fitCanvas(stage);
      const size = mascotSize(stage);
      const settings = { x: stage.w - 352, y: 12, w: 340, h: Math.min(stage.h - 24, 640) };
      const map = { x: 14, y: 2, w: 380, h: stage.h - 10 };
      for (const panel of [settings, map]) {
        // At rest, with nothing to point at.
        const rest = placeGuide({ stage, move: "none", at: null, to: null, targets: [], bubble: [bubble], panels: [panel] });
        expect(hits(rest.bubble!, panel), `bubble at rest ${JSON.stringify(stage)}`).toBe(0);
        expect(hits(rest.body, panel), `body at rest ${JSON.stringify(stage)}`).toBe(0);
        // Pointing at things well clear of the panel.
        for (let x = 0; x <= 0.9; x += 0.15) for (let y = 0; y <= 0.9; y += 0.15) {
          const at = thing(1, [x, y, x + 0.1, y + 0.06]);
          const r = onStage(at.bbox, slide);
          const clear = { x: panel.x - size * 2, y: panel.y, w: panel.w + size * 4, h: panel.h };
          if (hits(r, clear)) continue;
          const p = placeGuide({ stage, move: "point", at, to: null, targets: [at], bubble: [bubble], panels: [panel] });
          const where = `${JSON.stringify(stage)} ${JSON.stringify(at.bbox)} panel at ${panel.x}`;
          expect(hits(p.bubble!, panel), `bubble ${where}`).toBe(0);
          expect(hits(p.body, panel), `body ${where}`).toBe(0);
        }
      }
    }
  });

  it("a game that is still to be played: he and his button lie on no card and on no place, also where the slide is full of them", () => {
    const resume = { w: 103, h: 32 };
    // One drop's trip in order (the showcase): six places in a row, six cards under them, the title and a line over them.
    const places = Array.from({ length: 6 }, (_, i) => thing(i + 1, [0.05 + i * 0.152, 0.62, 0.19 + i * 0.152, 0.78], "box"));
    const cards = Array.from({ length: 6 }, (_, i) => thing(i + 7, [0.05 + i * 0.152, 0.82, 0.19 + i * 0.152, 0.96], "card"));
    const targets = [thing(13, [0.05, 0.05, 0.6, 0.13], "title"), thing(14, [0.05, 0.16, 0.5, 0.2]), ...places, ...cards];
    // The same on a phone, where he's as large as a card. He points at the title there, right over the cards.
    const onPhone = [
      thing(13, [0.043, 0.055, 0.42, 0.122], "title"), thing(14, [0.043, 0.13, 0.43, 0.18]),
      ...Array.from({ length: 6 }, (_, i) => thing(i + 1, [0.043 + i * 0.154, 0.217, 0.184 + i * 0.154, 0.38], "card")),
      ...Array.from({ length: 6 }, (_, i) => thing(i + 7, [0.043 + i * 0.154, 0.515, 0.184 + i * 0.154, 0.71], "box")),
    ];
    for (const stage of [{ w: 393, h: 221 }, { w: 360, h: 202 }]) {
      const game = onPhone.slice(2).map((t) => onStage(t.bbox, fitCanvas(stage)));
      const p = placeGuide({ stage, move: "ring", at: onPhone[0], to: null, targets: onPhone, bubble: [bubble], beside: resume, game });
      for (const his of [p.body, p.beside!]) for (const g of game) expect(hits(his, g), JSON.stringify([stage, his, g])).toBe(0);
    }
    for (const stage of [...STAGES, { w: 680, h: 330 }, { w: 1100, h: 619 }]) {
      const game = [...places, ...cards].map((t) => onStage(t.bbox, fitCanvas(stage)));
      const p = placeGuide({ stage, move: "none", at: null, to: null, targets, bubble: [], beside: resume, game });
      for (const his of [p.body, p.beside!]) {
        expect(inside(his, stage.w, stage.h), JSON.stringify(stage)).toBe(true);
        for (const g of game) expect(hits(his, g), JSON.stringify([stage, his, g])).toBe(0);
      }
      expect(p.onGame).toBeUndefined();
    }
  });

  it("a game so full that he'd lie on a card wherever he stands: it says so, and on a phone he waits under the slide", () => {
    const resume = { w: 103, h: 32 }, stage = { w: 360, h: 202 };
    // Match pairs with five on each side, as the slide tells them (game_match).
    const cards = Array.from({ length: 10 }, (_, i) => { const x = i < 5 ? 0.044 : 0.644, y = 0.193 + (i % 5) * 0.128; return thing(i + 2, [x, y, x + 0.312, y + 0.104], "card"); });
    const title = thing(1, [0.044, 0.056, 0.956, 0.111], "title");
    const put = (at: FrameTarget | null, game: FrameTarget[]) =>
      placeGuide({ stage, move: at ? "ring" : "none", at, to: null, targets: [title, ...cards], bubble: [bubble], beside: resume, game: game.map((t) => onStage(t.bbox, fitCanvas(stage))) }).onGame;
    expect(put(title, cards)).toBe(true);
    // Once the game is over nobody needs the cards.
    expect(put(title, [])).toBeUndefined();
  });

  it("the slide larger than the screen: he and his button are in one view with what he points at, or with its start", () => {
    const resume = { w: 103, h: 32 }, view = { w: 360, h: 202 };
    for (const close of [1.5, 2.2, 2.6]) {
      const stage = { w: view.w * close, h: view.h * close };
      for (const [w, h] of [[0.05, 0.03], [0.2, 0.1], [0.3, 0.04], [0.9, 0.05]]) {
        for (let x = 0; x <= 1 - w; x += Math.max(0.05, (1 - w) / 6)) for (let y = 0; y <= 1 - h; y += (1 - h) / 6) {
          const at = thing(1, [x, y, x + w, y + h]);
          const r = onStage(at.bbox, fitCanvas(stage));
          const p = placeGuide({ stage, move: "underline", at, to: null, targets: [at], bubble: [bubble], beside: resume, view });
          const all = [p.body, p.beside!, ...(r.w < view.w - 12 ? [r] : [{ ...r, w: 1 }])];
          const [x0, x1] = [Math.min(...all.map((b) => b.x)), Math.max(...all.map((b) => b.x + b.w))];
          const [y0, y1] = [Math.min(...all.map((b) => b.y)), Math.max(...all.map((b) => b.y + b.h))];
          expect(x1 - x0, JSON.stringify([close, at.bbox])).toBeLessThanOrEqual(view.w);
          expect(y1 - y0, JSON.stringify([close, at.bbox])).toBeLessThanOrEqual(view.h);
        }
      }
    }
    expect(seenWith([{ x: 10, y: 10, w: 5, h: 5 }], STAGES[1], null)).toEqual({ x: 0, y: 0, ...STAGES[1] });
  });

  it("a bubble bigger than the stage still stays on it", () => {
    const p = placeGuide({ stage: { w: 300, h: 200 }, move: "none", at: null, to: null, targets: [], bubble: [{ w: 500, h: 400 }] });
    expect(inside(p.bubble!, 300, 200)).toBe(true);
  });
});

describe("what it's dropped on", () => {
  const stage = STAGES[1];
  const slide = fitCanvas(stage);
  const at = (x: number, y: number) => ({ x: slide.x + x * slide.w, y: slide.y + y * slide.h });
  const all = [thing(1, [0.1, 0.1, 0.9, 0.9], "figure"), thing(2, [0.2, 0.2, 0.4, 0.3], "box"), thing(3, [0.22, 0.22, 0.3, 0.25], "label")];
  it("the smallest one under the tip", () => {
    expect(thingAt(at(0.25, 0.23), all, stage)?.n).toBe(3);
    expect(thingAt(at(0.38, 0.28), all, stage)?.n).toBe(2);
    expect(thingAt(at(0.7, 0.7), all, stage)?.n).toBe(1);
  });
  it("just beside a label in a drawing: the label, and not the whole drawing", () => {
    expect(thingAt(at(0.305, 0.235), [all[0], all[2]], stage)?.n).toBe(3);
    expect(thingAt(at(0.33, 0.235), [all[0], all[2]], stage)?.n).toBe(1);
  });
  it("between two lines, the nearer one; far from everything, nothing", () => {
    const lines = [thing(1, [0.1, 0.1, 0.5, 0.14]), thing(2, [0.1, 0.17, 0.5, 0.21])];
    expect(thingAt(at(0.3, 0.15), lines, stage)?.n).toBe(1);
    expect(thingAt(at(0.3, 0.165), lines, stage)?.n).toBe(2);
    expect(thingAt(at(0.8, 0.8), lines, stage)).toBeNull();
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
  it("a ring goes between its thing and the line right over it, and through neither", () => {
    // "Plate IV" over the title of the heart course's slides, as the slide tells them: the box of a line has air over and under its letters.
    const title = { x: 85, y: 62, w: 530, h: 74 }, small = { x: 85, y: 43, w: 80, h: 22 };
    const letters = (r: Rect) => ({ ...r, y: r.y + r.h * 0.16, h: r.h * 0.68 });
    const ring = around(title, { x: 0, y: 0, w: 1337, h: 752 }, { w: 1400, h: 800 }, [title, small, { x: 0, y: 0, w: 1337, h: 752 }]);
    expect(ring.y).toBeGreaterThan(letters(small).y + letters(small).h);
    expect(ring.y).toBeLessThan(letters(title).y);
    // On the sides where there's nothing it has all its air.
    expect(ring).toMatchObject({ x: title.x - 1337 * 0.007 });
    expect(ring.y + ring.h).toBeCloseTo(title.y + title.h + 1337 * 0.007);
  });
  it("a trace from edge to edge, in every direction", () => {
    expect(traceOf({ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 0, w: 100, h: 100 })).toEqual({ from: { x: 100, y: 50 }, to: { x: 300, y: 50 } });
    expect(traceOf({ x: 0, y: 300, w: 100, h: 100 }, { x: 0, y: 0, w: 100, h: 100 })).toEqual({ from: { x: 50, y: 300 }, to: { x: 50, y: 100 } });
    expect(traceOf({ x: 0, y: 0, w: 400, h: 400 }, { x: 100, y: 100, w: 50, h: 50 })).toEqual({ from: { x: 200, y: 200 }, to: { x: 125, y: 125 } });
  });
});
