// A 3D lab as data: what `explore` is filled in with, what the kit lists for him to set, press and read, and the sums the stage
// lays its names out by. How it looks and answers is driven in a browser: tests/lab3d/drive.ts.
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";
import type { WidgetSpec } from "../../lib/board/types";
import { checkWidget, offersOf } from "../../lib/widgets";
import type { Lab3dData } from "../../lib/widgets/lab3d";

const checked = (data: Record<string, unknown>): WidgetSpec & { data: Lab3dData } => {
  const c = checkWidget({ kind: "lab", title: "A lab", data: { stage: "3d", ...data } });
  if (!c.ok) throw new Error(c.issues.join(" | "));
  return c.spec as WidgetSpec & { data: Lab3dData };
};

describe("a lab as data", () => {
  it("needs only the name of a model, which becomes its asset", () => {
    const { data } = checked({ explore: { model: "skull" } });
    expect(data).toMatchObject({ assets: ["skull"], script: "", explore: { model: "skull", parts: [], tour: [], practice: [], flows: [] } });
  });
  it("takes names where a name is enough, and percent as a share or as yes", () => {
    const { explore } = checked({
      explore: {
        model: "skull", parts: ["mandible", { name: "Left eye socket", about: "Holds the eye." }], flows: ["airway"],
        tour: [{ title: "Half", cut: 0.4 }, { title: "Open", cut: true, apart: true }, { title: "Whole" }], practice: ["maxilla", { part: "mandible", ask: "Which bone moves?" }],
      },
    }).data;
    expect(explore!.parts).toEqual([{ name: "mandible", label: null, about: null }, { name: "left_eye_socket", label: null, about: "Holds the eye." }]);
    expect(explore!.tour.map((s) => [s.cut, s.apart])).toEqual([[40, 0], [50, 100], [0, 0]]);
    expect(explore!.practice.map((q) => q.part)).toEqual(["maxilla", "mandible"]);
    expect(explore!.flows[0]).toEqual({ path: "airway", label: null, color: null, seconds: null });
  });
  it("keeps names in other scripts, which have no action of their own", () => {
    const spec = checked({ explore: { parts: [{ name: "左心室", label: "左心室" }, "valve"] }, script: "part('valve', box(1));" });
    expect(spec.data.explore!.parts[0].name).toBe("左心室");
    expect(offersOf(spec).actions).toEqual(["whole", "look_valve"]);
  });
  it("comes out the same when it is checked again, as a saved one is", () => {
    const once = checked({ explore: { model: "eye", parts: ["lens"], tour: [{ title: "A", apart: 0.5 }], practice: ["lens"], flows: ["light_from_afar"] }, controls: [{ type: "slider", id: "age", label: "Age", min: 0, max: 80 }] });
    expect(checked(once.data as unknown as Record<string, unknown>)).toEqual(once);
  });
});

describe("what he can do with it", () => {
  it("is every tool, step, part and the practice, by name", () => {
    const o = offersOf(checked({ explore: { model: "eye", parts: ["lens", "iris"], tools: ["parts", "xray", "apart", "cut"], tour: [{ title: "A" }, { title: "B" }], practice: ["lens"], flows: ["light_from_afar"] } }));
    expect(Object.keys(o.settable)).toEqual(["step", "xray", "apart", "cut", "time", "playing"]);
    expect(o.settable.step).toEqual({ type: "number", min: 0, max: 2 });
    expect(o.actions).toEqual(["find", "whole", "look_lens", "look_iris"]);
    for (const s of ["part", "stop", "asked", "found", "of", "first_try", "tries", "tapped", "missed"]) expect(o.state).toContain(s);
  });
  it("is there for a script that uses a model, with its own cut taking the tool's place", () => {
    const o = offersOf(checked({ assets: ["skull"], script: "const s = model('skull'); cut(s, { normal: 'x' }); part('mandible');" }));
    expect(Object.keys(o.settable)).toEqual(["xray"]);
    expect(o.actions).toEqual(["whole", "look_mandible"]);
  });
  it("means the same part by a name written as words, in explore and in the script", () => {
    const spec = checked({ explore: { parts: ["Small gear"] }, script: "part('Small gear', gear(12));" });
    expect(spec.data.explore!.parts[0].name).toBe("small_gear");
    expect(offersOf(spec).actions).toEqual(["whole", "look_small_gear"]);
    expect(offersOf(checked({ assets: ["skull"], script: "model('skull'); part('Left eye socket');" })).actions).toEqual(["whole", "look_left_eye_socket"]);
  });
  it("leaves a lab of shapes alone, and a name the lab has itself is the lab's", () => {
    expect(offersOf(checked({ script: "box(1);" }))).toMatchObject({ settable: {}, actions: [], state: [] });
    const spec = checked({ explore: { model: "eye" }, controls: [{ type: "slider", id: "cut", label: "My cut", min: 0, max: 5 }] });
    expect(offersOf(spec).settable.cut).toMatchObject({ max: 5 });
    expect(spec.data.controls.filter((c) => c.id === "cut")).toHaveLength(1);
  });
  it("stays within the actions a frame takes, the lab's own first", () => {
    const parts = Array.from({ length: 24 }, (_, i) => `p${i}`);
    const o = offersOf(checked({ explore: { parts, practice: ["p0"] }, controls: [{ type: "button", id: "go", label: "Go" }], script: "action('reset', () => {}); part('p0', box(1));" }));
    expect(o.actions).toHaveLength(20);
    expect(o.actions).toEqual(expect.arrayContaining(["go", "reset", "find", "whole", "look_p0"]));
  });
});

interface Item { x: number; y: number; h: number; w: number; rank: number; was?: string }
interface Sums {
  spread(items: { want: number; h: number }[], lo: number, hi: number, gap: number): number[];
  sides(items: Item[], o: { left: number; right: number; lo: number; hi: number; gap: number; only?: string | null }): { left: Item[]; right: Item[] };
  inRows(items: Item[], o: { mid: number; lo: number; hi: number; gap: number; lines: number }): Record<"top" | "bottom", { it: Item; row: number; left: number }[]>;
  takeApart(boxes: { min: number[]; max: number[] }[]): number[][];
  stopsOf(samples: number[][], points: number[][]): number[];
  openShare(position: number[], index: number[] | null): number;
  nameLike(wanted: string, names: string[], labelOf: (n: string) => string): string | null;
  practiceOf(list: { part: string; ask?: string }[] | undefined, find: (name: string) => { name: string; path?: object } | null): { n: number; part: { name: string } }[];
}
const S = (() => {
  runInThisContext(readFileSync(path.join(process.cwd(), "public/widget-frame/stage3d.js"), "utf8"));
  return (globalThis as unknown as { widgetStage3dSums: Sums }).widgetStage3dSums;
})();
const item = (x: number, y: number, rank = 0, more: Partial<Item> = {}): Item => ({ x, y, h: 20, w: 80, rank, ...more });

describe("where the names go", () => {
  it("leaves each at its point where there is room, and moves neighbours just far enough", () => {
    expect(S.spread([{ want: 50, h: 20 }, { want: 200, h: 20 }], 0, 300, 5)).toEqual([40, 190]);
    expect(S.spread([{ want: 100, h: 20 }, { want: 100, h: 20 }], 0, 300, 4)).toEqual([78, 102]);
  });
  it.each([[0, 300], [40, 180]])("never lets two overlap or one leave the stage (%i to %i)", (lo, hi) => {
    const items = [10, 11, 12, 90, 91, 290].map((want) => ({ want, h: 20 }));
    const tops = S.spread(items, lo, hi, 2);
    tops.forEach((t, i) => {
      expect(t).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(t + 20).toBeLessThanOrEqual(hi + 1e-9);
      if (i) expect(t).toBeGreaterThanOrEqual(tops[i - 1] + 22 - 1e-9);
    });
  });
  it("puts a name on the side of its point, keeps it there near the middle, and leaves out the last ones when it's full", () => {
    const box = { left: 0, right: 200, lo: 0, hi: 44, gap: 2 };
    expect(S.sides([item(20, 5), item(180, 5)], box)).toMatchObject({ left: [{ x: 20 }], right: [{ x: 180 }] });
    expect(S.sides([item(95, 5, 0, { was: "right" })], box).right).toHaveLength(1);
    const many = S.sides([0, 1, 2, 3, 4, 5].map((rank) => item(20, rank * 7, rank)), box);
    expect([...many.left, ...many.right].map((i) => i.rank).sort()).toEqual([0, 1, 2, 3]);
    expect(S.sides([item(180, 5)], { ...box, only: "left" }).left).toHaveLength(1);
  });
  it("puts names in rows above and below a wide thing, each row without an overlap", () => {
    const out = S.inRows([10, 40, 60, 200, 210, 220].map((x, i) => item(x, i % 2 ? 90 : 10, i)), { mid: 50, lo: 0, hi: 250, gap: 10, lines: 2 });
    expect(out.top.length + out.bottom.length).toBe(6);
    for (const area of [out.top, out.bottom]) {
      for (const row of [0, 1]) {
        const lefts = area.filter((p) => p.row === row).map((p) => p.left).sort((a, b) => a - b);
        lefts.forEach((l, i) => i && expect(l - lefts[i - 1]).toBeGreaterThanOrEqual(90 - 1e-9));
      }
    }
  });
});

describe("taking a thing apart", () => {
  const box = (min: number[], max: number[]) => ({ min, max });
  it("draws pieces that sit in a line out along it, in their order", () => {
    const boxes = [box([-1, -5, -1], [1, 5, 1]), box([-0.5, -6, -0.5], [0.5, -2, 0.5]), box([-0.5, 4, -0.5], [0.5, 7, 0.5])];
    const off = S.takeApart(boxes);
    for (const [x, , z] of off) expect([x, z]).toEqual([0, 0]);
    const spans = boxes.map((b, i) => [b.min[1] + off[i][1], b.max[1] + off[i][1]]);
    expect(spans[1][1]).toBeLessThan(spans[0][0]);
    expect(spans[0][1]).toBeLessThan(spans[2][0]);
  });
  it("moves others from the middle until none covers another", () => {
    const boxes = [box([-2, -2, -2], [2, 2, 2]), box([-1, -1, 1], [1, 1, 3]), box([1, 0, 0], [3, 2, 1]), box([-3, -1, 0], [-1, 0, 2])];
    const off = S.takeApart(boxes);
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      const clear = [0, 1, 2].some((a) => boxes[i].max[a] + off[i][a] <= boxes[j].min[a] + off[j][a] + 1e-6 || boxes[j].max[a] + off[j][a] <= boxes[i].min[a] + off[i][a] + 1e-6);
      expect(clear).toBe(true);
    }
  });
});

describe("the rest of its sums", () => {
  it("finds where a flow passes its places, in their order", () => {
    const line = Array.from({ length: 101 }, (_, i) => [i / 10, 0, 0]);
    expect(S.stopsOf(line, [[2, 1, 0], [5, 0, 0], [9.9, 0, 3]])).toEqual([0.2, 0.5, 0.99]);
  });
  it("knows a closed mesh, whose cut can be filled, from an open one", () => {
    const tetra = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
    expect(S.openShare(tetra, [0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2])).toBe(0);
    expect(S.openShare(tetra, [0, 2, 1, 0, 1, 3, 1, 2, 3])).toBeGreaterThan(0.3);
  });
  it("finds a part by a name written loosely", () => {
    const label = (n: string) => ({ left_ventricle: "Left ventricle", kammer: "Linke Herzkammer" })[n]!;
    expect(S.nameLike("Left Ventricle", ["left_ventricle", "kammer"], label)).toBe("left_ventricle");
    expect(S.nameLike("linke_herzkammer", ["left_ventricle", "kammer"], label)).toBe("kammer");
    expect(S.nameLike("liver", ["left_ventricle"], label)).toBeNull();
  });
  it("leaves out of a practice what the model hasn't got, and tells a try at the next one by its own number", () => {
    const there: Record<string, { name: string; path?: object }> = { iris: { name: "iris" }, light: { name: "light", path: {} }, lens: { name: "lens" } };
    const asked = S.practiceOf([{ part: "eyelash" }, { part: "iris" }, { part: "light" }, { part: "lens" }], (n) => there[n] ?? null);
    expect(asked.map((q) => [q.n, q.part.name])).toEqual([[2, "iris"], [4, "lens"]]);
    expect(S.practiceOf(undefined, () => null)).toEqual([]);
  });
});
