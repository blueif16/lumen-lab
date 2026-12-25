// The concept map: what its data may hold (lib/widgets/kinds/concepts.ts) and what its frame computes
// (public/widget-frame/concepts.js, its first half): the layout on random maps, the way between two ideas, and what the map
// knows about a link a student drew.
import { readFileSync } from "node:fs";
import path from "node:path";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { checkWidget, offersOf, WIDGET_KIT_MD } from "../../lib/widgets";
import { concepts, type ConceptsData } from "../../lib/widgets/kinds/concepts";

/* ---------- the data ---------- */

type Raw = Record<string, unknown>;
const map = (data: Raw) => ({ kind: "concepts", title: "A map", data });
const base = () => ({
  ideas: [{ id: "a", name: "Rain" }, { id: "b", name: "River" }, { id: "c", name: "Sea" }] as (Raw | string)[],
  links: [{ from: "a", to: "b", says: "fills" }, { from: "b", to: "c", says: "runs into" }] as Raw[],
});
const issuesOf = (data: Raw) => { const c = checkWidget(map(data)); return c.ok ? [] : c.issues; };
const dataOf = (data: Raw) => {
  const c = checkWidget(map(data));
  if (!c.ok) throw new Error(c.issues.join("; "));
  return c.spec.data as unknown as ConceptsData;
};

describe("a map's data", () => {
  it("fills in what can be left out", () => {
    const d = dataOf(base());
    expect(d.start).toBe(3);
    expect(d.end).toBeNull();
    expect(d.ideas[0]).toEqual({ id: "a", name: "Rain", about: null, example: null, not: [] });
    expect(d.links[0]).toEqual({ from: "a", to: "b", says: "fills", why: null, not: [], find: null });
  });

  it("takes ideas by name alone, in any script, and links that name them", () => {
    const d = dataOf({ ideas: ["The rain", "河流", { name: "Sea" }], links: [{ from: "the rain", to: "河流", says: "fills" }, { from: "河流", to: "sea", says: "流进" }] });
    expect(d.ideas.map((x) => x.id)).toEqual(["the_rain", "idea2", "sea"]);
    expect(d.links.map((l) => [l.from, l.to])).toEqual([["the_rain", "idea2"], ["idea2", "sea"]]);
  });

  it("gives an idea another id when its own is a name the map uses itself", () => {
    const d = dataOf({ ideas: [{ id: "link", name: "Rain" }, { id: "all", name: "River" }, { name: "Done" }], links: [{ from: "link", to: "all", says: "x" }, { from: "all", to: "Done", says: "y" }] });
    expect(d.ideas.map((x) => x.id)).toEqual(["link_2", "all_2", "done_2"]);
    expect(d.links[0]).toMatchObject({ from: "link_2", to: "all_2" });
  });

  it("reads the wrong words of an open place as an object or a list", () => {
    const links = (not: unknown) => dataOf({ ...base(), links: [{ from: "a", to: "b", says: "fills", not }, base().links[1]] }).links[0].not;
    const want = [{ text: "dries up", why: "Rain adds water." }];
    expect(links({ "dries up": "Rain adds water." })).toEqual(want);
    expect(links([{ says: "dries up", why: "Rain adds water." }])).toEqual(want);
    expect(links([{ text: "dries up", why: "Rain adds water." }])).toEqual(want);
    expect(links(null)).toEqual([]);
  });

  it("reads find as a question, or as the frame's own when it's just true", () => {
    const find = (f: unknown) => dataOf({ ...base(), links: [...base().links, { from: "c", to: "a", says: "turns into", find: f }] }).links[2].find;
    expect([find("What closes the circle?"), find(true), find(false), find(null)]).toEqual(["What closes the circle?", "", null, null]);
  });

  it("keeps start inside the map", () => {
    expect([0, 2, 99].map((start) => dataOf({ ...base(), start }).start)).toEqual([1, 2, 3]);
  });

  it.each<[string, (d: ReturnType<typeof base>) => Raw, string]>([
    ["two ideas", (d) => ({ ...d, ideas: d.ideas.slice(0, 2) }), "3 to 16 ideas"],
    ["a link to nowhere", (d) => ({ ...d, links: [...d.links, { from: "a", to: "lake", says: "x" }] }), 'data.links.2.to: there is no idea "lake"; there are a, b, c'],
    ["a link back to itself", (d) => ({ ...d, links: [...d.links, { from: "a", to: "a", says: "x" }] }), "from one idea to another"],
    ["the same two joined twice", (d) => ({ ...d, links: [...d.links, { from: "a", to: "b", says: "feeds" }] }), "already joined this way"],
    ["an idea joined to nothing", (d) => ({ ...d, ideas: [...d.ideas, { id: "d", name: "Moon" }] }), '"Moon" is joined to nothing'],
    ["an id used twice", (d) => ({ ...d, ideas: [...d.ideas, { id: "a", name: "Moon" }] }), '"a" is used twice'],
    ["two ideas of one name", (d) => ({ ...d, ideas: [...d.ideas, { id: "d", name: "rain" }] }), "the same name"],
    ["an id that isn't one", (d) => ({ ...d, ideas: [{ id: "the rain", name: "Rain" }, ...d.ideas.slice(1)] }), "an id is a short name"],
    ["a wrong word without a reason", (d) => ({ ...d, links: [{ ...d.links[0], not: ["dries up"] }, d.links[1]] }), "a wrong word with why"],
    ["a wrong word that is the right one", (d) => ({ ...d, links: [{ ...d.links[0], not: { Fills: "no" } }, d.links[1]] }), "is the right one"],
    ["four wrong words", (d) => ({ ...d, links: [{ ...d.links[0], not: { p: "x", q: "x", r: "x", s: "x" } }, d.links[1]] }), "at most 3 wrong words"],
    ["a missing link between two that are joined", (d) => ({ ...d, links: [...d.links, { from: "b", to: "a", says: "x", find: true }] }), "nothing to find"],
  ])("refuses %s and says what to change", (_, change, words) => {
    expect(issuesOf(change(base())).join("; ")).toContain(words);
  });
});

describe("what a map offers him", () => {
  const spec = (data: Raw) => { const c = checkWidget(map(data)); if (!c.ok) throw new Error(c.issues.join("; ")); return c.spec; };
  it("each idea to bring or light up, and those with more in them to open", () => {
    const o = offersOf(spec({ ...base(), ideas: [{ id: "a", name: "Rain", about: "Water that falls." }, { id: "b", name: "River", not: { Road: "It has no water." } }, { id: "c", name: "Sea" }] }));
    expect(Object.keys(o.settable)).toEqual(["a", "b", "c", "all", "link_holds"]);
    expect(o.actions).toEqual(["next", "ask", "fill", "clear", "open_a", "open_b"]);
    expect(o.marks).toEqual(["done", "link"]);
  });
  it("stays inside the frame's limits for the biggest map: 20 actions, 40 states, 40 names on the parts", () => {
    const ideas = Array.from({ length: 16 }, (_, i) => ({ id: `idea_number_${i + 10}x`, name: `Idea ${i}`, about: "x" }));
    const o = offersOf(spec({ ideas, links: ideas.slice(1).map((x, i) => ({ from: ideas[i].id, to: x.id, says: "x" })) }));
    expect(o.actions.length).toBeLessThanOrEqual(20);
    expect(o.state.length).toBeLessThanOrEqual(40);
    for (const name of [...o.actions, ...o.state, `${ideas[0].id}-${ideas[1].id}`]) expect(name).toMatch(/^[\w.-]{1,40}$/);
  });
  it("has a guide, and the guide's own example passes", () => {
    expect(WIDGET_KIT_MD).toContain("### concepts");
    expect(checkWidget(JSON.parse(/```json\n([\s\S]*?)```/.exec(concepts.guide)![1]))).toMatchObject({ ok: true });
  });
});

/* ---------- the layout ---------- */

interface Rect { x: number; y: number; w: number; h: number }
type Point = [number, number];
interface Line { segments: [Point, Point, Point, Point][]; tip: Point; dir: Point; name: Rect }
interface Laid { em: number; ideas: Rect[]; links: Line[]; crossings: number; order: number[]; shape: "down" | "across" | "wheel" | "ring" | "rows"; hub: number | null }
interface Sizes { ideas: { w: number; h: number }[]; names: { w: number; h: number }[] }
interface Known { is: string; link?: { says: string } }
interface Pure {
  layout(n: number, links: Point[], variants: Sizes[], box: { w: number; h: number; most: number }): Laid;
  between(a: Rect, b: Rect, others: Rect[], size: { w: number; h: number }, lines?: Point[][], half?: Point): Line;
  judge(links: { from: number; to: number; says: string; here: boolean }[], from: number, to: number, says?: string): Known;
  way(n: number, links: Point[], a: number, b: number): { ideas: number[]; links: number[] };
  overlap(a: Rect, b: Rect, room?: number): number;
  onCurve(curve: Line["segments"][0], t: number): Point;
  trace(segments: Line["segments"]): Point[];
  meets(a: Point[], b: Point[]): number;
}
// Run as the frame runs them: classic scripts, one after the other.
const frame: Record<string, unknown> = {};
frame.window = frame;
createContext(frame);
for (const file of ["pure.js", "concepts.js"]) runInContext(readFileSync(path.join(import.meta.dirname, "../../public/widget-frame", file), "utf8"), frame);
const pure = (frame.widgetKinds as { concepts: { pure: Pure } }).concepts.pure;
/** Plain values, not the other context's. */
const own = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The same maps in every run. */
function randomMaps(count: number) {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const int = (a: number, b: number) => a + Math.floor(random() * (b - a + 1));
  return Array.from({ length: count }, () => {
    const n = int(3, 16);
    const links: Point[] = [];
    const add = (a: number, b: number) => { if (a !== b && links.length < 24 && !links.some((l) => l[0] === a && l[1] === b)) links.push([a, b]); };
    for (let v = 1; v < n; v++) { const u = int(Math.max(0, v - 5), v - 1); if (random() < 0.85) add(u, v); else add(v, u); }
    for (let k = int(0, Math.round(n * 0.6)); k > 0; k--) add(int(0, n - 1), int(0, n - 1));
    const size = (letters: number, most: number, k: number) => {
      const long = letters * 0.55 * k;
      const lines = Math.ceil(long / most);
      return { w: lines > 1 ? most : long, h: lines * 1.2 * k };
    };
    const [ideas, names] = [Array.from({ length: n }, () => int(2, 60)), links.map(() => int(1, 40))];
    const variants = [12.5, 9.2, 6.6].map((most) => ({
      ideas: ideas.map((c) => { const s = size(c, most, 1); return { w: s.w + 1.7, h: s.h + 1.2 }; }),
      names: names.map((c) => { const s = size(c, most * 0.65, 0.82); return { w: s.w + 0.6, h: s.h + 0.25 }; }),
    }));
    return { n, links, variants };
  });
}
const BOXES = [{ w: 420, h: 290, most: 16 }, { w: 700, h: 385, most: 19 }, { w: 1200, h: 680, most: 20 }];

describe("the layout, on 80 random maps in three boxes", () => {
  const all = randomMaps(80).flatMap((m) => BOXES.map((box) => ({ m, box, laid: pure.layout(m.n, m.links, m.variants, box) })));

  it("keeps everything inside the box", () => {
    for (const { box, laid } of all) for (const r of [...laid.ideas, ...laid.links.map((l) => l.name)]) {
      expect(Math.abs(r.x) + r.w / 2).toBeLessThanOrEqual(box.w / laid.em / 2 + 0.01);
      expect(Math.abs(r.y) + r.h / 2).toBeLessThanOrEqual(box.h / laid.em / 2 + 0.01);
    }
  });

  it("lets no idea and no name touch another", () => {
    let touching = 0;
    for (const { laid } of all) {
      const rects = [...laid.ideas, ...laid.links.map((l) => l.name)];
      rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => { if (pure.overlap(a, b, 0.05) > 0) touching++; }));
    }
    expect(touching).toBe(0);
  });

  it("runs no line over an idea or another link's name, and ends each at its idea", () => {
    let over = 0;
    for (const { m, laid } of all) laid.links.forEach((line, e) => {
      const [from, to] = m.links[e];
      for (const s of line.segments) for (let k = 0; k <= 12; k++) {
        const [x, y] = pure.onCurve(s, k / 12);
        const dot = { x, y, w: 0, h: 0 };
        laid.ideas.forEach((r, i) => { if (pure.overlap(r, dot, i === from || i === to ? -0.03 : 0.05) > 0) over++; });
        laid.links.forEach((l, j) => { if (j !== e && pure.overlap(l.name, dot, 0.05) > 0) over++; });
      }
      const [x, y] = line.tip;
      expect(Math.abs(pure.overlap(laid.ideas[to], { x, y, w: 0, h: 0 }))).toBeLessThan(0.02);
    });
    expect(over).toBe(0);
  });

  it("rarely crosses lines: most maps have none, and all together have fewer than one in twenty links", () => {
    const crossings = all.map((a) => a.laid.crossings);
    const links = all.reduce((sum, a) => sum + a.m.links.length, 0);
    expect(crossings.filter((c) => c === 0).length / crossings.length).toBeGreaterThan(0.6);
    expect(crossings.reduce((a, b) => a + b, 0) / links).toBeLessThan(0.05);
  });

  it("crosses no more lines than its order of ideas asks for, however they bend", () => {
    for (const { laid } of all.filter((a) => a.laid.crossings === 0)) {
      const paths = laid.links.map((l) => pure.trace(l.segments));
      paths.forEach((p, i) => paths.slice(i + 1).forEach((q) => expect(pure.meets(p, q)).toBe(0)));
    }
  });

  it("points each arrowhead the way its line arrives, and starts it where the line stops", () => {
    for (const { laid } of all) for (const { segments, tip, dir } of laid.links) {
      const [, , , end] = segments.at(-1)!;
      const [dx, dy] = [tip[0] - end[0], tip[1] - end[1]];
      const far = Math.hypot(dx, dy);
      expect(far).toBeCloseTo(0.5, 1);
      expect((dx * dir[0] + dy * dir[1]) / far).toBeGreaterThan(0.999);
    }
  });

  it("draws the same map the same way every time", () => {
    const { m, box, laid } = all[4];
    expect(own(pure.layout(m.n, m.links, m.variants, box))).toEqual(own(laid));
  });
});

describe("the shape follows from the links", () => {
  const sizes = (n: number, m: number): Sizes[] => [{ ideas: Array(n).fill({ w: 7, h: 2.4 }), names: Array(m).fill({ w: 3, h: 1.2 }) }];
  const lay = (n: number, links: Point[]) => pure.layout(n, links, sizes(n, links.length), BOXES[1]);

  it("a chain reads one way, each idea after the one it comes from", () => {
    const laid = lay(4, [[2, 0], [0, 3], [3, 1]]);
    const along = laid.shape === "across" ? "x" : "y";
    expect([2, 0, 3, 1].map((i) => laid.ideas[i][along])).toEqual([...[2, 0, 3, 1].map((i) => laid.ideas[i][along])].sort((a, b) => a - b));
  });
  it("one idea with its aspects is a wheel, whichever way the links go", () => {
    const laid = lay(7, [[0, 1], [0, 2], [3, 0], [4, 0], [0, 5], [6, 0]]);
    expect(laid).toMatchObject({ shape: "wheel", hub: 0 });
    expect(Math.hypot(laid.ideas[0].x, laid.ideas[0].y)).toBeLessThan(0.01);
  });
  it("a cycle is a ring", () => {
    expect(lay(5, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]]).shape).toBe("ring");
  });
  it("the links of a cycle bow outwards, along the ring", () => {
    const laid = lay(5, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]]);
    laid.links.forEach((l, i) => {
      const [a, b] = [laid.ideas[i], laid.ideas[(i + 1) % 5]];
      expect(Math.hypot(l.name.x, l.name.y)).toBeGreaterThan(Math.hypot((a.x + b.x) / 2, (a.y + b.y) / 2));
    });
  });
  it("a long chain goes in rows, there and back again, in type one can read", () => {
    const chain = Array.from({ length: 11 }, (_, i): Point => [i, i + 1]);
    const laid = lay(12, chain);
    expect(laid.shape).toBe("rows");
    expect(laid.em).toBeGreaterThan(14);
    // Each idea stands right beside or right below the one before it.
    for (let i = 1; i < 12; i++) expect(Math.min(Math.abs(laid.ideas[i].x - laid.ideas[i - 1].x), Math.abs(laid.ideas[i].y - laid.ideas[i - 1].y))).toBeLessThan(0.01);
    const rects = [...laid.ideas, ...laid.links.map((l) => l.name)];
    rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(pure.overlap(a, b)).toBeLessThan(0)));
  });
  it("a short chain, or one with a side branch, stays in one line", () => {
    expect(["down", "across"]).toContain(lay(4, [[0, 1], [1, 2], [2, 3]]).shape);
    expect(["down", "across"]).toContain(lay(6, [[0, 1], [1, 2], [2, 3], [3, 4], [5, 2]]).shape);
  });
  it("a cycle inside a bigger map goes down one side and up the other", () => {
    const laid = lay(5, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 1]]);
    expect(laid.order[2]).toBe(laid.order[4]);
  });
  it("two links between the same two ideas stand apart", () => {
    const laid = lay(3, [[0, 1], [1, 0], [1, 2]]);
    expect(pure.overlap(laid.links[0].name, laid.links[1].name)).toBeLessThan(0);
  });
});

/* ---------- the way between two ideas, and a link of their own ---------- */

describe("the way from one idea to another", () => {
  const links: Point[] = [[0, 1], [1, 2], [3, 2], [3, 4]];
  it("follows the arrows when it can, from where he starts", () => {
    expect(own(pure.way(5, links, 0, 2))).toEqual({ ideas: [0, 1, 2], links: [0, 1] });
    expect(own(pure.way(5, links, 2, 0))).toEqual({ ideas: [2, 1, 0], links: [1, 0] });
  });
  it("goes either way when the arrows don't lead there", () => {
    expect(own(pure.way(5, links, 0, 4))).toEqual({ ideas: [0, 1, 2, 3, 4], links: [0, 1, 2, 3] });
  });
  it("is only the two of them when nothing joins them", () => {
    expect(own(pure.way(6, links, 0, 5))).toEqual({ ideas: [0, 5], links: [] });
  });
});

describe("what the map knows about a link they drew", () => {
  const links = [{ from: 0, to: 1, says: "eats", here: true }, { from: 2, to: 0, says: "kills", here: false }];
  const judged = (from: number, to: number, says?: string) => pure.judge(links, from, to, says).is;
  it.each<[string, [number, number, string?], string]>([
    ["two that are joined already, either way", [1, 0], "joined"],
    ["the missing link, before it has a name", [0, 2], "found"],
    ["the missing link by its name, however it's typed", [2, 0, "  Kills. "], "found"],
    ["the missing link the wrong way round", [0, 2, "kills"], "turned"],
    ["the missing link in other words", [2, 0, "is deadly for"], "other"],
    ["two the map says nothing about", [1, 2, "helps"], "own"],
  ])("%s", (_, [from, to, says], is) => expect(judged(from, to, says)).toBe(is));

  it("draws it past what lies between, with its name clear of the ideas", () => {
    const [a, b, middle] = [{ x: -12, y: 0, w: 5, h: 2 }, { x: 12, y: 0, w: 5, h: 2 }, { x: 0, y: 0, w: 5, h: 2 }];
    const line = pure.between(a, b, [middle], { w: 4, h: 1.2 });
    for (let k = 0; k <= 20; k++) { const [x, y] = pure.onCurve(line.segments[0], k / 20); expect(pure.overlap(middle, { x, y, w: 0, h: 0 })).toBeLessThan(0); }
    for (const r of [a, b, middle]) expect(pure.overlap(r, line.name)).toBeLessThan(0);
  });
  it("crosses none of the map's lines where there is a way round, and stays on the map", () => {
    const [a, b] = [{ x: -8, y: 0, w: 4, h: 2 }, { x: 8, y: 0, w: 4, h: 2 }];
    const wall = pure.trace([[[0, -1], [0, 0], [0, 2], [0, 8]]]);
    const line = pure.between(a, b, [], { w: 3, h: 1.2 }, [wall], [14, 8]);
    const path = pure.trace(line.segments);
    expect(pure.meets(path, wall)).toBe(0);
    for (const [x, y] of path) expect(Math.abs(x) < 14 && Math.abs(y) < 8).toBe(true);
  });
});
