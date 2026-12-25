// A page with cards that wait: when it looks again, that it stops, and that nothing is asked while nobody has it in front of them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepUp, untilLook, waitingIn, type WaitsFor } from "../../components/course/keep-up";

const S = 1000, H = 3600 * S;
class Page extends EventTarget {
  hidden = false;
  show(on: boolean) { this.hidden = !on; this.dispatchEvent(new Event("visibilitychange")); }
}
beforeEach(() => void vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());
const begin = (what: WaitsFor, look = vi.fn(async () => {})) => { const page = new Page(); return { page, look, stop: keepUp(look, what, page as never) }; };
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("which cards a page waits for", () => {
  const card = (busy: boolean, opensAt: number | null, line = "x") => ({ line, busy, opensAt });
  it("those that change by themselves, and the first hour one of them opens", () => {
    expect(waitingIn({ a: card(true, null, "We're planning it now"), b: card(false, 9), c: card(false, 5), d: card(false, null) }))
      .toEqual({ lines: { a: "We're planning it now", b: "x", c: "x" }, busy: true, at: 5 });
    expect(waitingIn({ d: card(false, null) })).toEqual({ lines: {}, busy: false, at: null });
  });
});

describe("a page that waits", () => {
  it("looks soon at first and ever less often, so that a page left open for an hour asks some 200 times and not 900", async () => {
    const { look } = begin({ busy: true, at: null });
    await pass(4 * S);
    expect(look).toHaveBeenCalledTimes(1);
    await pass(H);
    expect(look.mock.calls.length).toBeLessThan(220);
    expect(untilLook({ busy: true, at: null }, 0, H)).toBe(20 * S);
  });

  it("asks nothing before the hour a unit opens, and looks then, also when our clock is ahead of the server's", async () => {
    const { look } = begin({ busy: false, at: 14 * H });
    await pass(14 * H - 1);
    expect(look).not.toHaveBeenCalled();
    await pass(1);
    expect(look).toHaveBeenCalledTimes(1);
    await pass(60 * S);
    expect(look.mock.calls.length).toBeGreaterThan(5);
    expect(look.mock.calls.length).toBeLessThan(20);
  });

  it("asks nothing while the tab is hidden, and looks at once when they come back", async () => {
    const { page, look } = begin({ busy: true, at: null });
    page.show(false);
    await pass(H);
    expect(look).not.toHaveBeenCalled();
    page.show(true);
    expect(look).toHaveBeenCalledTimes(1);
    await pass(5 * S);
    page.show(false);
    page.show(true);
    expect(look.mock.calls.length).toBeLessThan(3);
  });

  it("has the hour come while the tab is hidden, and says so as soon as it's seen, however short that was", async () => {
    const { page, look } = begin({ busy: false, at: 1 * S });
    page.show(false);
    await pass(2 * S);
    page.show(true);
    expect(look).toHaveBeenCalledTimes(1);
  });

  it("goes on when a look got no answer, one look after the other, and stops for good when it's told to", async () => {
    let answer = () => {};
    const look = vi.fn(() => new Promise<void>((_, no) => { answer = () => no(new TypeError("Failed to fetch")); }));
    const { page, stop } = begin({ busy: true, at: null }, look);
    await pass(H);
    page.show(true);
    expect(look).toHaveBeenCalledTimes(1);
    answer();
    await pass(21 * S);
    expect(look).toHaveBeenCalledTimes(2);
    stop();
    answer();
    page.show(true);
    await pass(H);
    expect(look).toHaveBeenCalledTimes(2);
  });
});
