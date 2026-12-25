// The student's pen (lib/board/ink.ts): what a line of theirs is called, and how it goes onto the board.
import { describe, expect, it } from "vitest";
import { afterPen, cellsAround, headFor, lookOf, penSketch, seenAs, thin, wholeDrawing, type Near } from "@/lib/board/ink";
import { layoutSketch, newSketch, type Pt } from "@/lib/board/sketch";
import type { BoardEvent, BoardThing, Sketch } from "@/lib/board/types";
import { savedOf, savedThingSchema } from "@/lib/widgets/saved";

const ringAt = (x: number, y: number, rx: number, ry: number): Pt[] => Array.from({ length: 40 }, (_, i) => [x + rx * Math.cos((i / 37) * 2 * Math.PI), y + ry * Math.sin((i / 37) * 2 * Math.PI)]);
const straight = (a: Pt, b: Pt): Pt[] => Array.from({ length: 20 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 19, a[1] + ((b[1] - a[1]) * i) / 19 + Math.sin(i) * 0.8]);
const near: Near[] = [
  { name: "f1", box: { x: 0, y: 0, w: 300, h: 60 } }, { name: '"2x" in f1', box: { x: 100, y: 12, w: 40, h: 34 } },
  { name: "s1", box: { x: 0, y: 200, w: 600, h: 300 } }, { name: "s1.ball", box: { x: 80, y: 300, w: 60, h: 60 } }, { name: "s1.wall", box: { x: 400, y: 220, w: 10, h: 250 } },
];

describe("what a line looks like", () => {
  it("knows a ring, a line, an arrow in one stroke, a tick and a dot", () => {
    expect(lookOf(ringAt(100, 100, 50, 20))).toBe("ring");
    expect(lookOf(straight([0, 0], [200, 20]))).toBe("line");
    expect(lookOf([...straight([0, 0], [200, 0]), [180, -14], [200, 0], [182, 14]])).toBe("arrow");
    expect(lookOf([[0, 0], [5, 10], [10, 20], [20, 0], [35, -30]])).toBe("tick");
    expect(lookOf([[10, 10], [11, 11]])).toBe("dot");
    // A straight shaft is two points once it is thinned.
    expect(lookOf([[0, 0], [100, 0], [86, -10], [100, 0], [86, 10]])).toBe("arrow");
  });
});

describe("what it is about", () => {
  it("names what a ring holds, by its finest name", () => {
    expect(seenAs(ringAt(120, 28, 34, 26), near)).toBe('a ring around "2x" in f1');
    expect(seenAs(ringAt(110, 330, 50, 48), near)).toBe("a ring around s1.ball");
    expect(seenAs(ringAt(150, 30, 190, 60), near)).toBe("a ring around f1");
    expect(seenAs(ringAt(900, 900, 40, 40), near)).toBe("a ring around an empty part of the board");
  });
  it("tells a line under words from one through them, and says what an arrow goes from and to", () => {
    expect(seenAs(straight([98, 50], [142, 50]), near)).toBe('a line under "2x" in f1');
    expect(seenAs(straight([95, 29], [145, 29]), near)).toBe('a line through "2x" in f1');
    expect(seenAs([...straight([130, 330], [398, 340]), [380, 326], [398, 340], [380, 352]], near)).toBe("an arrow from s1.ball to s1.wall");
  });
});

it("knows the head that comes after its line, at either end, and nothing else as one", () => {
  const line = { path: straight([130, 330], [398, 340]), seen: "a line from s1.ball to s1.wall" };
  expect(headFor([[380, 326], [399, 341], [380, 354]], line)).toBe("an arrow from s1.ball to s1.wall");
  expect(headFor([[150, 318], [129, 331], [148, 346]], line)).toBe("an arrow from s1.wall to s1.ball");
  expect(headFor([[380, 326], [399, 341], [380, 354]], { ...line, seen: "a curved line from s1.ball to s1.wall" })).toBe("a curved arrow from s1.ball to s1.wall");
  expect(headFor([[250, 300], [260, 330], [270, 300]], line)).toBe(null);
  expect(headFor(straight([398, 340], [480, 340]), line)).toBe(null);
  expect(headFor([[380, 326], [399, 341]], { ...line, seen: "a ring around s1.ball" })).toBe(null);
});

it("keeps a line's shape in few points", () => {
  const path = ringAt(100, 100, 80, 50).flatMap((p, i, all) => { const q = all[i + 1] ?? p; return Array.from({ length: 20 }, (_, k): Pt => [p[0] + ((q[0] - p[0]) * k) / 20, p[1] + ((q[1] - p[1]) * k) / 20]); });
  const few = thin(path);
  expect(few.length).toBeLessThan(80);
  expect(lookOf(few)).toBe("ring");
});

describe("on the board", () => {
  const drew = (id: string, stroke: string, path: number[][], rect: ReturnType<typeof cellsAround> | null = null): Extract<BoardEvent, { type: "drew" }> => ({ type: "drew", id, rect, stroke: { id: stroke, path, seen: "a line" } });
  const thing = (item: BoardThing["item"]): BoardThing => ({ id: item.id, item, rect: { col: 1, row: 1, w: 7, h: 9 }, status: "ready", error: null, turn: 1 });

  it("starts a drawing of their own on an empty part, makes it bigger without moving what's there, and takes it away when all is rubbed out", () => {
    const rect = cellsAround({ x: 210, y: 210, w: 60, h: 40 });
    let things = afterPen([], drew("yours1", "pen1", [[10, 10], [60, 40]], rect), 2);
    expect(things[0]).toMatchObject({ id: "yours1", rect, item: { kind: "pen", units: [rect.w * 100 - 28, rect.h * 40 - 28] } });
    const bigger = { col: rect.col - 1, row: rect.row - 2, w: rect.w + 1, h: rect.h + 2 };
    things = afterPen(things, drew("yours1", "pen2", [[1, 1], [5, 5]], bigger), 2);
    // One column further left and two rows further up: the first line is 100 and 80 pixels further in.
    expect((things[0].item as Sketch).strokes[0]).toMatchObject({ id: "pen1", path: [[110, 90], [160, 120]] });
    expect(layoutSketch(things[0].item as Sketch).lines.map((l) => l.id)).toEqual(["pen1", "pen2"]);
    things = afterPen(things, { type: "rubbed", id: "yours1", stroke: "pen1" }, 2);
    expect(things).toHaveLength(1);
    expect(afterPen(things, { type: "rubbed", id: "yours1", stroke: "pen2" }, 2)).toEqual([]);
  });

  it.each([["left of", -60, 150], ["right of", 1222, 150], ["above", 500, -30], ["across", -50, 150, 1290]])("keeps a line drawn %s the columns, and all of it is there when it is saved", (_, x, y, long = 30) => {
    const rect = cellsAround({ x, y, w: long, h: 10 });
    expect(rect.col).toBeGreaterThanOrEqual(1);
    expect(rect.row).toBeGreaterThanOrEqual(1);
    expect(rect.w).toBeGreaterThanOrEqual(1);
    expect(rect.h).toBeGreaterThanOrEqual(1);
    expect(rect.col + rect.w).toBeLessThanOrEqual(13);
    const at = (px: number, py: number) => [px - (rect.col - 1) * 100 - 14, py - (rect.row - 1) * 40 - 14];
    const [thing] = afterPen([], drew("yours1", "pen1", [at(x, y), at(x + long, y + 10)], rect), 2), saved = savedOf(thing.item);
    expect(savedThingSchema.safeParse(saved).error?.issues).toBeUndefined();
    if (saved.type !== "sketch" || saved.strokes[0].draw !== "pen") throw new Error("not a drawing");
    const [w, h] = saved.units;
    for (const [px, py] of saved.strokes[0].path) expect(px > 2 && px < w - 2 && py > 2 && py < h - 2, JSON.stringify([px, py, w, h])).toBe(true);
  });
  it("leaves a drawing with all its lines on it as it is", () => {
    const [thing] = afterPen([], drew("yours1", "pen1", [[10, 10], [60, 40]], cellsAround({ x: 210, y: 210, w: 60, h: 40 })), 2);
    expect(wholeDrawing(thing.item as Sketch)).toBe(thing.item);
  });
  it("puts a line on a sketch of his among its strokes, and one on a text among its marks", () => {
    const his = thing(newSketch({ id: "s1", place: { where: "next", of: null, col: null, row: null, w: 7, h: null }, units: [10, 6], strokes: [{ id: "a", draw: "line", points: [[1, 1], [9, 1]] }] }));
    const text = thing({ type: "write", id: "t1", kind: "text", text: "words", place: { where: "next", of: null, col: null, row: null, w: 7, h: null } });
    let things = afterPen([his, text], drew("s1", "pen1", [[1, 2], [3, 2]]), 1);
    things = afterPen(things, drew("t1", "pen2", [[1, 2], [3, 2]]), 1);
    expect((things[0].item as Sketch).strokes.map((s) => s.id)).toEqual(["a", "pen1"]);
    expect(things[1].item.marks).toMatchObject([{ by: "student", id: "pen2" }]);
    // A drawing of his keeps its size when they draw over its edge, and he can't be rubbed out with their pen.
    expect(layoutSketch(things[0].item as Sketch).box).toEqual(layoutSketch(his.item as Sketch).box);
    expect(afterPen(things, { type: "rubbed", id: "s1", stroke: "a" }, 1)).toEqual(things);
    expect(penSketch("x", { col: 1, row: 1, w: 2, h: 2 }, { id: "p", draw: "pen", path: [[0, 0]], seen: "" }).kind).toBe("pen");
  });
});
