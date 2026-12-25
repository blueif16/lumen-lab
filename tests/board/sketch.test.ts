// Drawing by hand (lib/board/sketch.ts): what a sketch written in its own terms comes out as.
import { describe, expect, it } from "vitest";
import { readFormula } from "@/lib/board/formula";
import { changedBy, layoutSketch, lengthOf, newSketch, sketchHeight, withStrokes, type Box } from "@/lib/board/sketch";
import type { Place, Sketch, Stroke } from "@/lib/board/types";

const place: Place = { where: "next", of: null, col: null, row: null, w: 7, h: null };
const sketch = (strokes: Stroke[], units = [14, 9]) => newSketch({ id: "s1", place, units, strokes });
const lay = (strokes: Stroke[], units?: number[]) => layoutSketch(sketch(strokes, units));
const line = (l: ReturnType<typeof layoutSketch>, id: string) => l.lines.find((x) => x.id === id)!;
const first = (l: ReturnType<typeof layoutSketch>, id: string) => line(l, id).runs[0][0];
const last = (l: ReturnType<typeof layoutSketch>, id: string) => line(l, id).runs[0].at(-1)!;
const near = (a: readonly number[], b: readonly number[], by = 2) => expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${a} and ${b}`).toBeLessThan(by);
const apart = (a: Box, b: Box) => a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;

const ramp: Stroke = { id: "ramp", draw: "polygon", points: [[1, 8], [12.5, 8], [12.5, 2.2]] };

describe("places", () => {
  it("ties strokes to each other by name, also to one further down", () => {
    const l = lay([
      { id: "up", draw: "arrow", points: ["a.top", { of: "a.top", dx: 0, dy: -2 }] },
      { id: "a", draw: "box", points: [[2, 4], [6, 7]] },
      { id: "side", draw: "line", points: ["ramp.3", "ramp.1-3"] },
      ramp,
    ]);
    expect(l.dropped).toEqual([]);
    near(first(l, "up"), [4 * l.unit, 4 * l.unit]);
    near(last(l, "up"), [4 * l.unit, 2 * l.unit]);
    near(last(l, "side"), [6.75 * l.unit, 5.1 * l.unit]);
  });

  it("ends an arrow between two closed strokes on their outlines", () => {
    const l = lay([{ id: "a", draw: "circle", at: [2, 4], r: 1 }, { id: "b", draw: "box", points: [[8, 3], [12, 5]] }, { id: "ab", draw: "arrow", points: ["a", "b"] }]);
    expect(first(l, "ab")[0]).toBeGreaterThan(3 * l.unit);
    expect(first(l, "ab")[0]).toBeLessThan(3 * l.unit + 12);
    expect(last(l, "ab")[0]).toBeGreaterThan(8 * l.unit - 12);
    expect(last(l, "ab")[0]).toBeLessThan(8 * l.unit);
  });

  it("bends two arrows there and back apart", () => {
    const l = lay([{ id: "a", draw: "circle", at: [2, 4], r: 1 }, { id: "b", draw: "circle", at: [11, 4], r: 1 }, { id: "ab", draw: "arrow", points: ["a", "b"] }, { id: "ba", draw: "arrow", points: ["b", "a"] }]);
    const middle = (id: string) => line(l, id).runs[0][Math.floor(line(l, id).runs[0].length / 2)][1];
    expect(Math.abs(middle("ab") - middle("ba"))).toBeGreaterThan(20);
  });

  it("stands a box on a slope, turned with it, and takes numbers that all but hit a corner as that corner", () => {
    const l = lay([ramp, { id: "crate", draw: "box", rests: "ramp.1-3", w: 2, h: 1.4 }, { id: "l", draw: "line", points: [[1.1, 7.9], [12.4, 2.3]] }]);
    expect(l.dropped).toEqual([]);
    const pts = line(l, "crate").runs[0], foot = [6.75 * l.unit, 5.1 * l.unit];
    // Its foot is on the slope, and all of it is above.
    expect(Math.min(...pts.map((p) => Math.hypot(p[0] - foot[0], p[1] - foot[1])))).toBeLessThan(6);
    for (const [x, y] of pts) expect(y).toBeLessThan((8 - ((x / l.unit - 1) * 5.8) / 11.5) * l.unit + 3);
    near(first(l, "l"), [1 * l.unit, 8 * l.unit]);
    near(last(l, "l"), [12.5 * l.unit, 2.2 * l.unit]);
  });

  it("starts from a line of the student's, a ring with its inside or a line with its ends", () => {
    const ring = Array.from({ length: 30 }, (_, i) => [10 + 2 * Math.cos((i / 29) * 2 * Math.PI), 4 + 1.5 * Math.sin((i / 29) * 2 * Math.PI)]);
    const s = withStrokes(sketch([ramp]), [{ id: "pen1", draw: "pen", path: ring, seen: "a ring" }, { id: "pen2", draw: "pen", path: [[2, 2], [4, 2]], seen: "a line" }]);
    const l = layoutSketch(withStrokes(s, [{ id: "to", draw: "arrow", points: ["pen2.end", "pen1"], label: "look" }]));
    expect(l.dropped).toEqual([]);
    near(first(l, "to"), [4 * l.unit, 2 * l.unit]);
    expect(last(l, "to")[0]).toBeLessThan(8.6 * l.unit);
  });
  it("stands something about where he says on a line of several pieces", () => {
    const l = lay([{ id: "ground", draw: "line", points: [[1, 7], [5, 7], [9, 5], [13, 5]] }, { id: "hut", draw: "box", rests: "ground", at: [11, 4], w: 1.5, h: 1 }, { id: "stone", draw: "circle", rests: "ground", at: [7, 5], r: 0.5 }]);
    const hut = line(l, "hut").box;
    expect((hut.x + hut.w / 2) / l.unit).toBeCloseTo(11, 0);
    expect((hut.y + hut.h) / l.unit).toBeCloseTo(5, 0);
    expect(line(l, "stone").box.y / l.unit).toBeLessThan(5.6);
  });

  it("reads numbers on axes as values, upwards", () => {
    const l = lay([
      { id: "ax", draw: "axes", points: [[1, 8], [13, 1]], across: { label: "t", from: 0, to: 4 }, up: { label: "v", from: 0, to: 10 } },
      { id: "c", draw: "curve", on: "ax", fn: "2x" },
      { id: "p", draw: "dot", on: "ax", at: [2, 4], label: "here" },
      { id: "down", draw: "line", points: ["c.x=2", "ax.x=2"] },
    ]);
    expect(l.dropped).toEqual([]);
    const at = [7 * l.unit, (8 - 0.4 * 7) * l.unit];
    near(first(l, "down"), at);
    near(last(l, "down"), [7 * l.unit, 8 * l.unit]);
    expect(Math.abs(line(l, "p").box.x + line(l, "p").box.w / 2 - at[0])).toBeLessThan(3);
  });
});

describe("what goes wrong", () => {
  const why = (strokes: Stroke[]) => lay(strokes).dropped.map((d) => `${d.id}: ${d.why}`).join("\n");
  it("leaves out the stroke that misses, says what there is, and draws the rest", () => {
    const l = lay([ramp, { id: "f", draw: "arrow", points: ["crate", [3, 3]] }]);
    expect(l.lines.map((x) => x.id)).toEqual(["ramp"]);
    expect(l.dropped[0].why).toContain('there is no "crate" in s1; it has ramp');
    expect(why([ramp, { id: "f", draw: "arrow", points: ["ramp.4", [3, 3]] }])).toContain("ramp has no \"4\"; it has 3 corners");
    expect(why([{ id: "a", draw: "line", points: ["b", [1, 1]] }, { id: "b", draw: "line", points: ["a", [2, 2]] }])).toMatch(/each start from the other|couldn't be drawn/);
  });
  it("names the field a stroke needs", () => {
    expect(why([{ id: "c", draw: "circle", at: [3, 3] }])).toContain('"r"');
    expect(why([{ id: "c", draw: "curve", fn: "x^2" }])).toContain('"on"');
    expect(why([{ id: "ax", draw: "axes", points: [[1, 8], [13, 1]] }])).toContain('"across" and "up"');
  });
  it("says when a value is off the axes, and when a curve is", () => {
    const ax: Stroke = { id: "ax", draw: "axes", points: [[1, 8], [13, 1]], across: { label: "t", from: 0, to: 4 }, up: { label: "v", from: 0, to: 10 } };
    expect(why([ax, { id: "p", draw: "dot", on: "ax", at: [9, 4] }])).toContain("x is 9, but ax goes from 0 to 4");
    expect(why([ax, { id: "c", draw: "curve", on: "ax", fn: "x + 40" }])).toContain("stays outside ax");
  });
  it("makes the sketch bigger where a stroke leaves it, and says so", () => {
    const l = lay([ramp, { id: "far", draw: "line", points: [[12, 3], [18, 3]] }]);
    expect(l.box.x + l.box.w).toBeGreaterThanOrEqual(18 * l.unit);
    expect(l.notes.join()).toContain("far leaves s1 at the right, to x = 18");
  });
  it("leaves out a stroke that is far outside, so that one slip doesn't shrink the rest to nothing", () => {
    const l = lay([ramp, { id: "slip", draw: "line", points: [[12, 3], [130, 3]] }, { id: "down", draw: "arrow", points: ["ramp.3", { of: "ramp.3", dx: 0, dy: 60 }] }, { id: "sun", draw: "circle", at: [5, 5], r: 80 }]);
    expect(l.lines.map((x) => x.id)).toEqual(["ramp"]);
    expect(l.dropped.map((d) => d.why)).toEqual(["[130, 3] is far outside s1, which is 14 by 9 units", "0 right and 60 down of ramp.3 is far outside s1, which is 14 by 9 units", "it goes far outside s1, which is 14 by 9 units"]);
    expect(l.fit).toBe(lay([ramp]).fit);
  });
});

describe("labels", () => {
  it("find a place of their own, off the lines and off each other, in any language", () => {
    for (const words of [["Gewichtskraft", "Normalkraft", "Hangabtriebskraft"], ["重力", "支持力", "沿斜面向下的分力"], ["$mg$", "$N$", "$mg\\sin\\theta$"]]) {
      const l = lay([
        ramp, { id: "crate", draw: "box", rests: "ramp.1-3", w: 2.4, h: 1.6 },
        { id: "g", draw: "arrow", points: ["crate.center", { of: "crate.center", dx: 0, dy: 3 }], label: words[0] },
        { id: "n", draw: "arrow", points: ["crate.top", "crate.top+2"], label: words[1] },
        { id: "s", draw: "arrow", points: ["crate.left", { of: "crate.left", dx: -2.4, dy: 1.2 }], label: words[2] },
      ]);
      const boxes = l.lines.flatMap((x) => x.labels.map((y) => y.box));
      expect(boxes).toHaveLength(3);
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(apart(a, b), `${words[0]}`).toBe(true)));
      for (const b of boxes) expect(b.x >= l.box.x && b.x + b.w <= l.box.x + l.box.w + 1 && b.y >= l.box.y && b.y + b.h <= l.box.y + l.box.h + 1).toBe(true);
    }
  });
  it("stay where they are when more is drawn or something is rubbed out", () => {
    const s = sketch([{ id: "a", draw: "line", points: [[1, 4], [12, 4]], label: "ground" }, { id: "b", draw: "dot", at: [6, 2], label: "here" }]);
    const was = layoutSketch(s), more = layoutSketch(withStrokes(s, [{ id: "c", draw: "line", points: [[1, 7], [12, 7]], label: "below it" }]));
    expect(line(more, "a").labels).toEqual(line(was, "a").labels);
    expect(line(more, "b").labels).toEqual(line(was, "b").labels);
    const less = layoutSketch(changedBy(s, { type: "rub", id: "s1", strokes: ["b"] }) as Sketch);
    expect(less.lines.map((x) => x.id)).toEqual(["a"]);
    expect(line(less, "a").labels).toEqual(line(was, "a").labels);
  });
  it("stand clear of the boxes a short arrow goes between, however long they are", () => {
    for (const words of ["gibt ab", "wird umgewandelt in", "释放出二氧化碳"]) {
      const l = lay([
        { id: "a", draw: "box", points: [[1, 3], [5, 5]] }, { id: "b", draw: "box", points: [[6.2, 3], [10.2, 5]] }, { id: "ab", draw: "arrow", points: ["a", "b"], label: words },
      ]), at = line(l, "ab").labels[0].box;
      for (const id of ["a", "b"]) expect(apart(at, line(l, id).box), `${words}: ${JSON.stringify([at, line(l, id).box])}`).toBe(true);
    }
  });
  it("take the room of what was rubbed out before, and rubbing out moves nothing", () => {
    const s = sketch([{ id: "a", draw: "line", points: [[1, 4], [12, 4]], label: "ground" }, { id: "wide", draw: "line", points: [[12, 5], [16, 5]] }]);
    const rubbed = changedBy(s, { type: "rub", id: "s1", strokes: ["a", "wide"] }) as Sketch;
    expect(layoutSketch(rubbed).box).toEqual(layoutSketch(s).box);
    const again = layoutSketch(withStrokes(rubbed, [{ id: "b", draw: "line", points: [[1, 4], [12, 4]], label: "ground" }]));
    expect(line(again, "b").labels[0].box).toEqual(line(layoutSketch(s), "a").labels[0].box);
  });
  it("make room when a new line would run through them", () => {
    const s = sketch([{ id: "a", draw: "line", points: [[1, 4], [12, 4]], label: "ground" }]), was = line(layoutSketch(s), "a").labels[0].box, u = layoutSketch(s).unit;
    const through: Stroke = { id: "c", draw: "line", points: [[(was.x - 20) / u, (was.y + was.h / 2) / u], [(was.x + was.w + 20) / u, (was.y + was.h / 2) / u]] };
    const now = layoutSketch(withStrokes(s, [through])), at = line(now, "a").labels[0].box;
    for (const [x, y] of line(now, "c").runs[0]) expect(x > at.x && x < at.x + at.w && y > at.y && y < at.y + at.h).toBe(false);
  });
  it("get a wider box when they need it, and everything tied to the box goes along", () => {
    const l = lay([
      { id: "a", draw: "box", points: [[4, 1], [8, 2.6]], label: "Rechtsausschussberatung" }, { id: "b", draw: "box", points: [[4, 5], [8, 6.6]], label: "Rat" },
      { id: "ab", draw: "arrow", points: ["a", "b"] }, { id: "edge", draw: "line", points: ["a.right", [13, 1]] },
    ]), a = line(l, "a"), words = a.labels[0].box;
    expect(a.box.w).toBeGreaterThan(4 * l.unit);
    expect(words.x > a.box.x && words.x + words.w < a.box.x + a.box.w).toBe(true);
    expect(line(l, "b").box.w).toBeCloseTo(4 * l.unit, -1);
    expect(line(l, "edge").runs[0][0][0]).toBeCloseTo(a.box.x + a.box.w, -1);
  });
  it("never break in the middle of a word", () => {
    const l = lay([{ id: "a", draw: "line", points: [[1, 4], [13, 4]], label: "Geschwindigkeitsbegrenzungsschild" }]), label = line(l, "a").labels[0];
    expect(label.box.h).toBeLessThan(label.font * 1.5);
    expect(label.maxWidth).toBeGreaterThanOrEqual(label.box.w);
  });
  it("go inside a box they fit in, and an arrow from its middle starts beside the word", () => {
    const l = lay([{ id: "b", draw: "box", points: [[3, 2], [9, 5]], label: "crate" }, { id: "w", draw: "arrow", points: ["b.center", { of: "b.center", dx: 0, dy: 4 }] }]);
    const word = line(l, "b").labels[0].box;
    expect(word.y).toBeGreaterThan(2 * l.unit);
    expect(first(l, "w")[1]).toBeGreaterThan(word.y + word.h);
  });
});

it("draws a hand's line: near the true one, never far off, its ends exact", () => {
  const l = lay([{ id: "a", draw: "line", points: [[1, 4], [13, 4]] }]);
  for (const [, y] of line(l, "a").runs[0]) expect(Math.abs(y - 4 * l.unit)).toBeLessThan(3);
  near(first(l, "a"), [1 * l.unit, 4 * l.unit], 0.01);
  expect(line(l, "a").length).toBeCloseTo(lengthOf(line(l, "a").runs[0]), 5);
});
it("grows and shrinks as a whole", () => {
  const s = sketch([ramp]);
  expect(sketchHeight(s, 1000) - 28).toBeCloseTo(((sketchHeight(s, 500) - 28) * (1000 - 28)) / (500 - 28), 3);
});

describe("formulas of curves", () => {
  const at = (text: string, x: number) => { const f = readFormula(text); if (typeof f === "string") throw new Error(f); return f(x); };
  it("reads them the way people and models write them", () => {
    expect(at("x^2 / 4", 4)).toBe(4);
    expect(at("y = 2x + 1", 3)).toBe(7);
    expect(at("-x^2 + 4", 1)).toBe(3);
    expect(at("3 sin(2x)", 0)).toBeCloseTo(0);
    expect(at("10 e^(-0.5x)", 0)).toBe(10);
    expect(at("10*exp(-x/2)", 2)).toBeCloseTo(10 / Math.E);
    expect(at("100/(1+e^(-x))", 0)).toBe(50);
    expect(at("sqrt(x)", 9)).toBe(3);
    expect(at("|x - 2|", 0)).toBe(2);
    expect(at("x²", 3)).toBe(9);
    expect(at("2^x", 3)).toBe(8);
  });
  it("says what it can't read, and never runs it", () => {
    expect(typeof readFormula("alert(1)")).toBe("string");
    expect(typeof readFormula("x.constructor")).toBe("string");
    expect(typeof readFormula("2 +")).toBe("string");
    expect(typeof readFormula("a x + b")).toBe("string");
  });
});
