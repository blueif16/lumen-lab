import { describe, expect, it } from "vitest";
import { boardRows, fitBoard, keptInView, overlaps, placeWidth, readingOrder, rectPx, resolvePlace, revealAt, rowsFor, settle, snap, stack, stackedRows, type Placed, type Shown } from "@/lib/board/place";
import { HIS_MARGIN } from "@/lib/board/room";
import { COLUMN_PX, placeSchema, ROW_PX, type Place, type Rect } from "@/lib/board/types";

const place = (p: Partial<Place> & Pick<Place, "where">): Place => ({ of: null, col: null, row: null, w: 12, h: null, ...p });
const at = (id: string, col: number, row: number, w: number, h: number): Placed => ({ id, rect: { col, row, w, h } });
const noOverlaps = (rect: Rect, placed: Placed[]) => placed.every((p) => !overlaps(rect, p.rect));

describe("next", () => {
  it("starts at the top left of an empty board", () => {
    expect(resolvePlace(place({ where: "next", w: 6 }), [])).toEqual({ col: 1, row: 1, w: 6, h: 1 });
  });

  it("goes to the right of the last thing when it fits on that row", () => {
    expect(resolvePlace(place({ where: "next", w: 6 }), [at("a", 1, 1, 6, 2)])).toEqual({ col: 7, row: 1, w: 6, h: 1 });
  });

  it("wraps to a new row below everything on that row when it doesn't fit", () => {
    const placed = [at("a", 1, 1, 6, 4), at("b", 7, 1, 4, 2)];
    // b is last in reading order; 3 columns don't fit to its right, and a reaches further down than b.
    expect(resolvePlace(place({ where: "next", w: 3 }), placed)).toEqual({ col: 1, row: 5, w: 3, h: 1 });
  });

  it("follows reading order, not the order things were given in", () => {
    const placed = [at("late", 1, 9, 4, 1), at("early", 1, 1, 12, 2)];
    expect(resolvePlace(place({ where: "next", w: 4 }), placed)).toEqual({ col: 5, row: 9, w: 4, h: 1 });
  });

  it("takes a full-width thing to the next free row", () => {
    expect(resolvePlace(place({ where: "next" }), [at("h", 1, 1, 12, 2)])).toEqual({ col: 1, row: 3, w: 12, h: 1 });
  });
});

describe("below and right", () => {
  const placed = [at("a", 3, 1, 4, 2), at("b", 1, 6, 12, 1)];

  it("puts below in the column of `of`, under it", () => {
    expect(resolvePlace(place({ where: "below", of: "a", w: 4 }), placed)).toEqual({ col: 3, row: 3, w: 4, h: 1 });
  });

  it("moves below to the left when it would run off the board", () => {
    expect(resolvePlace(place({ where: "below", of: "a", w: 11 }), placed)).toEqual({ col: 2, row: 3, w: 11, h: 1 });
  });

  it("puts right on the row of `of`, after it", () => {
    expect(resolvePlace(place({ where: "right", of: "a", w: 5 }), placed)).toEqual({ col: 7, row: 1, w: 5, h: 1 });
  });

  it("puts right below `of` when there is no room beside it", () => {
    expect(resolvePlace(place({ where: "right", of: "a", w: 8 }), placed)).toEqual({ col: 3, row: 3, w: 8, h: 1 });
  });

  it("treats an unknown or missing `of` like next", () => {
    const next = resolvePlace(place({ where: "next", w: 4 }), placed);
    expect(resolvePlace(place({ where: "below", of: "nope", w: 4 }), placed)).toEqual(next);
    expect(resolvePlace(place({ where: "right", of: "nope", w: 4 }), placed)).toEqual(next);
    expect(resolvePlace(place({ where: "right", of: null, w: 4 }), placed)).toEqual(next);
    expect(next).toEqual({ col: 1, row: 7, w: 4, h: 1 });
  });
});

describe("cell", () => {
  it("goes exactly where it says when the place is free", () => {
    expect(resolvePlace(place({ where: "cell", col: 5, row: 10, w: 3, h: 4 }), [])).toEqual({ col: 5, row: 10, w: 3, h: 4 });
  });

  it("cuts the width to what is left of the row", () => {
    expect(resolvePlace(place({ where: "cell", col: 10, row: 2, w: 6 }), [])).toEqual({ col: 10, row: 2, w: 3, h: 1 });
    expect(placeWidth(place({ where: "cell", col: 10, row: 2, w: 6 }))).toBe(3);
  });

  it("starts at column 1 and row 1 when they are missing", () => {
    expect(resolvePlace(place({ where: "cell", w: 2 }), [])).toEqual({ col: 1, row: 1, w: 2, h: 1 });
  });
});

describe("clamping", () => {
  it("keeps the width between 1 and 12 columns, whatever comes in", () => {
    // The schema already refuses these; the resolver doesn't rely on it.
    expect(resolvePlace({ ...place({ where: "next" }), w: 40 }, []).w).toBe(12);
    expect(resolvePlace({ ...place({ where: "next" }), w: 0 }, []).w).toBe(1);
    expect(resolvePlace({ ...place({ where: "cell", row: 3 }), col: 20, w: 4 }, [])).toEqual({ col: 12, row: 3, w: 1, h: 1 });
  });

  it("agrees with the schema's limits", () => {
    expect(placeSchema.safeParse(place({ where: "next", w: 13 })).success).toBe(false);
  });
});

describe("overlap", () => {
  it("moves a cell down until it overlaps nothing", () => {
    const placed = [at("a", 1, 1, 6, 3), at("b", 4, 4, 6, 2)];
    const rect = resolvePlace(place({ where: "cell", col: 3, row: 2, w: 4, h: 2 }), placed);
    expect(rect).toEqual({ col: 3, row: 6, w: 4, h: 2 });
    expect(noOverlaps(rect, placed)).toBe(true);
  });

  it("stops in the first gap that is tall enough", () => {
    const placed = [at("a", 1, 1, 12, 2), at("b", 1, 5, 12, 2)];
    expect(resolvePlace(place({ where: "cell", col: 1, row: 1, w: 12, h: 2 }), placed)).toEqual({ col: 1, row: 3, w: 12, h: 2 });
    expect(resolvePlace(place({ where: "cell", col: 1, row: 1, w: 12, h: 3 }), placed)).toEqual({ col: 1, row: 7, w: 12, h: 3 });
  });

  it("moves `right` down when a thing hangs into that row", () => {
    const placed = [at("a", 1, 1, 6, 1), at("b", 7, 1, 6, 1), at("c", 1, 2, 6, 1)];
    // Right of c is columns 7 to 12 on row 2, which is free. Two rows tall, it would reach d on row 3, so it goes below d.
    expect(resolvePlace(place({ where: "right", of: "c", w: 6 }), placed)).toEqual({ col: 7, row: 2, w: 6, h: 1 });
    expect(resolvePlace(place({ where: "right", of: "c", w: 6, h: 2 }), [...placed, at("d", 9, 3, 2, 1)])).toEqual({ col: 7, row: 4, w: 6, h: 2 });
  });

  it("never leaves anything overlapping, however crowded", () => {
    const placed: Placed[] = [];
    const places: Place[] = [
      place({ where: "next", w: 7 }), place({ where: "next", w: 5, h: 3 }), place({ where: "cell", col: 4, row: 1, w: 6, h: 2 }),
      place({ where: "below", of: "p0", w: 12 }), place({ where: "right", of: "p1", w: 4 }), place({ where: "next", w: 9, h: 5 }),
      place({ where: "cell", col: 1, row: 2, w: 12, h: 1 }),
    ];
    places.forEach((p, i) => {
      const rect = resolvePlace(p, placed, i % 2 ? 2 : undefined);
      expect(noOverlaps(rect, placed)).toBe(true);
      placed.push({ id: `p${i}`, rect });
    });
  });
});

describe("heights", () => {
  it("uses the rows text needs, as measured", () => {
    expect(resolvePlace(place({ where: "next", w: 6 }), [], 3).h).toBe(3);
  });

  it("can measure at the width the place ends up with", () => {
    const widths: number[] = [];
    const rect = resolvePlace(place({ where: "cell", col: 9, row: 1, w: 8 }), [], (w) => { widths.push(w); return 12 / w; });
    expect(widths).toEqual([4]);
    expect(rect.h).toBe(3);
  });

  it("is 1 row for text that wasn't measured, and the widget's own height otherwise", () => {
    expect(resolvePlace(place({ where: "next" }), []).h).toBe(1);
    expect(resolvePlace(place({ where: "next", h: 8 }), []).h).toBe(8);
  });

  it("takes the larger of a measured height and a reserved one, in whole rows", () => {
    expect(resolvePlace(place({ where: "next", h: 2 }), [], 5).h).toBe(5);
    expect(resolvePlace(place({ where: "next", h: 6 }), [], 5).h).toBe(6);
    expect(resolvePlace(place({ where: "next" }), [], 2.2).h).toBe(3);
  });

  it("places what comes next below the measured height, not the guessed one", () => {
    const first = resolvePlace(place({ where: "next" }), [], 4);
    expect(resolvePlace(place({ where: "next" }), [{ id: "t", rect: first }])).toEqual({ col: 1, row: 5, w: 12, h: 1 });
  });
});

describe("helpers", () => {
  it("snaps a dragged corner to the nearest cell and keeps the thing on the board", () => {
    expect(snap(0, 0, 4)).toEqual({ col: 1, row: 1 });
    expect(snap(1.06 * COLUMN_PX, 61, 4)).toEqual({ col: 2, row: 3 });
    expect(snap(0.49 * COLUMN_PX, 19, 4)).toEqual({ col: 1, row: 1 });
    expect(snap(0.51 * COLUMN_PX, 21, 4)).toEqual({ col: 2, row: 2 });
    expect(snap(50 * COLUMN_PX, 400, 4)).toEqual({ col: 9, row: 11 });
    expect(snap(-300, -90, 12)).toEqual({ col: 1, row: 1 });
  });

  it("settles a dropped thing below what it lands on", () => {
    expect(settle({ col: 2, row: 1, w: 3, h: 2 }, [at("a", 1, 1, 12, 2)])).toEqual({ col: 2, row: 3, w: 3, h: 2 });
  });

  it("turns pixels into rows without losing a row to rounding", () => {
    expect(rowsFor(40)).toBe(1);
    expect(rowsFor(40.4)).toBe(1);
    expect(rowsFor(41)).toBe(2);
    expect(rowsFor(0)).toBe(1);
    expect(rectPx({ col: 2, row: 3, w: 4, h: 2 })).toEqual({ left: COLUMN_PX, top: 80, width: 4 * COLUMN_PX, height: 80 });
  });

  it("counts the board's rows and reads in order", () => {
    const placed = [at("b", 7, 1, 6, 3), at("a", 1, 1, 6, 1), at("c", 1, 4, 12, 2)];
    expect(boardRows(placed)).toBe(5);
    expect(boardRows([])).toBe(0);
    expect(readingOrder(placed).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });
});

describe("on a narrow screen", () => {
  const at = (id: string, kind: Shown["kind"], col: number, row: number, w: number, h: number): Shown => ({ id, kind, rect: { col, row, w, h } });
  const board = [at("s1", "sketch", 7, 3, 5, 10), at("h1", "write", 1, 1, 12, 2), at("t1", "write", 1, 3, 6, 2), at("t2", "write", 1, 8, 6, 2), at("lab", "widget", 1, 13, 12, 8)];
  const shown = stack(board, 6, (id) => ({ h1: 3, t1: 4, t2: 1, s1: 9, lab: 14 })[id] ?? 2);

  it("shows everything one below another in reading order, as wide as it can be", () => {
    expect([...shown.rects]).toEqual([
      ["h1", { col: 1, row: 1, w: 6, h: 3 }], ["t1", { col: 1, row: 4, w: 6, h: 4 }], ["s1", { col: 1, row: 9, w: 5, h: 9 }],
      ["t2", { col: 1, row: 19, w: 6, h: 1 }], ["lab", { col: 1, row: 20, w: 6, h: 14 }],
    ]);
  });
  it("keeps a drawing of theirs where they drew it, whatever the width", () => {
    // Drawn two rows below the last thing shown: below everything on the board too, and shown there again.
    const drawn = { col: 3, row: 36, w: 2, h: 3 }, rect = shown.onBoard(drawn);
    expect(rect).toEqual({ col: 3, row: 23, w: 2, h: 3 });
    const second = { col: 1, row: 37, w: 2, h: 2 };
    const again = stack([...board, { id: "yours1", kind: "pen", rect }, { id: "yours2", kind: "pen", rect: shown.onBoard(second) }], 6, (id) => ({ h1: 3, t1: 4, t2: 1, s1: 9, lab: 14, yours1: 3 })[id] ?? 2);
    expect(again.rects.get("yours1")).toEqual(drawn);
    expect(again.rects.get("yours2")).toEqual(second);
    expect(stack([], 6, () => 1).onBoard(drawn)).toEqual(drawn);
  });
});

describe("the room a board has", () => {
  it("shows its twelve columns side by side as long as a usual widget has room for what it shows", () => {
    // 8 columns by 12 rows is 600 by 360 on the screen at three quarters, what the smallest type in a widget is made for.
    for (const width of [1440, 1280, 1100]) expect(fitBoard(width)).toMatchObject({ columns: 12, stacked: false });
    expect(fitBoard(1440).scale).toBe(1);
    expect(8 * COLUMN_PX * fitBoard(1050).scale).toBeGreaterThanOrEqual(600);
  });
  it("beside the slide, on a tablet and on a phone gives every thing the whole width", () => {
    // Half of 1280, 1440 and 1920, a tablet, a phone held sideways: a widget of the whole width is wider than one of 8 columns would be.
    for (const width of [640, 720, 960, 768, 852]) {
      const fit = fitBoard(width);
      expect(fit).toMatchObject({ columns: 8, stacked: true });
      expect(8 * COLUMN_PX * fit.scale).toBeGreaterThan(8 * COLUMN_PX * ((width - 48) / 1328) * 1.3);
      expect(28 * fit.scale).toBeGreaterThan(19); // his text
    }
    expect(fitBoard(393)).toMatchObject({ columns: 6, stacked: true });
    expect(28 * fitBoard(360).scale).toBeGreaterThan(13);
  });
  it("then keeps the paper on the left free for him, on the right a little, and never leaves the pane", () => {
    for (const width of [360, 393, 640, 720, 960]) {
      const { scale, columns, left, right } = fitBoard(width);
      expect(10 + left * scale).toBeCloseTo(HIS_MARGIN);
      expect((left + columns * COLUMN_PX + right) * scale).toBeLessThanOrEqual(width - 20 + 0.01);
    }
  });
  it("gives a widget the height on the screen it has on a wide board, as long as all of it is seen at once", () => {
    const px = (h: number, width: number, height: number) => { const { scale } = fitBoard(width); return stackedRows(h, scale, height) * ROW_PX * scale; };
    expect(px(12, 720, 840)).toBeGreaterThanOrEqual(480);
    expect(px(12, 720, 840)).toBeLessThan(480 + 40);
    expect(px(30, 393, 792)).toBeLessThan(792 - 80);
    // On a phone held sideways it is as high as it needs to be, and no higher.
    expect(px(12, 852, 333)).toBeGreaterThanOrEqual(270);
    expect(px(12, 852, 333)).toBeLessThan(333);
    expect(px(4, 720, 840)).toBeLessThan(200);
  });
});

describe("following the newest thing", () => {
  const ends = (thing: { top: number; bottom: number }, now: number, covered: number) => 840 - (thing.bottom - revealAt(thing, now, 840, 1, covered));
  it("ends it above his words, however high they are", () => {
    const thing = { top: 1500, bottom: 1700 };
    for (const covered of [0, 64, 108, 180, 320]) expect(ends(thing, 0, covered)).toBeGreaterThanOrEqual(covered + 16);
  });
  it("moves it up when his words grow over it, and not when they are short again", () => {
    const thing = { top: 1500, bottom: 1700 }, first = revealAt(thing, 0, 840, 1, 64), then = revealAt(thing, first, 840, 1, 180);
    expect(then).toBe(first + 180 + 16 - 92);
    expect(revealAt(thing, then, 840, 1, 64)).toBe(then);
  });
  it("moves nothing when it can be seen, and shows the top of a thing that is taller than the room", () => {
    expect(revealAt({ top: 300, bottom: 500 }, 100, 840, 1, 64)).toBe(100);
    expect(revealAt({ top: 1000, bottom: 2000 }, 0, 840, 1, 64)).toBe(992);
  });
  it("keeps the last thing above them on a board opened again, where nothing is new yet, if the student is at it", () => {
    expect(keptInView("w2", ["h1", "w2", "w3"], () => true)).toBe("w2");
    expect(keptInView(null, ["h1", "w2", "w3"], () => true)).toBe("w3");
    expect(keptInView(null, ["h1", "w2", "w3"], (id) => id === "h1")).toBeNull();
    expect(keptInView(null, [], () => true)).toBeNull();
  });
  it("gives up the room above a thing before its last lines", () => {
    // 700 high of 840: with 92 free above it, its end would lie under his words.
    expect(ends({ top: 1000, bottom: 1700 }, 0, 100)).toBeGreaterThanOrEqual(116);
  });
});
