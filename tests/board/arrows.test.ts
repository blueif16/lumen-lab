// The way an arrow of his takes from one thing on the board to another (components/board/Arrows.tsx).
import { describe, expect, it } from "vitest";
import { arrowBetween } from "@/components/board/Arrows";
import type { Box, Pt } from "@/lib/board/sketch";

const over = (way: readonly Pt[], b: Box) => way.filter(([x, y]) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h).length;

describe("an arrow from thing to thing", () => {
  it("goes over the rest of a formula, not through it, from a term in its middle", () => {
    // "a = [g sin t] - mu g cos t", and a label far to the left and below.
    const line: Box = { x: 700, y: 80, w: 320, h: 40 }, term: Box = { x: 765, y: 75, w: 105, h: 50 }, label: Box = { x: 200, y: 260, w: 90, h: 30 };
    const [way, head] = arrowBetween(term, label, [line], [], "s");
    expect(over(way, { ...line, w: term.x - line.x - 6 })).toBe(0);
    // It ends beside the label, with its head there.
    const [x, y] = way.at(-1)!;
    expect(Math.max(label.x - x, x - label.x - label.w, label.y - y, y - label.y - label.h)).toBeLessThan(16);
    expect(Math.hypot(head[1][0] - x, head[1][1] - y)).toBeLessThan(6);
  });
  it("goes round a drawing when the way round isn't much longer", () => {
    const wall: Pt[] = Array.from({ length: 11 }, (_, i) => [300, 100 + i * 10]), from: Box = { x: 100, y: 160, w: 60, h: 40 }, to: Box = { x: 440, y: 160, w: 60, h: 40 };
    const crossing = (way: readonly Pt[]) => wall.filter(([x, y]) => way.some(([p, q]) => Math.hypot(p - x, q - y) < 10)).length;
    expect(crossing(arrowBetween(from, to, [], [], "s")[0])).toBeGreaterThan(0);
    expect(crossing(arrowBetween(from, to, [], wall.flatMap(([x, y]): Pt[] => [[x, y], [x + 6, y], [x - 6, y]]), "s")[0])).toBe(0);
  });
  it("is straight between neighbours", () => {
    const [way] = arrowBetween({ x: 100, y: 100, w: 80, h: 40 }, { x: 300, y: 100, w: 80, h: 40 }, [], [], "s");
    for (const [x, y] of way) { expect(x).toBeGreaterThan(178); expect(x).toBeLessThan(300); expect(Math.abs(y - 120)).toBeLessThan(20); }
  });
});
