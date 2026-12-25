// Where he, his button and a thing's tools stand on a board: whole on the screen, below the bar, and on no words as long as
// there is a place without any (lib/board/room.ts).
import { describe, expect, it } from "vitest";
import { buttonUnder, HIM, HIS_MARGIN, standBy, standsAt, toolSpot, touches, type Standing } from "@/lib/board/room";

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const body = (s: Standing) => box(s.x, s.y, HIM, HIM);
/** A full board at 1440 by 900, the bar 60 high. */
const view = box(0, 60, 1440, 840);
/** A phone's. */
const phone = box(0, 60, 393, 792);

describe("he on a board", () => {
  it("stands at the left of the top of what he talks about, his tip beside it", () => {
    const at = standBy(box(118, 300, 800, 480), [box(118, 300, 800, 480)], { view, words: { w1: [box(118, 300, 800, 480)] } }, [], null);
    expect(at.side).toBe("left");
    expect(at.x + HIM * 15 / 16).toBeCloseTo(114);
    expect(at.y + HIM / 16).toBeCloseTo(324);
  });
  it("goes to a thing once it is there, and stays when his line is over", () => {
    const there = { h1: 1, s1: 1, "s1.rope": 1, w1: 1 };
    expect(standsAt(null, null, there)).toBe("h1");
    expect(standsAt("w1", "s1.rope", there)).toBe("w1");
    expect(standsAt("w9", "s1.rope", there)).toBe("s1.rope");
    expect(standsAt(null, "s1.rope", there)).toBe("s1.rope");
    // The stroke has been rubbed out, or its place isn't known yet: he keeps to the drawing.
    expect(standsAt(null, "s1.rope", { h1: 1, s1: 1, w1: 1 })).toBe("s1");
    expect(standsAt("s1.rope", "w1", { h1: 1, s1: 1, w1: 1 })).toBe("s1");
    expect(standsAt("w1", null, {})).toBeNull();
  });
  it("stays below the bar when his place is scrolled away, and above the bottom of the screen", () => {
    const words = {}, thing = box(118, -500, 800, 300);
    expect(standBy(thing, [], { view, words }, [], null).y).toBeGreaterThanOrEqual(60);
    const low = standBy({ ...thing, y: 2000 }, [], { view, words }, [], null, 28);
    expect(low.y + HIM + 28).toBeLessThanOrEqual(900);
  });
  it("covers no words on a phone, where the things leave him his margin", () => {
    const thing = box(HIS_MARGIN, 186, 323, 495), at = standBy(thing, [thing], { view: phone, words: { w1: [thing] } }, [], null);
    expect(at.x).toBeGreaterThan(0);
    expect(touches(body(at), thing)).toBe(false);
  });
  it("goes to the end of its line when words stand on its left, and stays where they end before him", () => {
    // Two texts side by side: the left one's line reaches the right one.
    const left = [box(130, 110, 480, 34)], right = [box(530 + 114, 110, 200, 34)], thing = box(630, 100, 600, 80);
    const at = standBy(thing, right, { view, words: { t1: left, t2: right } }, [box(118, 100, 500, 80)], null);
    expect(at.side).toBe("right");
    expect(at.x).toBeGreaterThan(right[0].x + right[0].w);
    expect([...left, ...right].some((b) => touches(body(at), b))).toBe(false);
    const short = [box(130, 110, 300, 34)];
    expect(standBy(thing, right, { view, words: { t1: short, t2: right } }, [], null).side).toBe("left");
  });
  it("goes down beside it where words stand at both ends of its top", () => {
    const thing = box(500, 100, 400, 300), words = { a: [box(380, 100, 120, 60)], w1: [thing], b: [box(900, 100, 120, 60)] };
    const at = standBy(thing, words.w1, { view, words }, [], null);
    expect(Object.values(words).flat().some((b) => touches(body(at), b))).toBe(false);
    expect(at.y).toBeLessThan(thing.y + thing.h);
  });
  it("keeps off his own words at the bottom", () => {
    const caption = box(24, 700, 345, 132), at = standBy(box(HIS_MARGIN, 760, 323, 60), [], { view: phone, words: {} }, [], caption);
    expect(touches(body(at), caption)).toBe(false);
  });
});

describe("his button", () => {
  const button = { w: 92, h: 28 };
  it("has its words on it where they fit under him, whole and on no words", () => {
    const thing = box(118, 300, 800, 480), at = standBy(thing, [thing], { view, words: { w1: [thing] } }, [], null);
    const spot = buttonUnder(at, button, { view, words: { w1: [thing] } })!;
    expect(spot.x).toBeGreaterThanOrEqual(0);
    expect(touches({ ...spot, ...button }, thing)).toBe(false);
  });
  it("is only its sign where they don't, as on a phone", () => {
    const thing = box(HIS_MARGIN, 186, 323, 495), room = { view: phone, words: { w1: [thing] } };
    expect(buttonUnder(standBy(thing, [thing], room, [], null), button, room)).toBeNull();
  });
});

describe("the tools of a thing", () => {
  const bar = { w: 120, h: 32 }, thing = box(0, 200, 1200, 80), at = (words: ReturnType<typeof box>[], t = thing) => toolSpot(t, bar, words, 1, -40);
  it("stand above its corner, unless a long line above it ends there", () => {
    expect(at([box(14, 130, 700, 40), box(14, 220, 1180, 40)])).toBe("above");
    expect(at([box(14, 160, 1180, 40), box(14, 220, 600, 40)])).toBe("inside");
    expect(at([box(14, 160, 1180, 40), box(14, 220, 1180, 40)])).toBe("below");
  });
  it("are never above the paper, and hide as little as they can where all three have words", () => {
    expect(at([], box(0, 0, 1200, 80))).toBe("above");
    expect(toolSpot(box(0, 0, 1200, 80), { w: 120, h: 40 }, [], 1, -40)).toBe("inside");
    expect(at([box(14, 160, 1180, 40), box(14, 206, 1070, 32), box(14, 280, 1180, 60)])).toBe("inside");
  });
});
