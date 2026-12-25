// The widget kind "graph". Functions, points and data on axes: formulas as text, sliders for their letters, no script.
// Everything about it on the server's side is in this file; its frame is public/widget-frame/graph.js and graph.css.
// docs/design/graph.md says what it is and why.
//
// The formulas are read by the frame's own code: the first part of graph.js only computes and runs here too, so what passes
// here draws there, and a mistake in a formula is said before anyone sees it.
import { z } from "zod";
import "../../../public/widget-frame/graph.js";
import type { WidgetSpec } from "../../board/types";
import type { Kind } from "./kind";

/* ---------- the frame's maths ---------- */

type Tree = [string, ...unknown[]];
type Fn = (x: number, y?: number) => number;
interface Context { letters?: string[]; curves?: string[] }
interface World {
  at: Record<string, number>;
  curves: Record<string, { id: string; kind: "fn" | "relation"; tree: Tree; f: Fn }>;
  regions: { F: Fn }[];
  value(source: number | string): number;
}
export interface GraphMath {
  TAKEN: Set<string>;
  parse(source: string, ctx?: Context): Tree;
  parseCurve(source: string, ctx?: Context): { kind: "fn" | "relation"; tree: Tree };
  parseRegion(source: string, ctx?: Context): { tree: Tree };
  uses(tree: Tree): Set<string>;
  world(data: unknown): World;
  zeros(f: Fn, x0: number, x1: number): number[];
  sample(f: Fn, x0: number, x1: number, n: number, tall: number): { runs: number[][][] };
  turns(f: Fn, runs: number[][][], wide: number, tall: number): { x: number; y: number }[];
  binned(values: number[], width?: number | null): { from: number; to: number; count: number }[];
  fitRange(values: number[], how?: { base?: boolean }): [number, number];
  contour(f: Fn, view: { x0: number; x1: number; y0: number; y1: number }, cols: number, rows: number): { fill: number[][][]; lines: number[][][] };
  named(source: string, letters?: string[]): { name: string; primes: number; of: string | null; body: string } | null;
}
const M = (globalThis as unknown as { graphMath: GraphMath }).graphMath;
export { M as graphMath };

/* ---------- what the model writes ---------- */

export const GRAPH_LIMITS = { curves: 4, series: 4, sliders: 4, points: 12, drag: 6, lines: 6, regions: 3, dots: 200, bars: 16, values: 500, label: 60, name: 40, ask: 200, notice: 240 } as const;
const L = GRAPH_LIMITS;

const words = (max: number) => z.string().trim().min(1, "can't be empty").max(max, `at most ${max} characters`);
const maybe = (max: number) => words(max).nullish().transform((t) => t ?? null);
const num = z.number({ error: "a number" });
/** A number, or a formula in the letters: 2, "a", "2pi", "f(a)". */
const amount = z.union([z.number(), z.string().trim().min(1).max(80)], { error: 'a number, or a formula as text such as "a" or "2pi"' });
const formula = z.string({ error: 'a formula as text, such as "x^2 - 4"' }).trim().min(1, "can't be empty").max(160, "at most 160 characters");
const id = z.string({ error: 'its letter, such as "a"' }).trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,11}$/, 'a short name of letters, digits and _, such as "a" or "speed"');
/** One thing where a list is meant is a list of one. */
const listOf = <T extends z.ZodType>(item: T, max: number, what: string) =>
  z.preprocess((v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(item).max(max, `at most ${max} ${what}`));
/** A shorter way to write the same thing: a bare formula for {"f": …}, a pair for {"x": …, "y": …}. */
const short = <T extends z.ZodType>(turn: (v: unknown) => unknown, item: T) => z.preprocess(turn, item);
const isText = (v: unknown) => typeof v === "string" || typeof v === "number";

const axis = short(
  (v) => {
    if (Array.isArray(v)) return { range: v };
    if (typeof v === "string") return { label: v };
    const o = (v ?? {}) as Record<string, unknown>;
    return o.range === undefined && o.min !== undefined && o.max !== undefined ? { ...o, range: [o.min, o.max] } : o;
  },
  z.object({
    label: maybe(L.name),
    unit: maybe(12),
    range: z.tuple([amount, amount], { error: "[low, high], two numbers" }).nullish().transform((r) => r ?? null),
    pi: z.boolean().nullish().transform((v) => v === true), // numbers in parts of pi: what a checked graph has
  }),
);
const curve = short((v) => (isText(v) ? { f: String(v) } : v), z.object({
  f: formula,
  name: id.nullish(),
  label: maybe(L.label),
  from: amount.nullish().transform((v) => v ?? null),
  to: amount.nullish().transform((v) => v ?? null),
  dash: z.boolean().nullish().transform((v) => v === true),
  id: z.string().nullish(), // what a checked graph has, when it is checked again
}));
const slider = z.object({ id, label: maybe(L.label), min: num.nullish(), max: num.nullish(), step: z.number().positive("more than 0").nullish(), value: num.nullish(), unit: maybe(12) });
const point = short((v) => (Array.isArray(v) ? { x: v[0], y: v[1], label: v[2] } : v), z.object({
  id: id.nullish(),
  x: amount,
  y: amount.nullish().transform((v) => v ?? null),
  label: maybe(L.label),
  drag: z.boolean().nullish().transform((v) => v === true),
  on: z.string().trim().nullish().transform((v) => v ?? null),
}));
const pair = z.tuple([num, num], { error: "[x, y], two numbers" });
const series = short((v) => (Array.isArray(v) ? { points: v } : v), z.object({
  label: maybe(L.label),
  points: z.array(pair).min(1, "at least one point").max(L.dots, `at most ${L.dots} points`),
  line: z.boolean().nullish().transform((v) => v === true),
}));
const bar = short((v) => (Array.isArray(v) ? { name: v[0], value: v[1] } : v && typeof v === "object" && "label" in v && !("name" in v) ? { ...v, name: v.label } : v), z.object({ name: z.coerce.string().trim().min(1, "can't be empty").max(L.name, `at most ${L.name} characters`), value: num }));
const histogram = short((v) => (Array.isArray(v) ? { values: v } : v), z.object({
  values: z.array(num).min(2, "at least 2 values").max(L.values, `at most ${L.values} values`),
  width: z.number().positive("more than 0").nullish().transform((v) => v ?? null),
  density: z.boolean().nullish().transform((v) => v === true),
}));
const line = z.object({ x: amount.nullish().transform((v) => v ?? null), y: amount.nullish().transform((v) => v ?? null), label: maybe(L.label) });
const region = short((v) => (isText(v) ? { f: v } : v), z.object({ f: formula, label: maybe(L.label) }));
const curveName = z.string().trim().nullish().transform((v) => v ?? null);
const area = z.object({ under: curveName, over: curveName, from: amount, to: amount, strips: amount.nullish().transform((v) => v ?? null), label: maybe(L.label) });
const tangent = short((v) => (isText(v) ? { at: v } : v), z.object({ on: curveName, at: amount }));
const secant = short((v) => (Array.isArray(v) ? { from: v[0], to: v[1] } : v), z.object({ on: curveName, from: amount, to: amount }));

const SHOW = { zeros: "zeros", roots: "zeros", extremes: "extremes", max: "extremes", min: "extremes", highest: "extremes", lowest: "extremes", crossings: "crossings", intersections: "crossings" } as const;
const show = z.enum(Object.keys(SHOW) as [keyof typeof SHOW], { error: '"zeros", "extremes" or "crossings"' }).transform((s) => SHOW[s]);

const task = z.discriminatedUnion("do", [
  z.object({ do: z.literal("sketch"), ask: maybe(L.ask), what: z.string().trim().nullish(), from: amount.nullish(), to: amount.nullish() }),
  z.object({ do: z.literal("match"), ask: maybe(L.ask), to: z.union([z.literal("data"), z.record(z.string(), z.union([num, pair]))], { error: 'where the letters must end up, such as {"a": 2, "b": -1}, or "data" for the best fit' }) }),
  z.object({ do: z.literal("place"), ask: maybe(L.ask), to: z.record(z.string(), z.tuple([amount, amount], { error: "[x, y]" })) }),
], { error: '"do" is "sketch" (they draw the curve), "match" (they move sliders or points until it fits) or "place" (they put a point somewhere)' });

const written = z.object({
  curves: listOf(curve, L.curves, "curves"),
  sliders: listOf(slider, L.sliders, "sliders"),
  points: z.preprocess((v) => (Array.isArray(v) && v.length && !Array.isArray(v[0]) && typeof v[0] !== "object" ? [v] : (v ?? [])), z.array(point).max(L.points, `at most ${L.points} points`)),
  data: z.preprocess((v) => (Array.isArray(v) && Array.isArray(v[0]) && typeof v[0][0] === "number" ? [v] : v), listOf(series, L.series, "series")),
  bars: z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v) : v), z.array(bar).min(2, "at least 2 bars").max(L.bars, `at most ${L.bars} bars`).nullish()).transform((v) => v ?? null),
  histogram: histogram.nullish().transform((v) => v ?? null),
  lines: listOf(line, L.lines, "lines"),
  regions: listOf(region, L.regions, "regions"),
  area: area.nullish().transform((v) => v ?? null),
  tangent: tangent.nullish().transform((v) => v ?? null),
  secant: secant.nullish().transform((v) => v ?? null),
  show: listOf(show, 3, "things to show").transform((s) => [...new Set(s)]),
  notice: maybe(L.notice),
  task: task.nullish().transform((v) => v ?? null),
  table: z.boolean().nullish().transform((v) => v === true),
  x: axis,
  y: axis,
});
type Written = z.infer<typeof written>;

/* ---------- what the frame gets ---------- */

/** 1, 2 or 5 times a power of ten: about a hundred stops on a slider. */
function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(rough));
  return Number(([1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999) ?? 10 * power).toPrecision(6));
}
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const onStep = (value: number, s: { min: number; max: number; step: number }) =>
  clamp(Number((s.min + Math.round((value - s.min) / s.step) * s.step).toPrecision(12)), s.min, s.max) + 0;

/** The states the graph keeps itself, which no slider or point may be called. */
const OWN = ["tangent", "slope", "secant", "area", "read", "table", "view", "off", "tries", "mistake", "done", "mean", "median", "sd"];
const CURVE_NAMES = ["f", "g", "h", "p", "q", "r", "s", "u"];

type Issue = (path: (string | number)[], message: string) => void;

function complete(w: Written, issue: Issue) {
  const say = (path: (string | number)[], e: unknown) => issue(path, e instanceof Error ? e.message : String(e));
  if (![w.curves, w.points, w.data, w.regions, w.lines].some((l) => l.length) && !w.bars && !w.histogram) {
    issue([], "nothing to draw: give it curves, points, data, regions, bars or a histogram");
    return null;
  }
  if (w.bars) {
    const more = (["curves", "points", "data", "regions"] as const).find((k) => w[k].length) ?? (["histogram", "area", "tangent", "secant"] as const).find((k) => w[k]);
    if (more) { issue([more], `bars stand on names, not on numbers, so ${more} can't go with them; put it into a graph of its own`); return null; }
    if (w.task && w.task.do !== "sketch") { issue(["task", "do"], 'with bars the task can only be "sketch": they guess how tall each one is'); return null; }
  }

  /* names */
  const known = new Set<string>(w.histogram ? ["mean", "median", "sd"] : []);
  const claim = (name: string, path: (string | number)[]) => {
    if (M.TAKEN.has(name) || OWN.includes(name)) issue(path, `"${name}" already means something in a graph; take another name`);
    else if (known.has(name)) issue(path, `"${name}" is used twice`);
    known.add(name);
  };
  w.sliders.forEach((s, i) => claim(s.id, ["sliders", i, "id"]));
  const spare = [..."ABCDEFGHJKLMNPQ"];
  const points = w.points.map((p, i) => {
    let name = p.id ?? (p.label && /^[A-Za-z][A-Za-z0-9]{0,5}$/.test(p.label) && !known.has(p.label) && !M.TAKEN.has(p.label) && !OWN.includes(p.label) ? p.label : null);
    if (!name) name = spare.find((c) => !known.has(c) && !w.points.some((q) => q.id === c || q.label === c)) ?? `P${i + 1}`;
    claim(name, ["points", i, "id"]);
    return { id: name, x: p.x, y: p.y, label: p.label, drag: p.drag, on: p.on };
  });
  const texts: string[] = [];
  const collect = (v: unknown) => { if (typeof v === "string") texts.push(v); };
  w.curves.forEach((c) => [c.f, c.from, c.to].forEach(collect));
  w.regions.forEach((r) => collect(r.f));
  points.forEach((p) => [p.x, p.y].forEach(collect));
  w.lines.forEach((l) => [l.x, l.y].forEach(collect));
  for (const o of [w.area && [w.area.from, w.area.to, w.area.strips], w.tangent && [w.tangent.at], w.secant && [w.secant.from, w.secant.to]]) o?.forEach(collect);
  // A curve isn't called h while a formula uses h as a number: a(x - h)^2 + k.
  const asLetter = (c: string) => texts.some((t) => new RegExp(`(?<![A-Za-z])${c}(?![A-Za-z'’(]|\\s*['’(])`).test(t));
  // "g(x) = 2x" and "d = v*x" say their name themselves.
  const declared = w.sliders.map((s) => s.id);
  const heads = w.curves.map((c) => { try { return M.named(c.f, declared); } catch { return null; } }); // what can't be read is said below
  const own = w.curves.map((c, i) => c.name ?? (c.id && !c.id.startsWith("curve") ? c.id : null) ?? (heads[i] && !heads[i].primes && !M.TAKEN.has(heads[i].name) && !OWN.includes(heads[i].name) ? heads[i].name : null));
  const curves = w.curves.map((c, i) => {
    const name = own[i] ?? CURVE_NAMES.find((n) => !known.has(n) && !own.includes(n) && !asLetter(n)) ?? `curve${i + 1}`;
    claim(name, ["curves", i, "name"]);
    const head = heads[i];
    // "f'(x) = 2x" is no curve one can call by that name, so the name is written on it instead.
    return { id: name, f: c.f, label: c.label ?? (head?.primes ? `$${head.name}${"'".repeat(head.primes)}(x)$` : null), from: c.from, to: c.to, dash: c.dash };
  });
  const names = curves.map((c) => c.id);

  /* the letters: every formula is read once, and a letter nobody declared gets a slider */
  const letters = [...w.sliders.map((s) => s.id), ...points.filter((p) => p.drag && !p.on).flatMap((p) => [`${p.id}.x`, `${p.id}.y`]), ...(w.histogram ? ["mean", "median", "sd"] : [])];
  const used = new Set<string>();
  let broken = false;
  const read = (path: (string | number)[], source: unknown, how: "value" | "curve" | "region" = "value", curvesSoFar = names) => {
    if (typeof source !== "string") return null;
    try {
      const ctx = { letters, curves: curvesSoFar };
      const tree = how === "curve" ? M.parseCurve(source, ctx).tree : how === "region" ? M.parseRegion(source, ctx).tree : M.parse(source, ctx);
      const has = M.uses(tree);
      if (how === "value" && (has.has("x") || has.has("y"))) throw new Error(`"${source}" has to be one number, so it can't use x or y; it may use the letters, or a curve at a place, such as "f(2)"`);
      for (const n of has) if (n !== "x" && n !== "y") used.add(n);
      return tree;
    } catch (e) {
      broken = true;
      say(path, e);
      return null;
    }
  };
  curves.forEach((c, i) => {
    // Along the axis it is always x: "T(t) = 20 + 65e^(-t/18)" would make a slider of t, and a flat line.
    const head = heads[i];
    const inT = head?.of && head.of !== "x" ? head.of : null;
    const tree = inT ? null : read(["curves", i, "f"], c.f, "curve", names.slice(0, i));
    const flat = !!tree && !M.uses(tree).has("x") && !M.uses(tree).has("y") && M.uses(tree).has("t") && !letters.includes("t");
    if (inT || flat) {
      broken = true;
      issue(["curves", i, "f"], `"${c.f}": the letter along the axis is always x here, also for time: write x for ${inT ?? "t"}, and say what it is in "x": {"label": "time"}`);
    }
    read(["curves", i, "from"], c.from);
    read(["curves", i, "to"], c.to);
  });
  w.regions.forEach((r, i) => read(["regions", i], r.f, "region"));
  points.forEach((p, i) => {
    read(["points", i, "x"], p.x);
    read(["points", i, "y"], p.y);
    if (p.on !== null && !names.includes(p.on)) { broken = true; issue(["points", i, "on"], `there is no curve "${p.on}"${names.length ? `; there are ${names.join(", ")}` : ""}`); }
    else if (p.on === null && p.y === null) { broken = true; issue(["points", i, "y"], 'a point needs a y, or "on" with the name of the curve it sits on'); }
    else if (p.drag && !p.on && (typeof p.x !== "number" || typeof p.y !== "number")) { broken = true; issue(["points", i], "a point they drag starts at two numbers; to move a slider's letters with it, leave drag out and give it the letters"); }
  });
  w.lines.forEach((l, i) => {
    if ((l.x === null) === (l.y === null)) { broken = true; issue(["lines", i], 'a line has an x (upright) or a y (flat), and not both; any other line is a curve, such as "2x + 1"'); }
    read(["lines", i, "x"], l.x);
    read(["lines", i, "y"], l.y);
  });
  const firstFn = curves.find((c) => { try { return M.parseCurve(c.f, { letters, curves: names }).kind === "fn"; } catch { return false; } })?.id ?? null;
  const onCurve = (path: (string | number)[], name: string | null) => {
    const at = name ?? firstFn;
    if (at === null || !names.includes(at)) { broken = true; issue(path, at === null ? "there is no curve for it" : `there is no curve "${at}"; there are ${names.join(", ")}`); }
    return at ?? "";
  };
  const slope = w.tangent && { on: onCurve(["tangent", "on"], w.tangent.on), at: w.tangent.at };
  const chord = w.secant && { on: onCurve(["secant", "on"], w.secant.on), from: w.secant.from, to: w.secant.to };
  const shade = w.area && { under: onCurve(["area", "under"], w.area.under), over: w.area.over === null ? null : onCurve(["area", "over"], w.area.over), from: w.area.from, to: w.area.to, strips: w.area.strips, label: w.area.label };
  if (slope) read(["tangent", "at"], slope.at);
  if (chord) { read(["secant", "from"], chord.from); read(["secant", "to"], chord.to); }
  if (shade) { read(["area", "from"], shade.from); read(["area", "to"], shade.to); read(["area", "strips"], shade.strips); }
  const moved = points.filter((p) => p.drag || p.on !== null);
  if (moved.length > L.drag) { issue(["points"], `at most ${L.drag} points they can move, and ${moved.map((p) => p.id).join(", ")} are ${moved.length}`); return null; }
  if (broken) return null;

  w.sliders.forEach((s, i) => { if (!used.has(s.id)) issue(["sliders", i, "id"], `no formula uses "${s.id}", so moving it changes nothing${M.TAKEN.has(`${s.id}sin`) && texts.some((t) => t.includes(`${s.id}sin`)) ? `; "${s.id}sin" is the inverse of sin, so write "${s.id}*sin(…)"` : ""}`); });
  const loose = [...used].filter((n) => !letters.includes(n) && !n.endsWith("()"));
  if (w.sliders.length + loose.length > L.sliders) issue(["sliders"], `at most ${L.sliders} sliders, and the formulas use ${[...w.sliders.map((s) => s.id), ...loose].join(", ")}; write numbers for some of them`);
  const sliders = [...w.sliders, ...loose.map((n) => ({ id: n, label: null, min: null, max: null, step: null, value: null, unit: null }))].map((s, i) => {
    const value = s.value ?? null;
    const min = s.min ?? (s.max != null ? Math.min(0, s.max - 10) : value !== null && Math.abs(value) > 5 ? -2 * Math.abs(value) : -5);
    const max = s.max ?? (value !== null && Math.abs(value) > 5 ? 2 * Math.abs(value) : Math.max(5, min + 10));
    if (!(max > min)) issue(["sliders", i, "max"], "max must be above min");
    const step = s.step && s.step <= max - min ? s.step : niceStep((max - min) / 100 || 1);
    return { id: s.id, label: s.label, min, max, step, value: onStep(value ?? clamp(1, min, max), { min, max, step }), unit: s.unit };
  });

  /* the axes */
  const fixed = (path: (string | number)[], r: [number | string, number | string] | null): { range: [number, number]; pi: boolean } | null => {
    if (!r) return null;
    try {
      const [lo, hi] = r.map((v) => M.world({}).value(v));
      if (!(hi > lo) || !Number.isFinite(hi - lo)) { issue(path, "[low, high] with high above low"); return null; }
      return { range: [lo, hi], pi: r.some((v) => typeof v === "string" && /pi|π/i.test(v)) };
    } catch (e) { say(path, e); return null; }
  };
  const [xr, yr] = [fixed(["x", "range"], w.x.range), fixed(["y", "range"], w.y.range)];
  let range = xr?.range ?? null;
  let pi = (xr?.pi ?? false) || w.x.pi;
  if (!range && !w.bars) {
    const at: number[] = [...w.data.flatMap((d) => d.points.map((p) => p[0])), ...points.flatMap((p) => (typeof p.x === "number" ? [p.x] : [])), ...(w.histogram?.values ?? []),
      ...(w.task?.do === "place" ? Object.values(w.task.to).flatMap((p) => p.filter((v) => typeof v === "number")) : [])];
    const trig = curves.some((c) => /(sin|cos|tan)\b|(sin|cos|tan)[ (a-z]/i.test(c.f));
    if (w.data.length || w.histogram) {
      const [lo, hi] = [Math.min(...at), Math.max(...at)];
      const pad = hi > lo ? (hi - lo) * 0.06 : Math.abs(hi) > 100 ? Math.abs(hi) * 0.05 : 2;
      const step = niceStep((hi - lo + 2 * pad) / 20);
      const near0 = lo >= 0 && lo < (hi - lo) * 0.35;
      range = [near0 ? 0 : Math.floor((lo - pad) / step) * step, hi <= 0 && -hi < (hi - lo) * 0.35 ? 0 : Math.ceil((hi + pad) / step) * step].map((v) => Number(v.toPrecision(12)) + 0) as [number, number];
    } else if (trig && w.x.unit === "°") range = [-360, 360];
    else if (trig) { range = [-2 * Math.PI, 2 * Math.PI]; pi = true; }
    else range = whereItHappens(curves, sliders, points, w, at);
  }

  const x = { label: w.x.label, unit: w.x.unit, range, pi };
  const y = { label: w.y.label, unit: w.y.unit, range: yr?.range ?? null };
  const out = {
    curves, sliders, points: points.map((p) => ({ ...p, drag: p.drag || p.on !== null })), data: w.data, bars: w.bars, histogram: w.histogram, lines: w.lines, regions: w.regions,
    area: shade, tangent: slope, secant: chord, show: w.show, notice: w.notice, task: null as ReturnType<typeof readTask>, table: w.table, x, y,
    // KaTeX only comes with a widget that has maths in its text (lib/widgets/srcdoc.ts): the formulas are written as maths.
    ...((curves.length || w.regions.length || sliders.length) && { maths: "$x$" }),
  };

  /* does it work? */
  let there: World;
  try { there = M.world(out); } catch (e) { say([], e); return null; }
  curves.forEach((c, i) => {
    const { kind, f } = there.curves[c.id];
    if (kind !== "fn" || !range) return;
    const heights = Array.from({ length: 241 }, (_, k) => f(range[0] + ((range[1] - range[0]) * k) / 240)).filter(Number.isFinite);
    if (!heights.length) issue(["curves", i, "f"], `"${c.f}" has no value anywhere from x = ${range[0]} to ${range[1]}; change x's range or the formula`);
    else if (y.range && !heights.some((v) => v >= y.range![0] && v <= y.range![1])) issue(["y", "range"], `none of "${c.f}" is in view: from x = ${range[0]} to ${range[1]} it runs from ${Number(Math.min(...heights).toPrecision(3))} to ${Number(Math.max(...heights).toPrecision(3))}`);
  });
  if (w.histogram && !w.histogram.density) {
    const tallest = Math.max(...M.binned(w.histogram.values, w.histogram.width).map((b) => b.count));
    curves.forEach((c) => {
      const { kind, f } = there.curves[c.id];
      if (kind !== "fn" || !range) return;
      const top = Math.max(...Array.from({ length: 121 }, (_, k) => Math.abs(f(range[0] + ((range[1] - range[0]) * k) / 120))).filter(Number.isFinite));
      if (top > 0 && top < tallest * 0.08) issue(["histogram"], `the bars count up to ${tallest}, and "${c.f}" is at most ${Number(top.toPrecision(2))}, so it would lie flat on the ground: for a curve of shares, "histogram": {"values": […], "density": true}`);
    });
  }
  if (w.task) out.task = readTask(w.task, out, there, issue);
  return out;
}

type Task =
  | { do: "sketch"; ask: string | null; what: string; from: number | null; to: number | null }
  | { do: "match"; ask: string | null; to: "data" | Record<string, number>; curves: string[] }
  | { do: "place"; ask: string | null; to: Record<string, [number | string, number | string]> };

/**
 * How much of x to show when nobody said: as far out as the curves cross zero, turn or have a point on them, and a bit more, so
 * x^2 - 4 shows its two zeros and not a thin spike. The same to both sides, or from 0 where nothing is left of it.
 */
function whereItHappens(curves: object[], sliders: object[], points: object[], w: Written, at: number[]): [number, number] {
  const spots = at.map(Math.abs);
  let left = false;
  try {
    const { curves: all, value } = M.world({ curves, sliders, points, histogram: w.histogram, x: { unit: w.x.unit } });
    for (const o of [w.tangent?.at, w.secant?.from, w.secant?.to, w.area?.from, w.area?.to, ...w.lines.map((l) => l.x)]) if (o !== null && o !== undefined) spots.push(Math.abs(value(o)));
    for (const { kind, f } of Object.values(all)) {
      if (kind !== "fn") { left = true; continue; }
      if (Number.isFinite(f(-0.5)) || Number.isFinite(f(-3))) left = true;
      const { runs } = M.sample(f, -20, 20, 800, 40);
      spots.push(...M.zeros(f, -20, 20).map(Math.abs), ...M.turns(f, runs, 40, 40).map((t) => Math.abs(t.x)));
    }
  } catch { return [-10, 10]; } // a formula that can't be worked out is said later
  if (!curves.length) return [-10, 10].map((v) => v * Math.max(1, Math.ceil(Math.max(0, ...spots) / 9))) as [number, number];
  const far = Math.max(2.6, ...spots.filter(Number.isFinite)) * 1.45;
  const round = [4, 5, 6, 8, 10, 12, 15, 20, 25, 30].find((n) => n >= far) ?? niceStep(far);
  return [left || at.some((v) => v < 0) || !curves.length ? -round : 0, round];
}

/** What isn't there is left out, so the graph he reads in the log is what it holds, and not a list of nothings. */
function prune<T>(v: T): T {
  if (Array.isArray(v)) return v.map(prune) as T;
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== false && !(Array.isArray(x) && !x.length)).map(([k, x]) => [k, prune(x)])) as T;
}

/** What they are asked to do, with everything it names there, and possible. */
function readTask(t: NonNullable<Written["task"]>, g: { curves: { id: string; f: string }[]; sliders: { id: string; min: number; max: number; step: number; value: number }[]; points: { id: string; drag: boolean; on: string | null; x: unknown; y: unknown }[]; data: { label: string | null; line: boolean; points: number[][] }[]; bars: unknown; x: { range: [number, number] | null }; y: { range: [number, number] | null } }, there: World, issue: Issue): Task | null {
  if (t.do === "sketch") {
    if (g.bars) return { do: "sketch", ask: t.ask, what: "bars", from: null, to: null };
    const things = [...g.curves.map((c) => c.id), ...g.data.map((_, i) => `data${i + 1}`)];
    const asked = t.what ? (things.includes(t.what) ? t.what : (g.data.findIndex((d) => d.label === t.what) + 1 && `data${g.data.findIndex((d) => d.label === t.what) + 1}`)) : things[0];
    if (!asked) { issue(["task", "what"], things.length ? `there is nothing called "${t.what}" to draw; there are ${things.join(", ")}` : "there is no curve or data for them to draw"); return null; }
    if (there.curves[asked]?.kind === "relation") { issue(["task", "what"], "they can only draw a curve that has one y for each x"); return null; }
    if (asked.startsWith("data") && g.data[Number(asked.slice(4)) - 1].points.length < 3) { issue(["task", "what"], "at least 3 points for them to draw"); return null; }
    try {
      const [from, to] = [t.from, t.to].map((v) => (v === null || v === undefined ? null : there.value(v)));
      if (from !== null && to !== null && !(to > from)) { issue(["task", "to"], "to must be above from"); return null; }
      return { do: "sketch", ask: t.ask, what: asked, from, to };
    } catch (e) { issue(["task", "from"], (e as Error).message); return null; }
  }
  if (t.do === "place") {
    const mine = g.points.filter((p) => p.drag);
    const names = Object.keys(t.to);
    if (!names.length) { issue(["task", "to"], 'say where each point belongs: {"P": [3, -2]}'); return null; }
    for (const n of names) {
      if (!mine.some((p) => p.id === n)) { issue(["task", "to", n], `there is no point "${n}" they can drag${mine.length ? `; there are ${mine.map((p) => p.id).join(", ")}` : '; give one "drag": true'}`); return null; }
      try {
        const [px, py] = t.to[n].map((v) => there.value(v));
        const on = mine.find((p) => p.id === n)?.on;
        const real = on ? there.curves[on].f(px) : py;
        if (!(Math.abs(real - py) <= 0.01 * (1 + Math.abs(real)))) { issue(["task", "to", n], `${n} stays on ${on}, and at x = ${px} that is at y = ${Number(real.toPrecision(6))}, not ${py}`); return null; }
        for (const [axis, v] of [["x", px], ["y", py]] as const) {
          const r = g[axis].range;
          if (r && (v < r[0] || v > r[1])) { issue(["task", "to", n], `${axis} = ${v} isn't in view, ${axis} runs from ${r[0]} to ${r[1]}: change its range`); return null; }
        }
      } catch (e) { issue(["task", "to", n], (e as Error).message); return null; }
    }
    return { do: "place", ask: t.ask, to: t.to };
  }
  // match: the letters' own values make the goal, so it can always be reached.
  const fns = g.curves.filter((c) => there.curves[c.id].kind === "fn");
  const uses = (id: string, seen = new Set<string>()): Set<string> => {
    for (const n of M.uses(there.curves[id].tree)) { if (n.endsWith("()")) uses(n.slice(0, -2), seen); else seen.add(n); }
    return seen;
  };
  if (t.to === "data") {
    if (!g.data.length) { issue(["task", "to"], "there is no data to fit a curve to"); return null; }
    const mover = fns.find((c) => [...uses(c.id)].some((n) => n in there.at));
    if (!mover) { issue(["task"], 'to fit data they need a curve with letters, such as "m*x + b"'); return null; }
    return { do: "match", ask: t.ask, to: "data", curves: [mover.id] };
  }
  const goal: Record<string, number> = {};
  for (const [name, v] of Object.entries(t.to)) {
    const s = g.sliders.find((o) => o.id === name);
    const p = g.points.find((o) => o.id === name && o.drag && !o.on);
    if (s && typeof v === "number") {
      if (v < s.min || v > s.max) { issue(["task", "to", name], `${v} is outside its slider, ${s.min} to ${s.max}`); return null; }
      goal[name] = onStep(v, s);
    } else if (p && Array.isArray(v)) { goal[`${name}.x`] = v[0]; goal[`${name}.y`] = v[1]; }
    else if (name in there.at && typeof v === "number") goal[name] = v;
    else { issue(["task", "to", name], `"${name}" is no slider${typeof v === "number" ? "" : " or point they can drag"}; there are ${[...g.sliders.map((o) => o.id), ...g.points.filter((o) => o.drag && !o.on).map((o) => o.id)].join(", ") || "none"}`); return null; }
  }
  const moving = fns.filter((c) => [...uses(c.id)].some((n) => n in goal)).map((c) => c.id);
  if (!moving.length) { issue(["task", "to"], 'no curve with one y for each x uses these letters; to put a point somewhere, "do" is "place"'); return null; }
  if (Object.entries(goal).every(([n, v]) => Math.abs(there.at[n] - v) < 1e-9)) { issue(["task", "to"], "they are there already when it starts: give the sliders another value to start from"); return null; }
  const [xr, yr] = [g.x.range, g.y.range];
  if (xr && yr) {
    const had = { ...there.at };
    Object.assign(there.at, goal);
    const seen = moving.some((id) => Array.from({ length: 241 }, (_, k) => there.curves[id].f(xr[0] + ((xr[1] - xr[0]) * k) / 240)).filter((v) => v >= yr[0] && v <= yr[1]).length > 12);
    Object.assign(there.at, had);
    if (!seen) { issue(["y", "range"], "the curve they have to reach isn't in view: change y's range, or leave it out"); return null; }
  }
  return { do: "match", ask: t.ask, to: goal, curves: moving };
}

export const graphDataSchema = z.unknown().transform((raw, ctx) => {
  const w = written.safeParse(raw);
  if (!w.success) {
    for (const i of w.error.issues) ctx.addIssue({ code: "custom", path: i.path, message: i.message });
    return z.NEVER;
  }
  let failed = false;
  const issue: Issue = (path, message) => { failed = true; ctx.addIssue({ code: "custom", path, message }); };
  const done = complete(w.data, issue);
  // Typed as if every part were there: the frame takes what is missing as none (graph.js, `build`), and so does `offers`.
  return done && !failed ? (prune(done) as Partial<typeof done>) : z.NEVER;
});
export type GraphData = z.infer<typeof graphDataSchema>;

/* ---------- what he can read and do ---------- */

function offers(spec: WidgetSpec): ReturnType<NonNullable<Kind["offers"]>> {
  const d = spec.data as GraphData;
  const settable: NonNullable<ReturnType<NonNullable<Kind["offers"]>>["settable"]> = {};
  const state: string[] = [];
  const units: Record<string, string> = {};
  const [ux, uy] = [d.x?.unit, d.y?.unit];
  const range = d.x?.range ?? [-1e9, 1e9];
  const along = (name: string) => { settable[name] = { type: "number", min: range[0], max: range[1] }; if (ux) units[name] = ux; };
  for (const s of d.sliders ?? []) { settable[s.id] = { type: "number", min: s.min, max: s.max }; if (s.unit) units[s.id] = s.unit; }
  for (const p of d.points ?? []) {
    if (!p.drag) continue;
    along(`${p.id}.x`);
    if (p.on) state.push(`${p.id}.y`);
    else settable[`${p.id}.y`] = { type: "number", min: -1e9, max: 1e9 };
    if (uy) units[`${p.id}.y`] = uy;
  }
  const place = (name: string, v: unknown) => { if (typeof v === "number") along(name); else state.push(name); };
  if (d.tangent) { place("tangent", d.tangent.at); state.push("slope"); }
  if (d.secant) { place("secant.from", d.secant.from); place("secant.to", d.secant.to); state.push("secant.slope"); }
  if (d.area) { place("area.from", d.area.from); place("area.to", d.area.to); state.push("area", ...(d.area.strips !== undefined && d.area.strips !== null ? ["area.strips"] : [])); }
  const actions: string[] = [];
  if (!d.bars) {
    if (d.curves?.length || d.data?.length) { along("x"); state.push("y", "read"); }
    for (const side of ["view.left", "view.right", "view.bottom", "view.top"]) settable[side] = { type: "number", min: -1e12, max: 1e12 };
    actions.push("zoom_in", "zoom_out", "reset");
    if (d.curves?.length) actions.push("zeros", "extremes");
    if ((d.curves?.length ?? 0) > 1) actions.push("crossings");
    if (d.curves?.length) actions.push("clear");
  }
  if (!d.bars) settable.table = { type: "boolean" }; // every bar already says its number
  if (d.task) {
    state.push("tries", "off", "mistake", "done", ...(d.task.do === "match" ? ["hints"] : []));
    actions.push(...(d.task.do === "match" ? ["hint"] : ["check"]), "again", "solve");
  }
  return { state, settable, actions, units };
}

const guide = `### graph
Functions, points and data on axes, without a script. For maths, and for anything that is a curve or a set of numbers: a throw, cooling tea, a budget, test scores. We do the drawing, the axes, zooming, reading off places, a table of values and the judging. Up to 4 curves.

- \`curves\`: formulas as text: \`"a*sin(b*x)"\`, \`"x^2 - 4"\`, \`"f'(x)"\` (the slope of the curve f), \`"x^2 + y^2 = r^2"\`, \`"if(x < 2, 3x, 6)"\`. Or \`{"f", "name", "label"}\`; \`label\` is written on the curve. Without names they are f, g, h, or what the formula calls itself: \`"g(x) = 2x"\`. The letter along the axis is always x, also for time: \`"5x^2"\` with \`"x": {"label": "time"}\`, never \`"5t^2"\`; every other letter is a slider. \`"from"\` and \`"to"\` in a curve end it there. Usual functions, \`pi\`, \`e\`, \`abs\`, \`floor\`, \`ln\`, \`log\`; angles in radians, or in degrees with \`"x": {"unit": "°"}\`.
- \`sliders\`: \`{"id": "a", "label", "min", "max", "value", "unit"}\` for the letters, up to 4. A letter without one gets a plain slider.
- \`x\` and \`y\`: \`{"label", "unit", "range": [low, high]}\`. Give x a range when the subject has one; leave y's out unless it matters.
- \`points\`: \`{"x", "y", "label"}\`; \`"drag": true\` lets them move it, \`"on": "f"\` keeps it on a curve. At most 6 can be dragged. \`"x": "h"\` with a slider's letter: dragging the point moves the slider.
- \`data\`: \`{"label", "points": [[x, y], …], "line": true}\`. Instead of all this, \`bars\`: \`[["Monday", 3], …]\`; or \`histogram\`: the plain list of values, whose \`mean\`, \`sd\` and \`median\` can be used in formulas. For a normal curve over it: \`{"values": […], "width": 2, "density": true}\`, so both are shares.
- To look closer: \`"tangent": 1\`, \`"secant": [1, 3]\`, \`"area": {"under": "f", "from": 0, "to": 3, "strips": 6}\`, \`"lines": [{"y": 2, "label"}]\`, \`"regions": ["2x + 3y <= 12"]\`, \`"show": ["zeros", "extremes", "crossings"]\`. Every number here can be a letter: \`"to": "b"\`. Asymptotes, holes and jumps are drawn by themselves.
- \`notice\`: one sentence on what to look for while they move things. With a task it's said at the end, so put the insight there.
- \`task\`, when they should do it themselves: \`{"do": "sketch"}\`, they draw the first curve, data or the bars before they see it, then see both laid over each other; \`{"do": "match", "to": {"a": 2, "b": -1}}\`, they move sliders until their curve lies on the dashed one, or \`"to": "data"\` for the best fit; \`{"do": "place", "to": {"P": [3, -2]}}\`, they drag the point there. The goal has to be in view. \`ask\` is the question in your words. Don't give the answer away in \`ask\` or a label.

Its states, all of which you can \`set\` unless they're worked out: every slider by its id, \`P.x\` and \`P.y\` of a point they drag, \`tangent\` (and \`slope\`), \`secant.from\`, \`secant.to\` (and \`secant.slope\`), \`area.from\`, \`area.to\` (and \`area\`), \`x\` (the place being read; and \`y\`), \`view.left\` \`.right\` \`.bottom\` \`.top\`, \`table\` (bars have none); with a task \`tries\`, \`off\`, \`mistake\`, \`done\`. Actions: \`zeros\`, \`extremes\`, \`crossings\` write those places on, \`clear\`, \`zoom_in\`, \`zoom_out\`, \`reset\`; with a task \`check\` or \`hint\`, \`again\`, \`solve\`. With a task its marks come by themselves: \`done\`, and \`stuck\` after two misses in a row, or after a lot of moves in a match that still doesn't fit; both say what was off. Point at a curve, a slider or a point by its name: \`"at": "w3.f"\`; also \`f.zero1\`, \`f.max1\`, \`cross1\`, \`x_axis\`.

\`\`\`json
{"kind": "graph", "title": "How fast tea cools", "data": {
  "curves": [{"f": "20 + 65*e^(-x/18)", "label": "the tea"}],
  "x": {"label": "time", "unit": "min", "range": [0, 60]}, "y": {"label": "temperature", "unit": "°C", "range": [0, 100]},
  "lines": [{"y": 20, "label": "the room"}],
  "task": {"do": "sketch", "ask": "A mug of tea starts at 85 °C. Draw how it cools over an hour."},
  "notice": "It cools fast while it's much hotter than the room, and ever slower as it gets close."}, "marks": []}
\`\`\``;

export const graph: Kind = {
  schema: graphDataSchema,
  guide,
  state: [],
  /** done: the task is finished. stuck: a second try in a row didn't work, or many moves in a match. Without a task neither fires. */
  marks: ["done", "stuck"],
  offers,
};
