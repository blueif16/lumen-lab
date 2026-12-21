// What the frame computes for step 2 (public/widget-frame/pure.js): marks that fire once per crossing, with a band against
// wobbling and a quiet time against bursts; notes filled in from the state; and state sent at most 10 times a second.
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";
import type { Mark } from "../../lib/board/types";

type Values = Record<string, number | boolean | string>;
interface Watch { has(id: string): boolean; prime(values: Values): void; see(values: Values, now: number): string[]; fire(id: string, now: number): boolean }
interface Pure {
  markWatch(marks: Mark[], quietMs?: number): Watch;
  fillNote(note: string, values: Values): string;
  stateValue(v: unknown): unknown;
  throttle(send: () => void, ms: number, clock: { now(): number; later(f: () => void, ms: number): void }): { poke(): void; flush(): void };
}
runInThisContext(readFileSync(path.join(import.meta.dirname, "../../public/widget-frame/pure.js"), "utf8"));
const P = (globalThis as unknown as { widgetPure: Pure }).widgetPure;

const mark = (op: "cross" | "reach" | "above" | "below", value: number | boolean | string, state = "x", id = "m"): Mark =>
  ({ id, when: { state, op, value }, note: "n" });

/** Feeds the values one by one, a second apart unless `gap` says otherwise, and gives back when each fire came. */
function run(m: Mark, start: Values[string], then: Values[string][], gap = 1000, quiet = 10000) {
  const w = P.markWatch([m], quiet);
  w.prime({ [m.when!.state]: start });
  const fired: number[] = [];
  then.forEach((v, i) => { if (w.see({ [m.when!.state]: v }, (i + 1) * gap).length) fired.push(i); });
  return fired;
}

describe("a mark", () => {
  it("fires nothing at the start, before anyone has done anything", () => {
    expect(run(mark("above", 45), 60, [61, 62])).toEqual([]);
    expect(run(mark("reach", true), true, [true])).toEqual([]);
  });

  it("above: fires when the value goes past it upwards, once per crossing", () => {
    // 30 → 50 crosses; 50 → 40 goes back; 40 → 55 crosses again.
    expect(run(mark("above", 45), 30, [40, 50, 52, 40, 55], 20_000)).toEqual([1, 4]);
  });

  it("below: the same the other way", () => {
    expect(run(mark("below", 10), 20, [15, 5, 4, 30, 2], 20_000)).toEqual([1, 4]);
  });

  it("cross: fires each way", () => {
    expect(run(mark("cross", 45), 30, [50, 40, 60], 20_000)).toEqual([0, 1, 2]);
  });

  it("reach: fires when the value gets there, or passes it on the way", () => {
    expect(run(mark("reach", 100), 0, [50, 100, 100, 20, 120], 20_000)).toEqual([1, 4]);
    expect(run(mark("reach", true), false, [true, false, true], 20_000)).toEqual([0, 2]);
    expect(run(mark("reach", "landed"), "flying", ["flying", "landed"])).toEqual([1]);
  });

  it("fires once for a value that wobbles around the threshold (the band)", () => {
    // 45 ± 0.3 for a while: one crossing, not one each time it goes over.
    const wobble = [45.2, 44.8, 45.3, 44.7, 45.1, 44.9, 45.2];
    expect(run(mark("above", 45), 40, wobble, 20_000)).toEqual([0]);
    expect(run(mark("cross", 45), 40, wobble, 20_000)).toEqual([0]);
    // Back past the band (2% of 45 is 0.9), and it can fire again.
    expect(run(mark("above", 45), 40, [46, 44, 46], 20_000)).toEqual([0, 2]);
  });

  it("never fires in a burst: the same mark again within 10 s is folded into the first", () => {
    // Real crossings, but 1 s apart: only the first, then the next one after 10 s.
    const values = [50, 40, 50, 40, 50, 40, 50, 40, 50, 40, 50, 40, 50];
    expect(run(mark("above", 45), 30, values, 1000)).toEqual([0, 10]);
  });

  it("a state that appears later counts as coming from nothing, so it can fire at once", () => {
    const w = P.markWatch([mark("reach", true, "landed")]);
    w.prime({ speed: 3 });
    expect(w.see({ speed: 3, landed: true }, 1000)).toEqual(["m"]);
  });

  it("only watches its own state, and skips values that didn't change", () => {
    const w = P.markWatch([mark("above", 5, "a", "ma"), mark("above", 5, "b", "mb")]);
    w.prime({ a: 0, b: 0 });
    expect(w.see({ a: 9, b: 0 }, 1)).toEqual(["ma"]);
    expect(w.see({ a: 9, b: 9 }, 2)).toEqual(["mb"]);
    expect(w.see({ a: 9, b: 9 }, 3)).toEqual([]);
  });

  it("a moment fired by the widget itself has the same quiet time", () => {
    const w = P.markWatch([{ id: "done", when: null, note: "n" }]);
    expect(w.has("done")).toBe(true);
    expect(w.fire("done", 0)).toBe(true);
    expect(w.fire("done", 5000)).toBe(false);
    expect(w.fire("done", 10_000)).toBe(true);
    expect(w.fire("nope", 50_000)).toBe(false);
  });
});

describe("a mark's note", () => {
  it("quotes the state as numbers read, and leaves a name it doesn't know", () => {
    expect(P.fillNote("The ball landed {range} m away at {angle}°; {missing}.", { range: 40.81632653, angle: 45, landed: true }))
      .toBe("The ball landed 40.8 m away at 45°; {missing}.");
    expect(P.fillNote("Full: {full}, {who}", { full: true, who: "Ana" })).toBe("Full: true, Ana");
  });
});

describe("a state value", () => {
  it("is a finite number, true or false, or a text cut to 200", () => {
    expect(P.stateValue(3)).toBe(3);
    expect(P.stateValue(NaN)).toBeUndefined();
    expect(P.stateValue(Infinity)).toBeUndefined();
    expect(P.stateValue(false)).toBe(false);
    expect((P.stateValue("a".repeat(500)) as string).length).toBe(200);
    expect(P.stateValue({ x: 1 })).toBeUndefined();
    expect(P.stateValue(null)).toBeUndefined();
  });
});

describe("the state goes to the page", () => {
  /** A clock moved by hand. */
  function clock() {
    let t = 0;
    const timers: { at: number; f: () => void }[] = [];
    return {
      now: () => t,
      later: (f: () => void, ms: number) => { timers.push({ at: t + ms, f }); },
      to(ms: number) {
        t = ms;
        for (const x of timers.filter((x) => x.at <= t).sort((a, b) => a.at - b.at)) {
          timers.splice(timers.indexOf(x), 1);
          x.f();
        }
      },
    };
  }

  it("at most 10 times a second however often it changes, and the last change always goes", () => {
    const c = clock();
    const sent: number[] = [];
    const out = P.throttle(() => sent.push(c.now()), 100, c);
    // A lab's loop reports 60 times a second for a second.
    for (let i = 0; i <= 60; i++) {
      c.to(Math.round((i * 1000) / 60));
      out.poke();
    }
    c.to(1100);
    c.to(1200);
    // 61 changes in a second, and from 0 to 1.1 s at most one message each 100 ms.
    expect(sent.length).toBeLessThanOrEqual(12);
    expect(sent.length).toBeGreaterThanOrEqual(10);
    for (let i = 1; i < sent.length; i++) expect(sent[i] - sent[i - 1]).toBeGreaterThanOrEqual(100);
    // The last change (at 1000 ms) went out, at most 100 ms later.
    expect(sent.at(-1)).toBeGreaterThanOrEqual(1000);
    expect(sent.at(-1)).toBeLessThanOrEqual(1100);
  });

  it("the first change goes at once, and flush sends what's waiting now (before a mark)", () => {
    const c = clock();
    const sent: number[] = [];
    const out = P.throttle(() => sent.push(c.now()), 100, c);
    out.poke();
    expect(sent).toEqual([0]);
    c.to(30);
    out.poke();
    expect(sent).toEqual([0]);
    out.flush();
    expect(sent).toEqual([0, 30]);
    c.to(200);
    expect(sent).toEqual([0, 30]);
  });
});
