import Matter from "matter-js";
import { describe, expect, it } from "vitest";
import { dropPile, LEAN } from "../../components/front/drop";

/** The first view as Chromium lays it out in these windows: [window, width, floor, demo, "Enter the tutorial", "Watch the demo video"]. */
type R = [number, number, number, number];
const VIEWS: [string, number, number, R, R, R][] = [
  ["1200x640", 1200, 493.6, [328, 0, 544, 333.6], [289.5, 353.6, 267.2, 68], [572.7, 353.6, 337.8, 68]],
  ["1200x800", 1200, 643.2, [271, 36.6, 658, 402], [289.5, 458.6, 267.2, 68], [572.7, 458.6, 337.8, 68]],
  ["1280x600", 1280, 493.6, [368, 0, 544, 333.6], [329.5, 353.6, 267.2, 68], [612.7, 353.6, 337.8, 68]],
  ["1280x720", 1280, 562.1, [368, 34.3, 544, 333.6], [329.5, 387.8, 267.2, 68], [612.7, 387.8, 337.8, 68]],
  ["1280x800", 1280, 636.5, [311, 33.2, 658, 402], [329.5, 455.2, 267.2, 68], [612.7, 455.2, 337.8, 68]],
  ["1366x768", 1366, 599.5, [380.7, 32.4, 604.7, 370], [372.5, 422.3, 267.2, 68], [655.7, 422.3, 337.8, 68]],
  ["1440x900", 1440, 716, [307.7, 18, 824.7, 502], [409.5, 540, 267.2, 68], [692.7, 540, 337.8, 68]],
  ["1536x864", 1536, 675.5, [385.7, 17.6, 764.7, 466], [457.5, 503.6, 267.2, 68], [740.7, 503.6, 337.8, 68]],
  ["1680x1050", 1680, 848.5, [376, 45.8, 928, 564], [529.5, 629.8, 267.2, 68], [812.7, 629.8, 337.8, 68]],
  ["1920x1080", 1920, 876.8, [496, 58.4, 928, 564], [649.5, 642.4, 267.2, 68], [932.7, 642.4, 337.8, 68]],
  ["2560x1440", 2560, 1236, [816, 236, 928, 564], [969.5, 820, 267.2, 68], [1252.7, 820, 337.8, 68]],
];
const box = ([x, y, w, h]: R) => ({ x, y, w, h });

describe("the front page's two buttons", () => {
  // They fall onto a bed of shapes, and stay as they are once they may be pressed (Shapes.tsx, after 2.2 s).
  it.each(VIEWS)("come to rest in a window of %s with only a small lean, under the demo and beside each other", (_, W, floor, demo, tutorial, video) => {
    const { engine, keys } = dropPile({ W, floor, demo: box(demo), buttons: [box(tutorial), box(video)] });
    for (let i = 0; i < 132; i++) {
      Matter.Engine.update(engine, 1000 / 60);
      for (const { body } of keys) expect(Math.abs(body.angle)).toBeLessThanOrEqual(LEAN);
    }
    const [left, right] = keys.map(({ body }) => body.bounds);
    expect(left.max.x).toBeLessThan(right.min.x + 6);
    for (const b of [left, right]) {
      expect(b.min.y).toBeGreaterThan(demo[1] + demo[3] - 3);
      expect(b.max.y).toBeLessThan(floor);
    }
  });
});
