// The parts of the widget kit that only compute: order, ticks, numbers, scales, plots and time (public/widget-frame/pure.js),
// and the lab's own: its physics, areas, histograms, judging and the places of names (public/widget-frame/lab.js). Then what a
// lab's data may say (lib/widgets/schemas.ts) and that the guide's example is a lab that passes.
import { readFileSync } from "node:fs";
import path from "node:path";
import { createContext, runInContext, runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { checkWidget, WIDGET_KIT_MD } from "../../lib/widgets";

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

/* ---------- the lab ---------- */

type Range = [number, number];
interface Body { x: number; y: number; vx: number; vy: number; held?: boolean }
type End = Body | Range;
interface World {
  body(x: number, y: number, o?: Record<string, unknown>): Body;
  spring(a: End, b: End, o?: Record<string, unknown>): { length: number };
  rod(a: End, b: End, o?: Record<string, unknown>): { length: number };
  rope(a: End, b: End, o?: Record<string, unknown>): { length: number; beads?: Body[] };
  force(f: (b: Body) => Range): void;
  energy(): { kinetic: number; height: number; spring: number; total: number };
}
interface LabPure {
  seeded(text: string): () => number;
  chances(next: () => number): { random(a?: number | unknown[], b?: number): number; normal(mean?: number, sd?: number): number };
  widen(view: { x: Range; y: Range }, want: number): { x: Range; y: Range };
  integral(f: (x: number) => number, a: number, b: number): number;
  bins(list: number[], lo: number, hi: number, n: number): number[];
  judge(value: number, between: Range): "low" | "high" | "hit";
  judgeSeen(value: number, between: Range, digits?: number | null): "low" | "high" | "hit";
  compare(guess: Range[], truth: (x: number) => number): { mean: number; worst: { x: number; guess: number; truth: number }; n: number } | null;
  along(pts: Range[], x: number): number;
  nearest(place: (v: number) => Range, at: Range, c: { min: number; max: number; step: number }): number;
  pickSpot(spots: { box: number[]; cost?: number }[], o: { names: number[][]; dots: number[][]; room: number[]; keep?: number; air?: number }): number;
  makeWorld(o?: Record<string, unknown>): { world: World; step(dt: number): void };
}
const LAB = (() => {
  const window: Record<string, unknown> = { widgetPure: P };
  runInContext(readFileSync(path.join(import.meta.dirname, "../../public/widget-frame/lab.js"), "utf8"), createContext({ window }));
  return (window.widgetKinds as { lab: { pure: LabPure } }).lab.pure;
})();
const DT = 1 / 60;
/** Runs a world and gives the seconds between the first two times `read` turns from rising to falling, or falls through 0. */
const times = (step: (dt: number) => void, seconds: number, happens: (t: number) => boolean) => {
  const found: number[] = [];
  for (let i = 1; i <= seconds * 60; i++) {
    step(DT);
    if (happens(i * DT)) found.push(i * DT);
  }
  return found;
};

describe("a lab's world", () => {
  it("lets a weight on a spring swing in 2π√(m/k), whatever the pull of the earth", () => {
    for (const mass of [0.5, 1, 4]) {
      const { world, step } = LAB.makeWorld({ gravity: 9.8 });
      const b = world.body(0, -1.2, { mass });
      world.spring([0, 0], b, { k: 39.5, length: 1 });
      let before = b.vy;
      const tops = times(step, 8, () => { const top = before > 0 && b.vy <= 0; before = b.vy; return top; });
      const each = (tops.at(-1)! - tops[0]) / (tops.length - 1);
      expect(each).toBeCloseTo(2 * Math.PI * Math.sqrt(mass / 39.5), 2);
    }
  });
  it("lets a pendulum swing in 2π√(L/g), and keeps its rod as long as it is", () => {
    const { world, step } = LAB.makeWorld({ gravity: 9.8 });
    const [L, a] = [1.5, 0.08];
    const b = world.body(L * Math.sin(a), -L * Math.cos(a), { mass: 2 });
    world.rod([0, 0], b);
    let before = b.x;
    const through = times(step, 12, () => { const at = before > 0 && b.x <= 0; before = b.x; return at; });
    expect((through.at(-1)! - through[0]) / (through.length - 1)).toBeCloseTo(2 * Math.PI * Math.sqrt(L / 9.8), 2);
    expect(Math.hypot(b.x, b.y)).toBeCloseTo(L, 5);
  });
  it("keeps the energy of a swinging thing for a minute", () => {
    const { world, step } = LAB.makeWorld({ gravity: 9.8, collide: false });
    const b = world.body(1, 0);
    world.rod([0, 0], b);
    const c = world.body(2, 0);
    world.spring(b, c, { k: 60 });
    const at = world.energy().total;
    for (let i = 0; i < 3600; i++) step(DT);
    expect(Math.abs(world.energy().total - at)).toBeLessThan(0.05 * 9.8 * 3);
  });
  it("lets a thrown ball fly as it does on paper, and bounce to e² of its height", () => {
    const { world, step } = LAB.makeWorld({ gravity: 9.8, floor: 0, bounce: 0.8 });
    const b = world.body(0, 2, { vx: 3, r: 0 });
    let top = 0;
    let landed = false;
    for (let i = 1; i <= 100; i++) {
      step(DT);
      if (i === 30) expect([b.x, b.y]).toEqual([expect.closeTo(1.5, 6), expect.closeTo(2 - 4.9 * 0.25, 6)]);
      if (b.vy > 0) landed = true;
      if (landed) top = Math.max(top, b.y);
    }
    expect(top).toBeCloseTo(2 * 0.64, 1);
  });
  it("comes to rest on the floor instead of trembling", () => {
    const { world, step } = LAB.makeWorld({ floor: 0, bounce: 0.6 });
    const b = world.body(0, 1, { r: 0.2 });
    for (let i = 0; i < 600; i++) step(DT);
    expect([b.y, b.vy]).toEqual([0.2, 0]);
  });
  it("shares speed in a head-on hit as momentum and energy say", () => {
    const { world, step } = LAB.makeWorld({ gravity: 0, bounce: 1 });
    const [a, b] = [world.body(-1, 0, { mass: 3, vx: 2, r: 0.1 }), world.body(1, 0, { mass: 1, r: 0.1 })];
    for (let i = 0; i < 90; i++) step(DT);
    expect([a.vx, b.vx]).toEqual([expect.closeTo(1, 6), expect.closeTo(3, 6)]);
  });
  it("lets a rope hang loose, and never lets it grow longer", () => {
    const { world, step } = LAB.makeWorld({ floor: null });
    const b = world.body(0.5, 0, { mass: 1 });
    world.rope([0, 0], b, { length: 1.2, parts: 8 });
    let far = 0;
    for (let i = 0; i < 600; i++) { step(DT); far = Math.max(far, Math.hypot(b.x, b.y)); }
    expect(far).toBeLessThan(1.2 * 1.01);
    expect(far).toBeGreaterThan(1.15);
  });
  it("keeps a gas's energy with hundreds of particles, quickly", () => {
    const { world, step } = LAB.makeWorld({ gravity: 0, bounce: 1, left: 0, right: 10, floor: 0, ceiling: 10 });
    for (let i = 0; i < 300; i++) world.body(0.4 + (i % 20) * 0.48, 0.4 + Math.floor(i / 20) * 0.6, { r: 0.05, vx: Math.sin(i * 7) * 3, vy: Math.cos(i * 5) * 3 });
    const at = world.energy().kinetic;
    const cpu = process.cpuUsage();
    for (let i = 0; i < 300; i++) step(DT);
    expect(process.cpuUsage(cpu).user / 1000 / 300).toBeLessThan(12); // ms for a sixtieth of a second, on a busy machine
    expect(world.energy().kinetic).toBeCloseTo(at, 6);
  });
  it("says what is wrong with a body or a link", () => {
    const { world } = LAB.makeWorld();
    expect(() => world.body(NaN, 0)).toThrow("body(x, y) needs numbers");
    expect(() => world.body(0, 0, { mass: 0 })).toThrow("mass must be more than 0");
    expect(() => world.spring([0, 0], { x: 1, y: 1 } as Body)).toThrow("between two bodies of this world, or a body and a point");
  });
});

describe("a lab's numbers", () => {
  it("finds the area under a curve, below 0 as less", () => {
    expect(LAB.integral((x) => 8 * (1 - Math.exp(-x / 3)), 0, 8)).toBeCloseTo(64 - 24 * (1 - Math.exp(-8 / 3)), 8);
    expect(LAB.integral(Math.sin, 0, 2 * Math.PI)).toBeCloseTo(0, 10);
    expect(LAB.integral((x) => 1 / x, 0, 1)).toBeGreaterThan(0); // no value at 0
  });
  it("counts each number once, on the edges too", () => {
    expect(LAB.bins([0, 0.5, 1, 1.5, 2, 2, 7, NaN], 0, 2, 2)).toEqual([2, 4]);
    // Averages of three dice lie on multiples of a third, right on the edges: none may slip into the bin before.
    const thirds = Array.from({ length: 16 }, (_, i) => (i + 3) / 3);
    expect(LAB.bins(thirds, 1, 6 + 1 / 3, 16)).toEqual(new Array(16).fill(1));
  });
  it("draws the same numbers for the same lab, spread as they should be", () => {
    expect(LAB.seeded("a")()).toBe(LAB.seeded("a")());
    expect(LAB.seeded("a")()).not.toBe(LAB.seeded("b")());
    const { random, normal } = LAB.chances(LAB.seeded("dice"));
    const list = Array.from({ length: 20000 }, () => normal(100, 15));
    const mean = list.reduce((a, b) => a + b) / list.length;
    expect(Math.abs(mean - 100)).toBeLessThan(0.5);
    expect(Math.abs(Math.sqrt(list.reduce((s, x) => s + (x - mean) ** 2, 0) / list.length) - 15)).toBeLessThan(0.4);
    const dice = Array.from({ length: 6000 }, () => random([1, 2, 3, 4, 5, 6]));
    for (const n of [1, 2, 3, 4, 5, 6]) expect(Math.abs(dice.filter((d) => d === n).length - 1000)).toBeLessThan(110);
  });
  it("judges a goal with both ends in it", () => {
    expect([33.9, 34, 35, 36, 36.1].map((x) => LAB.judge(x, [34, 36]))).toEqual(["low", "hit", "hit", "hit", "high"]);
    expect(LAB.judge(0.1 + 0.2, [0.1, 0.3])).toBe("hit");
  });
  it("judges the number they see, so 33.96 that shows as 34.0 isn't too low for 34 to 36", () => {
    expect([33.96, 33.94, 36.04, 36.06, 34.02].map((x) => LAB.judgeSeen(x, [34, 36], 1))).toEqual(["hit", "low", "hit", "high", "hit"]);
    expect([LAB.judgeSeen(33.96, [34, 36], null), LAB.judgeSeen(33.94, [34, 36], null)]).toEqual(["hit", "low"]); // three figures
    expect(LAB.judgeSeen(33.96, [34, 36])).toBe("low"); // a slider's own value, which shows all it has
    expect(LAB.judgeSeen(34.02, [34.01, 34.04], 1)).toBe("hit"); // finer than what shows
  });
  it("finds where a drawn guess is furthest off", () => {
    const guess: Range[] = [[0, 0], [1, 1], [2, 2], [3, 3]];
    expect(LAB.compare(guess, (x) => x * x)).toMatchObject({ mean: 2, worst: { x: 3, guess: 3, truth: 9 }, n: 4 });
    expect(LAB.compare(guess, () => NaN)).toBeNull();
  });
  it("reads a tracked curve between its points, and nowhere else", () => {
    const pts: Range[] = [[0, 0], [1, 10], [3, 20]];
    expect([0, 0.5, 2, 3].map((x) => LAB.along(pts, x))).toEqual([0, 5, 15, 20]);
    expect([LAB.along(pts, 3.1), LAB.along([], 1)]).toEqual([NaN, NaN]);
  });
  it("finds the value of a slider pulled along a line, on its steps", () => {
    const onArc = (deg: number): Range => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
    expect(LAB.nearest(onArc, [0.1, 5], { min: 0, max: 180, step: 1 })).toBe(89);
    expect(LAB.nearest(onArc, [-4, -1], { min: 0, max: 180, step: 5 })).toBe(180);
    expect(LAB.nearest((v) => [v, 0], [0.12345, 3], { min: 0, max: 1, step: 0.0001 })).toBeCloseTo(0.1235, 3);
  });
  it("shows more of the world where there is room, away from 0", () => {
    expect(LAB.widen({ x: [0, 10], y: [0, 5] }, 4)).toEqual({ x: [0, 20], y: [0, 5] });
    expect(LAB.widen({ x: [-5, 5], y: [0, 5] }, 1)).toEqual({ x: [-5, 5], y: [0, 10] });
    expect(LAB.widen({ x: [-1, 1], y: [-1, 1] }, 2)).toEqual({ x: [-2, 2], y: [-1, 1] });
  });
  it("puts a name where no other name is, even over a line", () => {
    const spots = [{ box: [0, 0, 10, 10] }, { box: [20, 0, 30, 10] }];
    const room = [0, 0, 100, 100];
    expect(LAB.pickSpot(spots, { names: [[9, 0, 15, 10]], dots: [[22, 5], [24, 5], [26, 5]], room })).toBe(1);
    expect(LAB.pickSpot(spots, { names: [], dots: [[5, 5], [6, 5], [7, 5]], room })).toBe(1);
    expect(LAB.pickSpot([{ box: [-8, 0, 2, 10] }, spots[1]], { names: [], dots: [], room })).toBe(1);
    // A line right beside a name reads as a part of it.
    expect(LAB.pickSpot(spots, { names: [], dots: [[11, 5], [11, 6]], room, air: 3 })).toBe(1);
  });
});

describe("a lab's clock, guess and goals", () => {
  const lab = (data: Record<string, unknown>) => ({ kind: "lab", title: "A lab", data: { view: { x: [0, 10], y: [0, 5] }, script: "draw(() => { point(1, 1); });", ...data } });
  const readouts = [{ id: "far", label: "Landed at", unit: "m" }];
  const slider = { type: "slider", id: "speed", label: "Speed", min: 0, max: 10 };
  const good = (data: Record<string, unknown>) => {
    const check = checkWidget(lab(data));
    if (!check.ok) throw new Error(check.issues.join("; "));
    return check.spec.data as { controls: { id: string; kit?: true; [k: string]: unknown }[]; readouts: { id: string; kit?: true }[]; clock: unknown; graph: unknown; predict: Record<string, unknown> | null; goals: unknown[] };
  };
  const issues = (data: Record<string, unknown>) => {
    const check = checkWidget(lab(data));
    return check.ok ? "" : check.issues.join(" ");
  };

  it("leaves a lab without them as it was", () => {
    const data = good({ controls: [slider], readouts });
    expect([data.clock, data.graph, data.predict, data.goals]).toEqual([null, null, null, []]);
    expect([...data.controls, ...data.readouts].some((c) => c.kit)).toBe(false);
  });
  it("fills in how long it runs, the graph's time, and the scale and steps of a guess", () => {
    const data = good({ readouts, clock: {}, graph: { y: [0, 3] }, predict: { ask: "Where?", of: "far", along: "x", why: "So." } });
    expect(data.clock).toEqual({ until: 10 });
    expect(data.graph).toMatchObject({ x: [0, 10], y: [0, 3] });
    expect(data.predict).toMatchObject({ range: [0, 10], step: 0.1 });
  });
  it("tells him of the buttons and values the kit makes, and says the same when it is checked again", () => {
    const data = { controls: [slider], readouts, clock: { label: "Throw", until: 6 }, script: "loop(() => { track('height', 1); }); draw(() => {});",
      predict: { ask: "How far?", of: "far", range: [0, 60], why: "So." }, goals: [{ ask: "Get to 5.", of: "far", between: [4, 6], why: "So." }] };
    const once = good(data);
    expect(once.controls.filter((c) => c.kit).map((c) => c.id)).toEqual(["run", "paused", "slow", "step", "guess", "reading"]);
    expect(once.controls.find((c) => c.id === "guess")).toMatchObject({ min: 0, max: 60, unit: "m" });
    expect(once.readouts.filter((r) => r.kit).map((r) => r.id)).toEqual(["guess_off", "tries", "reached"]);
    expect(good(once as unknown as Record<string, unknown>)).toEqual(once);
  });
  it.each([
    ["a guess of nothing", { predict: { ask: "?", why: "So." } }, 'either "of"'],
    ["a guess of a readout there isn't", { readouts, predict: { ask: "?", of: "hight", range: [0, 1], why: "So." } }, '"hight" is no readout'],
    ["a guess with no scale", { readouts, predict: { ask: "?", of: "far", why: "So." } }, "value they can guess"],
    ["a drawn guess of a curve the script doesn't draw", { predict: { ask: "?", draw: "height", why: "So." } }, "track('height'"],
    ["a goal for nothing", { readouts, goals: [{ ask: "?", of: "speed", between: [0, 1], why: "So." }] }, '"speed" is no readout or slider'],
    ["a goal upside down", { readouts, goals: [{ ask: "?", of: "far", between: [5, 5], why: "So." }] }, "high above low"],
    ["a goal outside the drawing", { readouts, goals: [{ ask: "?", of: "far", between: [40, 50], along: "x", why: "So." }] }, "inside the view"],
    ["a graph without a height", { graph: { y: [3, 3] } }, "high above low"],
    ["a run of ten minutes", { clock: { until: 600 } }, "at most 120 seconds"],
    ["a button with the kit's own name", { controls: [{ type: "button", id: "run", label: "Go" }], clock: {} }, "the lab makes by itself"],
    ["a grip on something else than a slider", { controls: [{ type: "toggle", id: "a", label: "A" }], script: "grip('a', (x) => [x, 0]); draw(() => {});" }, 'grip("a")'],
  ])("says what is wrong with %s", (_, data, words) => {
    expect(issues(data)).toContain(words);
  });
});

describe("the guide's lab", () => {
  const guide = WIDGET_KIT_MD.slice(WIDGET_KIT_MD.indexOf("### lab\n")).split("\n### ")[0];
  it("is one that passes, with its script", () => {
    const json = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(guide)![1]);
    json.data.script = /```js\n([\s\S]*?)\n```/.exec(guide)![1];
    expect(checkWidget(json)).toMatchObject({ ok: true });
  });
  it("names everything a script may use", () => {
    const api = /const api = \{([\s\S]*?)\n {4}\};/.exec(readFileSync(path.join(import.meta.dirname, "../../public/widget-frame/lab.js"), "utf8"))![1];
    const names = [...api.matchAll(/^ {6}(?:get )?(\w+)(?=[(:,])/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(30);
    for (const name of names) expect(guide).toMatch(new RegExp(`\\b${name}\\b`));
  });
});
