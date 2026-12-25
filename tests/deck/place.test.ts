import { describe, expect, it } from "vitest";
import { canRepeat, commandFor } from "../../components/deck/keys";
import { fitCanvas, onStage, placeCard, placeTabs, type Rect, type Size } from "../../components/deck/place";
import type { BBox } from "../../lib/types";

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe("the slide on the stage", () => {
  it("is centred and as large as fits", () => {
    expect(fitCanvas({ w: 1920, h: 1080 })).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    expect(fitCanvas({ w: 1440, h: 852 })).toEqual({ x: 0, y: 21, w: 1440, h: 810 });
    expect(fitCanvas({ w: 2000, h: 540 })).toEqual({ x: 520, y: 0, w: 960, h: 540 });
  });
  it("maps a selection to pixels", () => {
    expect(onStage([0.5, 0, 1, 0.5], { x: 100, y: 10, w: 960, h: 540 })).toEqual({ x: 580, y: 10, w: 480, h: 270 });
  });
});

describe("the card beside a selection", () => {
  const size = { w: 340, h: 210 };
  for (const stage of [{ w: 1920, h: 1032 }, { w: 1440, h: 852 }, { w: 1280, h: 672 }, { w: 900, h: 672 }]) {
    const slide = fitCanvas(stage);
    it(`stays on a ${stage.w}×${stage.h} stage without covering the selection, at every edge`, () => {
      const steps = [0, 0.2, 0.4, 0.6, 0.8, 0.99];
      for (const x of steps) for (const y of steps) for (const [w, h] of [[0.01, 0.01], [0.2, 0.1], [0.3, 0.3]]) {
        const box: BBox = [x, y, Math.min(1, x + w), Math.min(1, y + h)];
        const anchor = onStage(box, slide);
        const p = placeCard({ anchor, size, stage });
        const card = { x: p.x, y: p.y, ...size };
        expect(card.x).toBeGreaterThanOrEqual(12);
        expect(card.y).toBeGreaterThanOrEqual(12);
        expect(card.x + card.w).toBeLessThanOrEqual(stage.w - 12);
        expect(card.y + card.h).toBeLessThanOrEqual(stage.h - 12);
        expect(p.clear).toBe(true);
        expect(overlaps(card, anchor)).toBe(false);
      }
    });
  }

  const stage = { w: 1440, h: 852 };
  it("goes below or above a selection as wide as the slide", () => {
    expect(placeCard({ anchor: { x: 0, y: 60, w: 1440, h: 80 }, size, stage }).side).toBe("below");
    expect(placeCard({ anchor: { x: 0, y: 700, w: 1440, h: 80 }, size, stage }).side).toBe("above");
  });

  it("covers part of the selection only when it fills the slide, and still stays on screen", () => {
    const p = placeCard({ anchor: { x: 0, y: 21, w: 1440, h: 810 }, size, stage });
    expect(p.clear).toBe(false);
    expect(p.x).toBeGreaterThanOrEqual(12);
    expect(p.x + size.w).toBeLessThanOrEqual(1428);
    expect(p.y).toBeGreaterThanOrEqual(12);
    expect(p.y + size.h).toBeLessThanOrEqual(840);
  });

  it("keeps its side while it grows, and gets a height to scroll within", () => {
    const anchor = { x: 0, y: 60, w: 1440, h: 80 };
    let side = placeCard({ anchor, size: { w: 400, h: 120 }, stage, reserve: 320 }).side;
    for (let h = 120; h < 1200; h += 40) {
      const p = placeCard({ anchor, size: { w: 400, h }, stage, reserve: 320, keep: side });
      expect(p.side).toBe(side);
      expect(p.y + Math.min(h, p.maxHeight)).toBeLessThanOrEqual(840);
      side = p.side;
    }
  });

  it("leaves its side when the stage got too narrow for it, as when the chat opens", () => {
    const anchor = { x: 500, y: 200, w: 100, h: 60 };
    expect(placeCard({ anchor, size, stage, keep: "right" }).side).toBe("right");
    expect(placeCard({ anchor, size, stage: { w: 800, h: 852 }, keep: "right" }).side).toBe("left");
  });
});

describe("keys, from the window and from a slide alike", () => {
  const all = (teaching: boolean, keys: string[]) => keys.map((key) => commandFor(key, teaching));
  it("mean the same tools whether the companion teaches or not", () => {
    for (const teaching of [true, false]) {
      expect(all(teaching, ["t", "T", "c", "C", "/", "d", "s", "f", "Escape"])).toEqual(["tree", "tree", "chat", "chat", "ask", "draw", "speed", "fullscreen", "escape"]);
      expect(all(teaching, ["a", "Enter", "Tab", "constructor", "toString"])).toEqual([null, null, null, null, null]);
    }
  });
  const moves = ["ArrowRight", " ", "ArrowLeft", "ArrowDown", "ArrowUp"];
  it("go through the lesson while the companion teaches, and through the slides when it doesn't", () => {
    expect(all(true, moves)).toEqual(["step", "step", "stepBack", "next", "previous"]);
    expect(all(false, moves)).toEqual(["next", null, "previous", null, "parent"]);
  });
  it("are the play button's: P always, and Space too while he talks", () => {
    expect(commandFor("P", true, false)).toBe("play");
    expect([commandFor("p", true, true), commandFor(" ", true, true)]).toEqual(["play", "play"]);
  });
  it("only move slides when they're held down", () => {
    expect(all(true, moves).map(canRepeat)).toEqual([false, false, false, true, true]);
  });
});

describe("markers", () => {
  const stages: [string, Size][] = [["1920x1080", { w: 1920, h: 1032 }], ["1440x900", { w: 1440, h: 852 }], ["1280x720", { w: 1280, h: 672 }], ["beside the chat", { w: 900, h: 672 }]];
  const boxes: Record<string, BBox> = {
    "a phrase": [0.2, 0.4, 0.35, 0.44], "one short word": [0.5, 0.5, 0.515, 0.53], "a paragraph": [0.07, 0.3, 0.6, 0.6],
    top: [0.3, 0, 0.6, 0.08], bottom: [0.3, 0.92, 0.6, 1], left: [0, 0.4, 0.1, 0.5], right: [0.9, 0.4, 1, 0.5],
    "top left": [0, 0, 0.1, 0.1], "bottom right": [0.9, 0.9, 1, 1], "a full column": [0.6, 0, 1, 1], "a full row": [0, 0.4, 1, 0.6],
  };

  describe.each(stages)("%s", (_, stage) => {
    const slide = fitCanvas(stage);
    const margin = (88 / 1920) * slide.w;
    const onStageAll = (places: Rect[]) => {
      for (const [i, p] of places.entries()) {
        expect(p.x >= 0 && p.y >= 0 && p.x + p.w <= stage.w && p.y + p.h <= stage.h).toBe(true);
        expect(places.some((q, j) => j !== i && overlaps(p, q))).toBe(false);
      }
    };

    it.each(Object.entries(boxes))("%s: up to eight on the same spot are in the margin, apart, level with it and off it", (_, box) => {
      const anchor = onStage(box, slide);
      for (const count of [1, 3, 8]) {
        const places = placeTabs(Array.from({ length: count }, () => ({ anchor, w: 28 })), stage);
        onStageAll(places);
        for (const p of places) {
          expect(overlaps(p, anchor)).toBe(false);
          expect(p.x + p.w <= slide.x + margin || p.x >= slide.x + slide.w - margin).toBe(true);
          expect(p.y < anchor.y + anchor.h + count * 26 && p.y + p.h > anchor.y - count * 26).toBe(true);
        }
      }
    });

    it("keeps off what other questions are about", () => {
      const spots = [[0, 0.3, 0.1, 0.4], [0.06, 0.41, 0.3, 0.45], [0.06, 0.28, 0.2, 0.31]].map((b) => onStage(b as BBox, slide));
      for (const p of placeTabs(spots.map((anchor) => ({ anchor, w: 28 })), stage)) expect(spots.some((a) => overlaps(p, a))).toBe(false);
    });

    it("stays on the stage for a selection that is the whole slide", () => {
      onStageAll(placeTabs([0, 1, 2].map(() => ({ anchor: onStage([0, 0, 1, 1], slide), w: 28 })), stage));
    });

    it("doesn't move the ones that are there when another question is asked", () => {
      const spots = [boxes["a phrase"], boxes["one short word"], boxes["a phrase"]].map((b) => ({ anchor: onStage(b, slide), w: 28 }));
      expect(placeTabs(spots, stage).slice(0, 2)).toEqual(placeTabs(spots.slice(0, 2), stage));
    });
  });
});
