// The parts of the widget kit that only compute (public/widget-frame/pure.js): order, ticks, numbers, scales, plots, time.
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";

interface Pure {
  shuffled<T>(list: T[], says: (x: T) => string): T[];
  clamp(n: number, lo: number, hi: number): number;
  niceTicks(lo: number, hi: number, count: number): { step: number; ticks: number[] };
  decimalsOf(step: number): number;
  fmt(value: unknown, digits?: number): string;
  snap(value: number, min: number, max: number, step: number): number;
  makeScale(view: { x: number[]; y: number[] }, box: { left: number; top: number; width: number; height: number }): {
    sx: number; sy: number; px(x: number): number; py(y: number): number; wx(px: number): number; wy(py: number): number;
  };
  inside(area: { x: number[]; y: number[] }, x: number, y: number): { x: number; y: number };
  sample(f: (x: number) => unknown, from: number, to: number, n: number, yLo: number, yHi: number): number[][][];
  stepper(step: number, most: number): (seconds: number) => number;
  splitText(text: string): { kind: string; text: string }[];
  oneLine(message: unknown): string;
  lineOf(error: unknown): number | null;
  arrowHead(x1: number, y1: number, x2: number, y2: number, size: number): number[][];
}
// Run as the frame runs it: a classic script that sets one global.
runInThisContext(readFileSync(path.join(import.meta.dirname, "../../public/widget-frame/pure.js"), "utf8"));
const P = (globalThis as unknown as { widgetPure: Pure }).widgetPure;

describe("shuffled", () => {
  const words = ["Gas from the yeast", "Air from kneading", "Steam", "Sugar"];
  it("follows from the words, as in game.js: the same quiz always looks the same", () => {
    const a = P.shuffled(words, (w) => w);
    expect(P.shuffled([...words], (w) => w)).toEqual(a);
    expect([...a].sort()).toEqual([...words].sort());
  });
  it("never keeps the order it was written in", () => {
    for (const list of [["a", "b"], ["x", "y", "z"], words, ["1", "2", "3", "4"]]) expect(P.shuffled(list, (w) => w)).not.toEqual(list);
  });
});

describe("niceTicks", () => {
  it.each([
    [0, 10, 5, 2, [0, 2, 4, 6, 8, 10]],
    [-1.5, 1.5, 4, 1, [-1, 0, 1]],
    [0, 45, 5, 10, [0, 10, 20, 30, 40]],
    [0.5, 4, 4, 1, [1, 2, 3, 4]],
    [0, 0.003, 3, 0.001, [0, 0.001, 0.002, 0.003]],
  ])("%d to %d in about %d: step %d", (lo, hi, count, step, ticks) => {
    expect(P.niceTicks(lo, hi, count)).toEqual({ step, ticks });
  });
  it("gives nothing for an empty range", () => {
    expect(P.niceTicks(3, 3, 5).ticks).toEqual([]);
  });
});

describe("numbers", () => {
  it.each([[1, 0], [0.1, 1], [0.25, 2], [0.05, 2], [5, 0], [1e-7, 7], [NaN, 0]])("a step of %d has %d decimals", (step, n) => {
    expect(P.decimalsOf(step)).toBe(n);
  });
  it.each([
    [9.81, undefined, "9.81"], [12345, undefined, "12,300"], [2024, undefined, "2020"], [0.012345, undefined, "0.0123"],
    [-0.5, undefined, "-0.5"], [0, undefined, "0"], [1.23e7, undefined, "1.23 × 10⁷"], [4.5e-5, undefined, "4.5 × 10⁻⁵"],
    [2.5, 0, "3"], [-0.001, 1, "0.0"], [3, 2, "3.00"], [123456.7, 1, "123,456.7"], [Infinity, undefined, "—"], [NaN, 2, "—"], ["ok", undefined, "ok"],
  ])("%d with %s decimals reads %s", (value, digits, text) => {
    expect(P.fmt(value, digits)).toBe(text);
  });
  it("snaps onto a slider's steps from its min, inside its range", () => {
    expect(P.snap(0.33, 0, 1, 0.25)).toBe(0.25);
    expect(P.snap(7, 1, 9, 3)).toBe(7);
    expect(P.snap(8.6, 1, 9, 3)).toBe(9);
    expect(P.snap(-5, 0, 1, 0.1)).toBe(0);
    expect(P.snap(0.3, 0, 1, 0.1)).toBe(0.3);
  });
});

describe("makeScale", () => {
  const s = P.makeScale({ x: [0, 10], y: [-1, 1] }, { left: 40, top: 20, width: 500, height: 200 });
  it("puts the view in the box with y going up", () => {
    expect([s.px(0), s.px(10), s.py(1), s.py(-1), s.py(0)]).toEqual([40, 540, 20, 220, 120]);
  });
  it("goes back from pixels to the lab's units", () => {
    for (const x of [0, 2.5, 10]) expect(s.wx(s.px(x))).toBeCloseTo(x);
    for (const y of [-1, 0.3, 1]) expect(s.wy(s.py(y))).toBeCloseTo(y);
  });
  it("keeps a handle inside its area, also on a line", () => {
    expect(P.inside({ x: [0, 4], y: [1, 1] }, 9, -3)).toEqual({ x: 4, y: 1 });
  });
});

describe("sample", () => {
  it("draws a smooth function as one line", () => {
    const parts = P.sample((x) => x * x, 0, 2, 20, 0, 4);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toHaveLength(21);
  });
  it("breaks where the function has no value", () => {
    expect(P.sample((x) => (x > 0.45 && x < 0.55 ? NaN : x), 0, 1, 20, 0, 1)).toHaveLength(2);
    expect(P.sample(() => "no", 0, 1, 20, 0, 1)).toEqual([]);
  });
  it("breaks at a pole, but not on a steep line", () => {
    expect(P.sample(Math.tan, 0, 3, 300, -5, 5)).toHaveLength(2);
    expect(P.sample((x) => Math.exp(x), 0, 20, 100, 0, 10)).toHaveLength(1);
  });
  it("pulls far values in, so the line still leaves the drawing", () => {
    const [[, [, y]]] = P.sample((x) => (x === 0 ? 0 : 1e12), 0, 1, 2, 0, 1);
    expect(y).toBe(21);
  });
});

describe("stepper", () => {
  it("takes as many fixed steps as the time allows, and carries the rest", () => {
    const steps = P.stepper(1 / 60, 8);
    expect(steps(0)).toBe(0);
    expect(steps(1 / 60)).toBe(1);
    expect(steps(1 / 120)).toBe(0);
    expect(steps(1 / 120)).toBe(1);
    expect(steps(0.05)).toBe(3);
  });
  it("never leaps ahead after a long pause", () => {
    const steps = P.stepper(1 / 60, 8);
    expect(steps(5)).toBe(8);
    expect(steps(1 / 60)).toBe(1);
  });
});

describe("text", () => {
  it("splits maths and bold from words, and leaves a price alone", () => {
    expect(P.splitText("Speed is $v = d/t$, **not** $5")).toEqual([
      { kind: "text", text: "Speed is " }, { kind: "maths", text: "v = d/t" }, { kind: "text", text: ", " },
      { kind: "bold", text: "not" }, { kind: "text", text: " $5" },
    ]);
    expect(P.splitText("$\\$5$")).toEqual([{ kind: "maths", text: "\\$5" }]);
  });
  it("makes an error one line of at most 300 characters", () => {
    expect(P.oneLine("a\n  b\tc")).toBe("a b c");
    expect(P.oneLine("x".repeat(400))).toHaveLength(300);
    expect(P.oneLine("")).toBe("Something went wrong.");
  });
  it("finds the line of the lab's script in a stack", () => {
    expect(P.lineOf({ stack: "TypeError: x\n    at draw (lab.js:12:7)\n    at pass (http://h/widget-frame/lab.js:400:3)" })).toBe(12);
    expect(P.lineOf(new Error("no stack of ours"))).toBeNull();
    // Thrown by the kit itself on behalf of the script: the script's line, not the kit file's.
    expect(P.lineOf({ stack: "Error: x\n    at Object.report (http://h/widget-frame/lab.js:274:15)\n    at draw (lab.js:22:3)" })).toBe(22);
    expect(P.lineOf({ stack: "report@http://h/widget-frame/lab.js:274:15\ndraw@lab.js:22:3" })).toBe(22);
  });
  it("points an arrow's head back along the arrow", () => {
    const [tip, a, b] = P.arrowHead(0, 0, 10, 0, 2);
    expect(tip).toEqual([10, 0]);
    expect(a[0]).toBeLessThan(10);
    expect(a[1]).toBeCloseTo(-b[1]);
  });
});
