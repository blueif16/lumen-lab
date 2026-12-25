// Where things are when a picture is looked into (components/widget/picture/geometry.ts).
import { describe, expect, it } from "vitest";
import {
  boxOnStage, deepest, dock, emOf, fitted, flight, headSize, held, hit, lines, middle, names, nearest, plate, ringOf, sideFor, tagLines, toPicture, toStage, viewOf, viewText, WHOLE, zoomed,
} from "@/components/widget/picture/geometry";
import { langOf, words } from "@/components/widget/picture/words";

const stage = { w: 600, h: 400 };
const wide = { w: 2000, h: 1000 };
const fit = fitted(stage, wide);

describe("the view", () => {
  it("has a place on a stage that has no height yet, as while its board is being put up", () => {
    const flat = { w: 400, h: 0 }, small = fitted(flat, { w: 1600, h: 900 });
    expect(plate(held(WHOLE, flat, small), flat, small)).toEqual({ x: 200, y: 0, w: 0, h: 0 });
  });
  it("shows the whole picture in the middle at first", () => {
    expect(fit).toEqual({ w: 600, h: 300 });
    expect(plate(WHOLE, stage, fit)).toEqual({ x: 0, y: 50, w: 600, h: 300 });
  });

  it("never leaves room empty that the picture could fill", () => {
    const v = held({ cx: 0, cy: 0, k: 3 }, stage, fit);
    const p = plate(v, stage, fit);
    expect([p.x, p.y]).toEqual([0, 0]);
    // Still lower than the stage at 1.2: it stays in the middle.
    expect(held({ cx: 0.9, cy: 0.9, k: 1.2 }, stage, fit).cy).toBe(0.5);
    expect(held({ cx: 0.5, cy: 0.5, k: 0.2 }, stage, fit).k).toBe(1);
  });

  it("keeps the point under the finger where it is", () => {
    const at = { x: 380, y: 210 };
    const before = toPicture(at, plate(WHOLE, stage, fit));
    const v = zoomed(WHOLE, 2.5, at, stage, fit, 10);
    const after = toPicture(at, plate(v, stage, fit));
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it("goes to a spot with what is around it, however big or small the spot is", () => {
    for (const b of [{ x: 0.8, y: 0.7, w: 0.02, h: 0.03 }, { x: 0.1, y: 0.1, w: 0.7, h: 0.8 }, { x: 0, y: 0.95, w: 0.05, h: 0.05 }]) {
      const v = viewOf(b, stage, fit, 8);
      const s = boxOnStage(b, plate(v, stage, fit));
      expect(s.x).toBeGreaterThanOrEqual(-0.01);
      expect(s.y).toBeGreaterThanOrEqual(-0.01);
      expect(s.x + s.w).toBeLessThanOrEqual(stage.w + 0.01);
      expect(s.y + s.h).toBeLessThanOrEqual(stage.h + 0.01);
      expect(v.k).toBeLessThanOrEqual(8);
    }
  });

  it("travels from one view to the other without a jump, and out on a long way", () => {
    const a = viewOf({ x: 0.05, y: 0.1, w: 0.08, h: 0.1 }, stage, fit, 8), b = viewOf({ x: 0.85, y: 0.8, w: 0.08, h: 0.1 }, stage, fit, 8);
    const f = flight(a, b, fit, stage);
    const start = f.at(0);
    expect(start.cx).toBeCloseTo(a.cx, 5);
    expect(start.k).toBeCloseTo(a.k, 5);
    const end = f.at(0.9999);
    expect(end.cx).toBeCloseTo(b.cx, 3);
    expect(end.k).toBeCloseTo(b.k, 2);
    expect(f.at(1)).toEqual(b);
    expect(f.at(0.5).k).toBeLessThan(Math.min(a.k, b.k));
    expect(f.ms).toBeGreaterThanOrEqual(320);
    expect(f.ms).toBeLessThanOrEqual(1200);
    // Straight in, on the same point.
    expect(flight(WHOLE, { ...WHOLE, k: 4 }, fit, stage).at(0.5).k).toBeCloseTo(2, 5);
  });

  it("goes as deep as the picture has pixels for", () => {
    expect(deepest({ w: 6000, h: 3000 }, fit)).toBe(10);
    expect(deepest({ w: 1500, h: 750 }, fit)).toBe(5);
    expect(deepest({ w: 300, h: 150 }, fit)).toBe(4);
  });

  it("says to him what is in view", () => {
    expect(viewText(WHOLE)).toBe("whole picture");
    expect(viewText({ cx: 0.8, cy: 0.8, k: 3 })).toBe("the lower right, 3.0 times larger");
    expect(viewText({ cx: 0.5, cy: 0.5, k: 2 })).toBe("the middle, 2.0 times larger");
  });
});

describe("finding", () => {
  const on = plate(WHOLE, stage, fit);
  const ship = { x: 0.6, y: 0.2, w: 0.3, h: 0.6 }, man = { x: 0.7, y: 0.4, w: 0.03, h: 0.06 }, far = { x: 0.05, y: 0.45, w: 0.05, h: 0.1 };

  it("takes the small thing that lies on a big one", () => {
    expect(hit({ x: 0.71, y: 0.43 }, [ship, man], on, 22)).toBe(1);
    expect(hit({ x: 0.88, y: 0.7 }, [ship, man], on, 22)).toBe(0);
  });
  it("lets a finger be less exact than the thing is small, but not by much", () => {
    const m = toStage(middle(far), on);
    expect(hit(toPicture({ x: m.x + 20, y: m.y }, on), [far], on, 22)).toBe(0);
    expect(hit(toPicture({ x: m.x + 60, y: m.y }, on), [far], on, 22)).toBe(-1);
  });
  it("skips what has no place or was found", () => {
    expect(hit({ x: 0.71, y: 0.43 }, [undefined, undefined], on, 22)).toBe(-1);
    expect(nearest({ x: 0.5, y: 0.5 }, [undefined], wide)).toBeNull();
  });
  it("says which way the nearest one is, and only the ways that matter", () => {
    expect(nearest({ x: 0.3, y: 0.5 }, [ship, far], wide)).toEqual({ index: 1, way: { x: "left", y: null, near: false } });
    expect(nearest({ x: 0.5, y: 0.98 }, [ship], wide)?.way).toEqual({ x: "right", y: "up", near: false });
    expect(nearest({ x: 0.75, y: 0.86 }, [ship], wide)?.way).toEqual({ x: null, y: "up", near: true });
  });
});

describe("what a miss says", () => {
  const room = { w: 150, h: 60 };
  it("stands away from where it sends them, while there is room", () => {
    expect(sideFor({ x: 300, y: 200 }, { x: "right", y: "down", near: false }, stage, room)).toBe("above");
    expect(sideFor({ x: 300, y: 200 }, { x: null, y: "up", near: true }, stage, room)).toBe("below");
    expect(sideFor({ x: 300, y: 200 }, { x: "left", y: null, near: false }, stage, room)).toBe("right");
    // No room above: to the other side, not in the way.
    expect(sideFor({ x: 300, y: 20 }, { x: "right", y: "down", near: false }, stage, room)).toBe("left");
    expect(sideFor({ x: 20, y: 20 }, { x: null, y: "down", near: false }, stage, room)).toBe("right");
  });
  it("finds a side in a picture too small for any", () => {
    expect(sideFor({ x: 50, y: 40 }, { x: "right", y: null, near: false }, { w: 100, h: 60 }, room)).toBe("above");
    expect(sideFor({ x: 50, y: 10 }, { x: "right", y: null, near: false }, { w: 100, h: 60 }, room)).toBe("below");
  });
  it("counts what is left", () => {
    expect(words.toFind(5, 5)).toMatch(/5 things/);
    expect(words.toFind(1, 5)).toMatch(/^One more/);
    expect(words.toFind(1, 1)).not.toMatch(/more|things/);
    expect(words.miss({ x: "left", y: "up", near: false }, true)).toBe("Not here. It's further up and to the left.");
  });
});

describe("a name on its plate", () => {
  it("breaks between words into lines of about the same length", () => {
    expect(tagLines("Footprints", 14)).toEqual(["Footprints"]);
    expect(tagLines("Das Dreimasthandelsschiff mit Vollzeug", 14.5)).toEqual(["Das Dreimasthandelsschiff", "mit Vollzeug"]);
    expect(tagLines("a b c d e f", 2)).toHaveLength(3);
  });
  it("breaks Chinese anywhere, but never before a comma, and a compound after its hyphen", () => {
    const zh = tagLines("掉进海里的伊卡洛斯，只剩两条腿", 8);
    expect(zh).toHaveLength(2);
    expect(zh.join("")).toBe("掉进海里的伊卡洛斯，只剩两条腿");
    expect(zh[1]).not.toMatch(/^，/);
    expect(tagLines("Hubble-Weltraumteleskop 2009", 14)).toEqual(["Hubble-", "Weltraumteleskop 2009"]);
  });
  it("never loses a word, however narrow, and keeps a word whole", () => {
    for (const most of [1, 3, 8, 20]) expect(tagLines("Der Bauer hinter dem Pflug", most).join(" ")).toBe("Der Bauer hinter dem Pflug");
  });
  it("makes a heading smaller only when its longest word needs it", () => {
    expect(headSize("What is this?", 160, 15)).toBe(1.1);
    const long = "Donaudampfschifffahrtsgesellschaft";
    expect(headSize(long, 200, 15)).toBeLessThan(1.1);
    expect(headSize(long, 20, 15)).toBe(0.8);
    expect(emOf("只剩下")).toBe(3);
  });
  it("guesses the language only when the small words say it", () => {
    expect(langOf("Der Bauer hinter dem Pflug sieht nicht auf, und die Schafe weiden.")).toBe("de");
    expect(langOf("The rivers that fed this sea were led off to water fields.")).toBe("en");
    expect(langOf("水面上只剩下他的两条腿")).toBeUndefined();
    expect(langOf("Osmosis")).toBeUndefined();
  });
});

describe("names and outlines", () => {
  const room = { x: 0, y: 0, ...stage };
  it("puts each name beside its mark, never over another or out of the picture", () => {
    const marks = [{ x: 100, y: 100 }, { x: 150, y: 100 }, { x: 590, y: 200 }, null];
    const sizes = marks.map(() => ({ w: 90, h: 20 }));
    const at = names(marks, sizes, room, 14);
    expect(at[3]).toBeNull();
    expect(at[2]!.x).toBeLessThan(590);
    const cut = (a: NonNullable<(typeof at)[0]>, b: NonNullable<(typeof at)[0]>) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const there = at.filter((r) => r !== null);
    there.forEach((a, i) => there.slice(i + 1).forEach((b) => expect(cut(a, b)).toBe(false)));
  });
  it("keeps clear of the zoom buttons", () => {
    const [free] = names([{ x: 460, y: 380 }], [{ w: 90, h: 20 }], room, 14), [beside] = names([{ x: 460, y: 380 }], [{ w: 90, h: 20 }], room, 14, { x: 500, y: 350, w: 100, h: 50 });
    expect(free!.x).toBeGreaterThan(460);
    expect(beside!.x + 90).toBeLessThan(460);
  });
  it("leaves a name out where there is no room", () => {
    expect(names([{ x: 30, y: 10 }], [{ w: 90, h: 20 }], { x: 0, y: 0, w: 60, h: 20 }, 14)).toEqual([null]);
  });
  it("draws around the whole thing, and never smaller than a finger", () => {
    const on = plate(WHOLE, stage, fit);
    const b = { x: 0.4, y: 0.4, w: 0.2, h: 0.3 };
    const r = ringOf(b, on, 40), s = boxOnStage(b, on);
    expect(r.x).toBeLessThan(s.x);
    expect(r.y + r.h).toBeGreaterThan(s.y + s.h);
    expect(ringOf({ x: 0.5, y: 0.5, w: 0.001, h: 0.001 }, on, 40).w).toBe(40);
  });
});

describe("the room for the words", () => {
  const spots = Array.from({ length: 5 }, (_, i) => ({ name: `Spot ${i}`, says: "A sentence about what there is to see here, and why it is so." }));
  it("puts them where the picture stays bigger", () => {
    expect(dock({ w: 700, h: 414 }, { w: 1000, h: 1000 }, 17, { head: "A caption.", spots }).at).toBe("side");
    expect(dock({ w: 500, h: 700 }, { w: 1600, h: 900 }, 15, { head: "A caption.", spots }).at).toBe("below");
  });
  it("lists the spots only where all of them have room", () => {
    expect(dock({ w: 700, h: 414 }, { w: 1000, h: 1000 }, 17, { head: "A caption.", spots }).list).toBe(false);
    expect(dock({ w: 1200, h: 714 }, { w: 1000, h: 1000 }, 18, { head: "A caption.", spots }).list).toBe(true);
  });
  it("never lists a single spot, and keeps room for what a search says under each text and at its end", () => {
    const big = { w: 1200, h: 714 }, square = { w: 1000, h: 1000 };
    expect(dock(big, square, 18, { head: "A question?", spots: spots.slice(0, 1) }).list).toBe(false);
    // Just enough room for the list: with a long text at the end there isn't.
    const end = "A sentence about what to take away from this picture. ".repeat(6);
    const least = (says: { end?: string }) => { let h = 300; while (!dock({ w: 1200, h }, square, 18, { head: "A question?", spots, search: true, ...says }).list) h += 5; return h; };
    expect(least({ end })).toBeGreaterThan(least({}));
  });
  it("keeps the end of a search free under the picture where the picture hardly pays for it", () => {
    const says = { head: "A question about what there is to see in this picture?", end: "What to take away from it, in a sentence as long as a caption may be, so that it takes two lines or even three of them.", spots, search: true };
    const wide = { w: 1600, h: 900 };
    expect(dock({ w: 1200, h: 714 }, wide, 18, says)).toMatchObject({ at: "below", end: true });
    expect(dock({ w: 420, h: 320 }, wide, 14, { ...says, spots: spots.map((s) => ({ ...s, says: "Short." })) })).toMatchObject({ at: "below", end: false });
  });
  it("leaves a caption under the picture unless the picture gains a lot, and nothing to say takes no room", () => {
    expect(dock({ w: 700, h: 414 }, { w: 1600, h: 1100 }, 17, { head: "A short caption.", spots: [] }).at).toBe("below");
    expect(dock({ w: 1200, h: 700 }, { w: 900, h: 1200 }, 18, { head: null, spots: [] })).toEqual({ at: "below", size: 0, list: false, end: false });
  });
  it("knows Chinese is wider", () => {
    expect(lines("水面上只剩下他的两条腿水面上只剩下他的两条腿", 300, 16)).toBeGreaterThan(lines("Only his legs are left", 300, 16));
    expect(lines("", 200, 16)).toBe(0);
  });
});
