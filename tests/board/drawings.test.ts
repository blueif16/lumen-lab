// Ten drawings from different subjects (./drawings.ts) go through the same checks as his: everything finds its place, and
// nothing is left out.
import { describe, expect, it } from "vitest";
import { changedBy, layoutSketch, newSketch, sketchSeconds, splitPart } from "@/lib/board/sketch";
import { boardItemSchema, type AnyThing } from "@/lib/board/types";
import { BOARDS } from "./drawings";

describe.each(BOARDS.map((b) => [b.topic, b.items] as const))("%s", (_, items) => {
  it("is drawn whole, with every label in a place of its own", () => {
    const on = new Map<string, AnyThing>();
    for (const raw of items) {
      const item = boardItemSchema.parse(raw);
      if (item.type === "sketch") on.set(item.id, newSketch(item));
      else if (item.type === "write" || item.type === "widget") on.set(item.id, item);
      else if (item.type === "draw" || item.type === "rub" || item.type === "mark") { const { id } = splitPart(item.id); on.set(id, changedBy(on.get(id)!, item)); }
    }
    for (const thing of on.values()) {
      if (thing.type !== "sketch") continue;
      const { dropped, notes, lines, box } = layoutSketch(thing);
      expect(dropped).toEqual([]);
      expect(notes).toEqual([]);
      for (const l of lines) for (const { box: b } of l.labels) expect(b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w + 1 && b.y + b.h <= box.y + box.h + 1).toBe(true);
      // On a phone it is laid out in six columns: no words lie over others there either.
      for (const w of [thing.place.w ?? 12, 6]) {
        const boxes = layoutSketch({ ...thing, place: { ...thing.place, where: "next", w } }).lines.flatMap((l) => l.labels.map((x) => ({ text: x.text, ...x.box })));
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          const over = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 3;
          expect(over, `"${a.text}" and "${b.text}" at ${w} columns`).toBe(false);
        }));
      }
      // Nobody waits long for a drawing: no more than a few sentences' worth.
      expect(sketchSeconds(thing)).toBeLessThan(25);
    }
  });
});

describe("the name of a shaded area", () => {
  const graph = (label: string, other: string) => newSketch(boardItemSchema.parse({
    type: "sketch", id: "g", place: { where: "next", of: null, col: null, row: null, w: 7, h: null }, units: [14, 8],
    strokes: [
      { id: "ax", draw: "axes", points: [[1.5, 6.6], [12.8, 0.8]], across: { label: "t", from: 0, to: 5, marks: [1, 2, 3, 4] }, up: { label: "v", from: 0, to: 20, marks: [5, 10, 15] } },
      { id: "steep", draw: "curve", on: "ax", fn: "4x" }, { id: "gentle", draw: "curve", on: "ax", fn: other },
      { id: "far", draw: "hatch", of: "steep", between: [0, 3], label },
    ],
  }) as Extract<ReturnType<typeof boardItemSchema.parse>, { type: "sketch" }>);
  // Another line goes through the area, lower or higher.
  it.each(["18 m", "18", "$18\\,m$", "18 米", "Weg"].flatMap((label) => ["1.5x", "2.2x", "x"].map((other) => [label, other])))("%s never stands among the numbers of an axis (beside %s)", (label, other) => {
    const thing = graph(label, other);
    for (const w of [7, 6]) {
      const { lines } = layoutSketch({ ...thing, place: { ...thing.place, w } }), of = (id: string) => lines.find((l) => l.id === id)!;
      const numbers = of("ax").labels.filter((l) => /^\d+$/.test(l.text)).map((l) => l.box), across = numbers.slice(0, 4), name = of("far").labels[0].box;
      expect(across).toHaveLength(4);
      expect(name.y + name.h <= across[0].y + 1 || name.y >= across[0].y + across[0].h - 1 || name.x > across[3].x + across[3].w || name.x + name.w < across[0].x, `${w} columns`).toBe(true);
    }
  });
});
