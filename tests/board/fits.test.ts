// A saved thing on its own, in a window or in the library's list: a formula or a long word gets smaller until it fits its place.
import { describe, expect, it, vi } from "vitest";
import { fit, SMALLEST } from "../../components/board/fits";

const TYPE = 40;
vi.stubGlobal("getComputedStyle", () => ({ fontSize: `${TYPE}px` }));

/** A block `room` wide with words in it, the longest `word` wide. Those of a formula can't be divided. */
function block(room: number, word: number, { divides = true } = {}) {
  const style = { zoom: "", width: "" };
  const el = {
    style,
    get offsetWidth() { return style.width === "min-content" ? word : room; },
    get clientWidth() { return room; },
    get scrollWidth() { return divides ? room : Math.max(room, word); },
  };
  return { style, fit: () => { fit(el as unknown as HTMLElement); return style.zoom; } };
}

describe("a thing on its own fits the width of its place", () => {
  it("keeps its size when it has room", () => {
    expect(block(345, 200).fit()).toBe("");
    expect(block(345, 345, { divides: false }).fit()).toBe("");
  });

  it("gets as small as its longest word or its formula needs, with a little air", () => {
    for (const divides of [true, false]) {
      const by = Number(block(317, 450, { divides }).fit());
      expect(by * 450).toBeLessThan(317);
      expect(by * 450).toBeGreaterThan(300);
    }
  });

  it("stays big enough to read: a longer word is divided at its full size, a longer formula goes on to the side", () => {
    expect(block(300, 1100).fit()).toBe("");
    expect(Number(block(300, 1100, { divides: false }).fit()) * TYPE).toBeCloseTo(SMALLEST);
  });

  it("is measured from the start each time, so it's big again in a wider window", () => {
    const b = block(317, 200);
    b.style.zoom = "0.6";
    expect(b.fit()).toBe("");
    expect(b.style.width).toBe("");
  });
});
