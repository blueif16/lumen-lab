// The widget kind "graph": what the model may write and what it's told when it's wrong, and the frame's own maths (the first
// part of public/widget-frame/graph.js): reading formulas, finding what is on a curve, and judging what a student drew.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkWidget } from "../../lib/widgets";
import { graph, type GraphMath } from "../../lib/widgets/kinds/graph";

type Fn = (x: number, y?: number) => number;
type Verdict = { ok: boolean; off: number; why: Record<string, unknown> | null };
interface Whole extends GraphMath {
  toTex(tree: unknown, options?: { now?: (name: string) => string | null }): string;
  gaps(tree: unknown, f: Fn, env: unknown, x0: number, x1: number, tall: number): { asymptotes: number[]; holes: { x: number; y: number }[] };
  sample(f: Fn, x0: number, x1: number, n: number, tall: number): { runs: number[][][]; breaks: { x: number; pole?: boolean }[] };
  integral(f: Fn, g: Fn, a: number, b: number): number;
  derivative(f: Fn, x: number, order: number, h: number): number;
  binned(values: number[], width?: number | null): { from: number; to: number; count: number }[];
  fitRange(values: number[]): [number, number];
  judgeSketch(xs: number[], mine: number[], its: number[], tall: number): Verdict;
  judgeBars(mine: number[], its: number[]): Verdict;
  judgePlace(at: number[], to: number[], nearX: number, nearY: number): Verdict;
}
const M = (globalThis as unknown as { graphMath: Whole }).graphMath;

const letters = ["a", "b", "c", "k"];
/** The value of a formula with x and these letters. */
const calc = (f: string, x = 0, at: Record<string, number> = {}) => {
  const w = M.world({ curves: [{ id: "q", f }], sliders: letters.map((id) => ({ id, value: at[id] ?? 1 })) });
  return w.curves.q.f(x);
};
const refuses = (f: string) => { try { M.parse(f, { letters }); return ""; } catch (e) { return (e as Error).message; } };
const check = (data: unknown) => graph.schema.safeParse(data);
const good = (data: unknown) => { const r = check(data); if (!r.success) throw new Error(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ")); return r.data as Record<string, never>; };
const issues = (data: unknown) => { const r = check(data); return r.success ? "" : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | "); };

describe("formulas", () => {
  it.each([
    ["2+3*4", 0, 14], ["-x^2", 3, -9], ["2^3^2", 0, 512], ["(1+2)(3+4)", 0, 21], ["2x(x+1)", 2, 12], ["6/2x", 3, 9],
    ["x^2 − 4", 3, 5], ["2 · x ÷ 4", 6, 3], ["x²", 5, 25], ["√(x)", 9, 3], ["2pi", 0, 2 * Math.PI], ["2π", 0, 2 * Math.PI], ["e^(-x)", 1, Math.exp(-1)],
    ["sin(x)^2 + cos(x)^2", 1.3, 1], ["sin²(x)", 1, Math.sin(1) ** 2], ["ln(e)", 0, 1], ["log(1000)", 0, 3], ["|x - 3|", 1, 2], ["|x|", -4, 4], ["floor(x)", -1.2, -2],
    ["if(x < 2, 3x, 6)", 1, 3], ["if(x < 2, 3x, 6)", 5, 6], ["max(1, x, 3)", 2, 3], ["1.5e2", 0, 150], ["x^(1/3)", -8, -2],
  ])("%s at %d is %d", (f, x, y) => expect(calc(f, x)).toBeCloseTo(y, 9));

  it("has no value where there is none", () => {
    for (const [f, x] of [["1/x", 0], ["sqrt(x)", -1], ["ln(x)", 0], ["0/0", 0], ["(-2)^0.5", 0]] as const) expect(Number.isFinite(calc(f, x))).toBe(false);
  });
  it("reads letters, also next to each other", () => expect(calc("a*b x + c", 2, { a: 3, b: 4, c: 5 })).toBe(29));
  it("says in words what it can't read", () => {
    expect(refuses("2*(x+1")).toMatch(/\)/);
    expect(refuses("foo(x)")).toMatch(/foo/);
    expect(refuses("2 +")).not.toBe("");
    expect(refuses("x = 3; alert(1)")).not.toBe("");
  });
  it("never runs anything", () => {
    for (const f of ["constructor", "this", "x.constructor", "__proto__", "toString()", "[]", "`x`", "globalThis", "a=>a"]) expect(refuses(f)).not.toBe("");
    expect(readFileSync(join(process.cwd(), "public/widget-frame/graph.js"), "utf8")).not.toMatch(/\beval\s*\(|new Function|\bFunction\s*\(/);
  });
  it("writes them as in a book, with a minus gone into the sum", () => {
    const tree = M.parse("a*(x-b)^2+c", { letters });
    expect(M.toTex(tree)).toBe("a (x-b)^{2}+c");
    expect(M.toTex(tree, { now: (n) => ({ a: "2", b: "−3", c: "−1" })[n] ?? null })).toBe("2 (x+3)^{2}-1");
  });
});

describe("a formula in pieces, as maths", () => {
  const tex = (f: string) => M.toTex(M.parse(f));
  it("says where each piece holds", () => {
    expect(tex("if(x<0, -1, if(x<2, x^2, 5))")).toBe(String.raw`\begin{cases}-1&x< 0\\x^{2}&0 \le x< 2\\5&x \ge 2\end{cases}`);
    expect(tex("if(x>=3, 1, 0)")).toBe(String.raw`\begin{cases}1&x\ge 3\\0&x < 3\end{cases}`);
  });
  it("claims nothing it can't say in one line", () => expect(tex("if(x>5, 1, if(x<0, 2, 3))")).toBe(String.raw`\begin{cases}1&x> 5\\2&x< 0\\3\end{cases}`));
});

describe("what is on a curve", () => {
  it("zeros, also where it only touches", () => {
    expect(M.zeros((x) => x * x - 4, -5, 5)).toEqual([-2, 2]);
    expect(M.zeros((x) => (x - 1) ** 2, -5, 5).map((x) => Number(x.toFixed(3)))).toEqual([1]);
    expect(M.zeros((x) => 1 / x, -5, 5)).toEqual([]);
  });
  it.each([100, 401, 550, 551, 777])("turns, however the places fall (%d of them)", (n) => {
    const f = (x: number) => x ** 3 / 3 - x;
    const t = M.turns(f, M.sample(f, -3, 3, n, 6).runs, 6, 6);
    expect(t.map((p) => [Number(p.x.toFixed(4)), Number(p.y.toFixed(4))])).toEqual([[-1, 0.6667], [1, -0.6667]]);
    const even = (x: number) => x * x - 2;
    expect(M.turns(even, M.sample(even, -4, 4, n, 14).runs, 8, 14)).toEqual([{ kind: "min", x: 0, y: -2 }]);
    expect(M.turns(() => 3, M.sample(() => 3, -4, 4, n, 14).runs, 8, 14)).toEqual([]);
  });
  it("is never drawn across a pole or a jump", () => {
    const tan = M.sample(Math.tan, -5, 5, 400, 10);
    expect(tan.breaks.map((b) => Number(b.x.toFixed(3)))).toEqual([-4.712, -1.571, 1.571, 4.712]);
    for (const run of tan.runs) for (let i = 1; i < run.length; i++) expect(run[i][1]).toBeGreaterThanOrEqual(run[i - 1][1]);
    const steps = M.sample(Math.floor, -2.5, 2.5, 400, 6);
    expect(steps.breaks.map((b) => Math.round(b.x) + 0)).toEqual([-2, -1, 0, 1, 2]);
    expect(M.sample((x) => 200 * x, -5, 5, 400, 10).breaks).toEqual([]); // steep isn't broken
  });
  it("asymptotes and holes", () => {
    const w = M.world({ curves: [{ id: "f", f: "(x^2-4)/((x-2)(x+1))" }] }) as unknown as { env: unknown; curves: Record<string, { tree: unknown; f: Fn }> };
    const g = M.gaps(w.curves.f.tree, w.curves.f.f, w.env, -6, 6, 14);
    expect(g.asymptotes).toEqual([-1]);
    expect(g.holes.map((h) => [h.x, Number(h.y.toFixed(4))])).toEqual([[2, 1.3333]]);
  });
  it("areas and slopes", () => {
    expect(M.integral((x) => x * x, () => 0, 0, 3)).toBeCloseTo(9, 8);
    expect(M.integral((x) => x, (x) => x * x, 0, 1)).toBeCloseTo(1 / 6, 8);
    expect(M.derivative(Math.sin, 0, 1, 1e-3)).toBeCloseTo(1, 6);
  });
  it("bins hold every value once", () => {
    const values = [1, 2, 2, 3, 5, 8, 13, 21, 21, 21];
    for (const width of [null, 1, 5]) expect(M.binned(values, width).reduce((s, b) => s + b.count, 0)).toBe(values.length);
  });
});

describe("judging a sketch", () => {
  const xs = Array.from({ length: 161 }, (_, i) => -5 + i / 16);
  const cubic = (x: number) => Math.min(10, Math.max(-10, x ** 3 / 4 - 3 * x)); // as much of it as is in view
  const judge = (mine: Fn, its: Fn = cubic) => M.judgeSketch(xs, xs.map((x) => mine(x)), xs.map((x) => its(x)), 20);
  it("a hand that shakes is right", () => {
    const v = judge((x) => cubic(x) + 0.3 * Math.sin(7 * x));
    expect(v.ok).toBe(true);
    expect(v.off).toBeGreaterThan(0.1);
  });
  it("says what is wrong: all of it too high", () => expect(judge((x) => cubic(x) + 4).why).toMatchObject({ kind: "shift", by: 4 }));
  it("a shift that the edge of the view cuts off is still told in full", () => {
    const high = (x: number) => Math.min(10, x ** 3 / 4 - 3 * x + 3);
    const why = judge(high).why as { by: number; x: number; y: number; you: number };
    expect(why).toMatchObject({ kind: "shift" });
    expect(why.by).toBeCloseTo(3, 1);
    expect(why.you - why.y).toBeCloseTo(3, 1); // the place it points at shows just that much
  });
  it("goes the other way", () => expect(judge((x) => 1.5 * x).why).toMatchObject({ kind: "way", from: -2, to: 2, up: false }));
  it("a turn in the wrong place", () => expect(judge((x) => cubic(x - 1)).why).toMatchObject({ kind: "moved", what: "max", x: -2 }));
  it("a turn that isn't there", () => expect(judge(() => 2, (x) => (x * x) / 3).why).toMatchObject({ kind: "missing", what: "min", x: 0 }));
  it("furthest off", () => expect(judge((x) => 3 * x, (x) => x).why?.kind).toBe("gap"));
  it("an empty one isn't right", () => expect(judge(() => NaN).ok).toBe(false));
});

describe("judging bars and points", () => {
  it("bars", () => {
    expect(M.judgeBars([34, 29, 17], [35, 28, 18]).ok).toBe(true);
    expect(M.judgeBars([20, 30, 18], [35, 28, 18]).why).toMatchObject({ kind: "order", more: 0, less: 1 });
    expect(M.judgeBars([35, 28, 26], [35, 28, 10]).why).toMatchObject({ kind: "gap", i: 2 });
  });
  it.each([[[-3, 4], null], [[4, -3], "swapped"], [[3, -4], "signs"], [[3, 4], "signX"], [[-3, -4], "signY"], [[-3, 1], "onlyY"], [[0, 4], "onlyX"], [[1, 1], "both"]] as const)("a point at %j", (at, kind) => {
    const v = M.judgePlace([...at], [-3, 4], 0.25, 0.25);
    expect(v.ok).toBe(kind === null);
    expect(v.why?.kind ?? null).toBe(kind);
  });
});

describe("what the model writes", () => {
  it("a formula is enough", () => {
    const d = good({ curves: "a*sin(b*x)" }) as unknown as { curves: unknown[]; sliders: { id: string }[]; x: { range: number[]; pi: boolean } };
    expect(d.curves).toEqual([{ id: "f", f: "a*sin(b*x)" }]);
    expect(d.sliders.map((s) => s.id)).toEqual(["a", "b"]);
    expect(d.x.pi).toBe(true);
  });
  it("a formula that says its own name is called by it", () => {
    const d = good({ curves: ["g(x) = x^2 - 3", "h(x) = g(x) + 2"] }) as unknown as { curves: { id: string }[]; sliders?: unknown };
    expect(d.curves.map((c) => c.id)).toEqual(["g", "h"]);
    expect(d.sliders).toBeUndefined();
    const v = good({ curves: ["d = v*x"], x: [0, 5] }) as unknown as { curves: { id: string }[]; sliders: { id: string }[] };
    expect([v.curves[0].id, v.sliders.map((s) => s.id)]).toEqual(["d", ["v"]]);
    expect(M.world(v).curves.d.kind).toBe("fn");
    expect((good({ curves: ["f'(x) = 2x"] }) as unknown as { curves: { label: string }[] }).curves[0].label).toBe("$f'(x)$");
    // With a slider r, "r = x" stays the place where x is r.
    expect(M.world(good({ curves: ["r = x"], sliders: [{ id: "r" }] })).curves.f.kind).toBe("relation");
  });
  it("takes the near misses it is sure about", () => {
    expect(good({ curves: ["x^2"], x: { min: 0, max: 4 } })).toMatchObject({ x: { range: [0, 4] } });
    expect(good({ bars: { Mon: 3, Tue: 4 } })).toMatchObject({ bars: [{ name: "Mon", value: 3 }, { name: "Tue", value: 4 }] });
    expect(good({ bars: [{ label: "Mon", value: 3 }, { label: "Tue", value: 4 }] })).toMatchObject({ bars: [{ name: "Mon" }, { name: "Tue" }] });
  });
  it("keeps no more states than a widget can have, whatever is in it", () => {
    const most = { curves: ["a*x+b", "c*x^2+d"], tangent: 1, secant: [0, 2], area: { under: "f", from: 0, to: 1, strips: 4 }, points: Array.from({ length: 6 }, (_, i) => ({ x: i, y: 0, drag: true })), task: { do: "match", to: { a: 2 } } };
    const o = graph.offers!({ kind: "graph", title: "t", data: good(most) } as never);
    expect(new Set([...o.state!, ...Object.keys(o.settable!)]).size).toBeLessThanOrEqual(40); // MAX_STATES in runtime.js: one more, and the widget stops
  });
  it("names no curve like a letter that is in use", () => expect((good({ curves: ["a(x-h)^2+k", "f*x"] }) as unknown as { curves: { id: string }[] }).curves.map((c) => c.id)).not.toContain("h"));
  it("shows as much of x as there is to see", () => {
    const range = (f: string) => (good({ curves: [f] }) as unknown as { x: { range: number[] } }).x.range;
    expect(range("x^2 - 4")).toEqual([-4, 4]);
    expect(range("sqrt(x)")[0]).toBe(0);
    expect(range("(x-12)(x+3)")[1]).toBeGreaterThan(12);
  });
  it("is the same when it is checked again", () => {
    for (const data of [{ curves: ["a*sin(b*x)"] }, { curves: ["a*x^2"], task: { do: "match", to: { a: 2 } } }, { points: [{ id: "P", x: 0, y: 0, drag: true }], task: { do: "place", to: { P: [3, -2] } } }, { bars: [["A", 1], ["B", 2]], task: { do: "sketch" } }, { data: [[1, 2], [2, 4], [3, 5]], curves: ["m*x+b"], task: { do: "match", to: "data" } }]) {
      const once = good(data);
      expect(good(JSON.parse(JSON.stringify(once)))).toEqual(once);
    }
  });
  it.each([
    [{}, /nothing to draw/],
    [{ curves: ["2*(x+1"] }, /curves\.0/],
    [{ curves: ["speed*x"] }, /speed/],
    [{ curves: ["y > x"] }, /regions/],
    [{ curves: ["ln(x)"], x: { range: [-5, -1] } }, /no value anywhere/],
    [{ curves: ["x^2"], y: { range: [-10, -5] } }, /in view/],
    [{ curves: ["asin(x)"], sliders: [{ id: "a", min: 0, max: 3 }] }, /a\*sin/],
    [{ curves: ["x"], points: [{ x: 1, on: "g" }] }, /no curve "g"/],
    [{ curves: ["a*x"], task: { do: "match", to: { a: 1 } } }, /already/],
    [{ curves: ["a*x"], task: { do: "match", to: { a: 99 } } }, /outside its slider/],
    [{ curves: ["x^2"], task: { do: "place", to: { P: [1, 1] } } }, /drag/],
    [{ curves: ["x^2 + y^2 = 4"], task: { do: "sketch" } }, /one y for each x/],
    [{ bars: [["A", 1], ["B", 2]], curves: ["x"] }, /bars stand on names/],
    [{ curves: ["a*x+b*x+c*x+d*x+k*x"] }, /at most 4 sliders/],
    [{ curves: ["T(t) = 20 + 65e^(-t/18)"] }, /always x/],
    [{ curves: ["5t^2"] }, /always x/],
    [{ points: Array.from({ length: 7 }, (_, i) => ({ x: i, y: 0, drag: true })) }, /at most 6 points they can move/],
    [{ curves: ["6x-x^2"], points: [{ id: "P", x: 1, on: "f" }], task: { do: "place", to: { P: [3, 8] } } }, /at y = 9, not 8/],
    [{ points: [{ id: "P", x: 1, y: 1, drag: true }], x: [-2, 2], task: { do: "place", to: { P: [3, 1] } } }, /isn't in view/],
    [{ curves: ["a*x"], x: [1, 5], y: [0, 5], task: { do: "match", to: { a: -3 } } }, /have to reach isn't in view/],
    [{ histogram: [1, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 6, 9, 12, 20], curves: ["1/(sd*sqrt(2pi))*e^(-(x-mean)^2/(2sd^2))"] }, /density/],
  ])("%j is refused with a reason", (data, reason) => expect(issues(data)).toMatch(reason));

  it("offers what he can read and move", () => {
    const spec = { kind: "graph" as const, title: "t", data: good({ curves: ["a*x^2"], tangent: 1, sliders: [{ id: "a", min: 0, max: 4, value: 1 }], task: { do: "match", to: { a: 3 } } }) };
    const o = graph.offers!(spec as never);
    expect(o.settable).toMatchObject({ a: { type: "number", min: 0, max: 4 }, tangent: { type: "number" }, table: { type: "boolean" } });
    expect(o.state).toEqual(expect.arrayContaining(["slope", "tries", "off", "done", "hints"]));
    expect(o.actions).toEqual(expect.arrayContaining(["zoom_in", "reset", "zeros", "hint", "solve"]));
  });

  const DIR = join(process.cwd(), "tests/widgets/fixtures");
  it.each(readdirSync(DIR).filter((f) => f.startsWith("graph-")))("%s passes", (f) => expect(checkWidget(JSON.parse(readFileSync(join(DIR, f), "utf8")))).toMatchObject({ ok: true }));
  it("the guide's own example passes, and the guide is short", () => {
    expect(checkWidget(JSON.parse(/```json\n([\s\S]*?)\n```/.exec(graph.guide)![1]))).toMatchObject({ ok: true });
    expect(graph.guide.split("\n").length).toBeLessThanOrEqual(25);
  });
});
