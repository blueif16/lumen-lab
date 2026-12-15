import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followEnd } from "../../components/deck/follow";

/** A scrolling box, with its browser events in our hands: a real scroll event comes a frame late. */
function box() {
  let resized = () => {};
  let scrolled = () => {};
  vi.stubGlobal("ResizeObserver", class { constructor(f: () => void) { resized = f; } observe() {} disconnect() {} });
  const el = {
    scrollTop: 0, scrollHeight: 400, clientHeight: 400, firstElementChild: {},
    addEventListener: (_: string, f: () => void) => { scrolled = f; }, removeEventListener: () => {},
  };
  followEnd(el as unknown as HTMLElement);
  return {
    el,
    grow: (by: number) => { el.scrollHeight += by; resized(); el.scrollTop = Math.min(el.scrollTop, el.scrollHeight - el.clientHeight); },
    scrollEvent: () => scrolled(),
    atEnd: () => el.scrollTop === el.scrollHeight - el.clientHeight,
  };
}

describe("following the newest words", () => {
  beforeEach(() => { vi.unstubAllGlobals(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("keeps following when the scroll event arrives after much more has been added", () => {
    const b = box();
    b.grow(100);
    b.el.scrollHeight += 300; // added, but not yet measured
    b.scrollEvent();
    b.grow(0);
    expect(b.atEnd()).toBe(true);
  });

  it("leaves the student alone after scrolling up, and follows again from the end", () => {
    const b = box();
    b.grow(600);
    b.scrollEvent();
    b.el.scrollTop = 200;
    b.scrollEvent();
    b.grow(300);
    expect(b.el.scrollTop).toBe(200);
    b.el.scrollTop = b.el.scrollHeight - b.el.clientHeight - 10;
    b.scrollEvent();
    b.grow(300);
    expect(b.atEnd()).toBe(true);
  });
});
