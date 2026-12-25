// The outside every thing shares (docs/design/widgets.md, "Decided"): resizing in whole columns and rows, making room for a
// thing that got bigger where it is, and the four text sizes.
import { describe, expect, it } from "vitest";
import { makeRoom, overlaps, resizeRect, type Placed } from "@/lib/board/place";
import { sizeOf, stepSize, TYPE_SCALE } from "@/lib/board/sizes";
import { TEXT_SIZES } from "@/lib/board/types";
import { layoutSketch } from "@/lib/board/sketch";
import type { Sketch } from "@/lib/board/types";
import { canonical, kindOf, savedOf, sketchOf, titleOf } from "@/lib/widgets/saved";

const at = (id: string, col: number, row: number, w: number, h: number): Placed => ({ id, rect: { col, row, w, h } });

describe("resizing", () => {
  it("keeps the top left corner and goes in whole columns and rows", () => {
    expect(resizeRect({ col: 3, row: 5, w: 4, h: 6 }, 6.4, 8.6)).toEqual({ col: 3, row: 5, w: 6, h: 9 });
  });
  it("is never smaller than one cell, nor wider than what is left of its row", () => {
    expect(resizeRect({ col: 9, row: 1, w: 2, h: 3 }, 8, 0)).toEqual({ col: 9, row: 1, w: 4, h: 1 });
    expect(resizeRect({ col: 1, row: 1, w: 2, h: 3 }, -3, -2)).toEqual({ col: 1, row: 1, w: 1, h: 1 });
  });
  it("keeps text at least as tall as its words, and taller when they pull it taller", () => {
    expect(resizeRect({ col: 1, row: 1, w: 6, h: 3 }, 4, 2, 5)).toEqual({ col: 1, row: 1, w: 4, h: 5 });
    expect(resizeRect({ col: 1, row: 1, w: 6, h: 3 }, 6, 7, 3)).toEqual({ col: 1, row: 1, w: 6, h: 7 });
  });
  it("stops at 40 rows unless the words need more", () => {
    expect(resizeRect({ col: 1, row: 1, w: 6, h: 3 }, 6, 90).h).toBe(40);
    expect(resizeRect({ col: 1, row: 1, w: 6, h: 3 }, 6, 2, 44).h).toBe(44);
  });
});

describe("making room", () => {
  it("moves down only what the bigger thing now covers, as little as it can", () => {
    // q grew from 4 rows to 7: t right below it moves down 3 rows; n beside q, and h above it, stay.
    const others = [at("h", 1, 1, 12, 2), at("n", 9, 3, 4, 2), at("t", 1, 7, 8, 3)];
    expect(makeRoom(at("q", 1, 3, 8, 7), others)).toEqual([at("t", 1, 10, 8, 3)]);
  });
  it("pushes on: whatever a moved thing lands on moves down too, and nothing ends up overlapping", () => {
    const fixed = at("q", 1, 1, 12, 6);
    const others = [at("a", 1, 4, 6, 3), at("b", 1, 7, 6, 2), at("c", 7, 7, 6, 2), at("d", 1, 20, 12, 2)];
    const moved = makeRoom(fixed, others);
    expect(moved).toEqual([at("a", 1, 7, 6, 3), at("b", 1, 10, 6, 2)]);
    const after = [fixed, ...others.map((o) => moved.find((m) => m.id === o.id) ?? o)];
    for (const x of after) for (const y of after) if (x.id < y.id) expect(overlaps(x.rect, y.rect), `${x.id} and ${y.id}`).toBe(false);
  });
  it("moves nothing when nothing is covered", () => {
    expect(makeRoom(at("q", 1, 1, 6, 4), [at("a", 7, 1, 6, 4), at("b", 1, 5, 12, 2)])).toEqual([]);
  });
});

describe("text sizes", () => {
  it("are the same four steps for every thing, m being the kind's own", () => {
    expect(TEXT_SIZES).toEqual(["s", "m", "l", "xl"]);
    expect(TYPE_SCALE.m).toBe(1);
    expect(TEXT_SIZES.map((s) => TYPE_SCALE[s])).toEqual([...TEXT_SIZES.map((s) => TYPE_SCALE[s])].sort((a, b) => a - b));
    expect(sizeOf(undefined)).toBe("m");
  });
  it("step up and down, and stop at the ends", () => {
    expect(stepSize(undefined, 1)).toBe("l");
    expect(stepSize("l", 1)).toBe("xl");
    expect(stepSize("xl", 1)).toBeNull();
    expect(stepSize("s", -1)).toBeNull();
    expect(stepSize("m", -1)).toBe("s");
  });
});

describe("what the library keeps of a thing", () => {
  const place = { where: "next", of: null, col: null, row: null, w: 6, h: null } as const;
  it("is what it shows and its size, never its place", () => {
    expect(savedOf({ type: "write", id: "f1", place, kind: "formula", text: "E = mc^2", size: "xl" })).toEqual({ type: "write", kind: "formula", text: "E = mc^2", size: "xl" });
    const widget = { kind: "quiz" as const, title: "Q", data: {} };
    expect(savedOf({ type: "widget", id: "q1", place: { ...place, h: 8 }, widget })).toEqual({ type: "widget", widget });
  });
  it("is every stroke of a drawing, which can be drawn again as it was", () => {
    const sketch: Sketch = { type: "sketch", kind: "sketch", id: "s1", place: { ...place, w: 7 }, units: [12, 7], size: "l", marks: [{ by: "him", how: "ring", part: "ball", words: null, to: null }], strokes: [{ id: "ball", draw: "circle", at: [4, 3], r: 1, label: "a **ball**", n: 0 }] };
    const saved = savedOf(sketch);
    expect(saved).toEqual({ type: "sketch", kind: "sketch", units: [12, 7], w: 7, size: "l", strokes: sketch.strokes });
    expect(kindOf(saved)).toBe("sketch");
    expect(titleOf(saved)).toBe("a ball");
    if (saved.type !== "sketch") throw new Error("not a drawing");
    expect(layoutSketch(sketchOf(saved)).lines).toEqual(layoutSketch(sketch).lines);
  });
  it("is written the same way every time, m the same as no size", () => {
    expect(JSON.stringify(canonical({ size: "m", text: "a", kind: "note", type: "write" } as never))).toBe(JSON.stringify({ type: "write", kind: "note", text: "a" }));
  });
  it("is named and sorted by its own kind", () => {
    expect(kindOf({ type: "write", kind: "heading", text: "x" })).toBe("heading");
    expect(titleOf({ type: "write", kind: "text", text: "**Short** one" })).toBe("Short one");
  });
});
