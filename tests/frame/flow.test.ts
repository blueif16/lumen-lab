// The layout of flow drawings, on thousands of random ones: whatever the model writes, text stays in its box, no arrow runs
// through a box or a label, and no two things share a place.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

interface Size { w: number; h: number }
interface Rect extends Size { x: number; y: number }
interface Drawing {
  boxes: (Size & { group: number | null })[];
  groups: { title: Size }[];
  links: { from: number; to: number; label: Size | null }[];
  across: boolean;
  fold?: boolean;
}
interface Arrow { points: [number, number][]; label: Rect | null; both: boolean }
interface Placed extends Size { boxes: Rect[]; frames: ((Rect & { title: Rect }) | null)[]; arrows: (Arrow | null)[]; turns: number; tight: boolean }

const scope = vm.createContext({});
vm.runInContext(readFileSync(new URL("../../public/slide-frame/flow.js", import.meta.url), "utf8"), scope);
const { arrange } = (scope as unknown as { slideFlow: { arrange: (d: Drawing) => Placed | null } }).slideFlow;

const hits = (a: Rect, b: Rect, air = -0.5) => a.x < b.x + b.w + air && b.x < a.x + a.w + air && a.y < b.y + b.h + air && b.y < a.y + a.h + air;
const inside = (a: Rect, b: Rect) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5;
const runs = (a: Arrow) => a.points.slice(1).map((p, i) => ({ x: Math.min(p[0], a.points[i][0]), y: Math.min(p[1], a.points[i][1]), w: Math.abs(p[0] - a.points[i][0]), h: Math.abs(p[1] - a.points[i][1]) }));

/** Everything that is wrong with a placed drawing, in words. */
function faults(d: Drawing, p: Placed): string[] {
  const out: string[] = [];
  const whole = { x: 0, y: 0, w: p.w, h: p.h };
  const labels = p.arrows.map((a) => a?.label ?? null);
  const owner = (i: number) => (i >= d.boxes.length ? null : d.boxes[i].group);
  const titles = p.frames.map((f) => f?.title ?? null);
  p.boxes.forEach((b, i) => {
    if (b.w < d.boxes[i].w - 0.5 || b.h < d.boxes[i].h - 0.5) out.push(`box ${i} is smaller than its text`);
    if (!inside(b, whole)) out.push(`box ${i} is outside`);
    p.boxes.forEach((o, j) => { if (j > i && hits(b, o)) out.push(`boxes ${i} and ${j}`); });
    p.frames.forEach((f, g) => { if (f && (d.boxes[i].group === g ? !inside(b, f) : hits(b, f))) out.push(`box ${i} and frame ${g}`); });
    titles.forEach((t, g) => { if (t && hits(b, t)) out.push(`box ${i} on the name of frame ${g}`); });
  });
  labels.forEach((l, i) => {
    if (!l) return;
    if (!inside(l, whole)) out.push(`label ${i} is outside`);
    p.boxes.forEach((b, j) => { if (hits(l, b)) out.push(`label ${i} on box ${j}`); });
    labels.forEach((o, j) => { if (o && j > i && hits(l, o)) out.push(`labels ${i} and ${j}`); });
    titles.forEach((t, g) => { if (t && hits(l, t)) out.push(`label ${i} on the name of frame ${g}`); });
    p.frames.forEach((f, g) => { if (f && hits(l, f) && !inside(l, f)) out.push(`label ${i} on the edge of frame ${g}`); });
  });
  p.arrows.forEach((a, i) => {
    if (!a) return;
    const { from, to } = d.links[i];
    for (const r of runs(a)) {
      if (r.w > 0.5 && r.h > 0.5) out.push(`arrow ${i} is slanted`);
      if (!inside(r, whole)) out.push(`arrow ${i} is outside`);
      p.boxes.forEach((b, j) => { if (hits(r, b)) out.push(`arrow ${i} through box ${j}`); });
      labels.forEach((l, j) => { if (l && hits(r, l)) out.push(`arrow ${i} through label ${j}`); });
      titles.forEach((t, g) => { if (t && hits(r, t)) out.push(`arrow ${i} through the name of frame ${g}`); });
      p.frames.forEach((f, g) => { if (f && ![from, to].some((e) => owner(e) === g || e === d.boxes.length + g) && hits(r, f)) out.push(`arrow ${i} through frame ${g}`); });
    }
    const touches = (pt: [number, number], e: number) => {
      const own = e >= d.boxes.length ? p.frames[e - d.boxes.length]! : p.boxes[e];
      const on = (r: Rect) => pt[0] >= r.x - 1 && pt[0] <= r.x + r.w + 1 && pt[1] >= r.y - 1 && pt[1] <= r.y + r.h + 1 && !(pt[0] > r.x + 1 && pt[0] < r.x + r.w - 1 && pt[1] > r.y + 1 && pt[1] < r.y + r.h - 1);
      const g = owner(e);
      return on(own) || (g !== null && on(p.frames[g]!)); // the frame around a box that can't be reached
    };
    if (!touches(a.points[0], from)) out.push(`arrow ${i} doesn't start at box ${from}`);
    if (!touches(a.points.at(-1)!, to)) out.push(`arrow ${i} doesn't end at box ${to}`);
  });
  return out;
}

/** Arrows that lie on each other although they have neither end in common: a reader would join up the wrong boxes. */
function confusing(d: Drawing, p: Placed): number {
  let n = 0;
  p.arrows.forEach((a, i) => p.arrows.forEach((b, j) => {
    if (!a || !b || j <= i) return;
    const [x, y] = [d.links[i], d.links[j]];
    const cell = (e: number) => (e < d.boxes.length && d.boxes[e].group !== null ? `g${d.boxes[e].group}` : e >= d.boxes.length ? `g${e - d.boxes.length}` : `${e}`);
    if ([x.from, x.to].map(cell).some((e) => [y.from, y.to].map(cell).includes(e))) return;
    if (runs(a).some((r) => runs(b).some((q) => (r.h < 0.5 && q.h < 0.5 && Math.abs(r.y - q.y) < 4 && Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x) > 4) || (r.w < 0.5 && q.w < 0.5 && Math.abs(r.x - q.x) < 4 && Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y) > 4)))) n++;
  }));
  return n;
}

function random(seed: number) {
  let s = seed * 2654435761 % 4294967296;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}
function drawing(seed: number, { grouped, wild }: { grouped: boolean; wild: boolean }): Drawing {
  const r = random(seed + 1);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const n = int(2, 8);
  const boxes = Array.from({ length: n }, () => ({ w: int(90, 320), h: int(60, 150), group: null as number | null }));
  const groups: Drawing["groups"] = [];
  if (grouped) {
    for (let at = int(0, 2); at < n - 1 && groups.length < 2; at += int(2, 4)) {
      const size = Math.min(int(1, 4), n - at);
      for (let k = at; k < at + size; k++) boxes[k].group = groups.length;
      groups.push({ title: { w: int(60, 260), h: 30 } });
      at += size;
    }
  }
  const label = () => (r() < 0.8 ? { w: int(40, 230), h: r() < 0.3 ? 56 : 28 } : null);
  const links: Drawing["links"] = [];
  for (let i = 1; i < n; i++) if (r() < 0.95) links.push({ from: wild ? int(0, n - 1) : Math.max(0, i - int(1, 2)), to: i, label: label() });
  for (let k = int(0, wild ? 6 : 2); k > 0; k--) links.push({ from: int(0, n - 1), to: int(0, n - 1 + (wild ? groups.length : 0)), label: label() });
  return { boxes, groups, links, across: r() < 0.5 };
}

describe("placing a flow drawing", () => {
  it.each([["plain", false, false, 4000], ["with frames", true, false, 4000], ["arrows everywhere", false, true, 3000], ["arrows and frames everywhere", true, true, 3000]] as const)(
    "never puts two things in one place: %s", (_, grouped, wild, count) => {
      const wrong: string[] = [];
      let unclear = 0, folds = 0;
      for (let seed = 0; seed < count; seed++) {
        const d = drawing(seed, { grouped, wild });
        for (const fold of [false, true]) {
          const p = arrange({ ...d, fold });
          if (!p && fold) continue; // not a chain that can be folded
          if (fold) folds++;
          wrong.push(...(p ? faults(d, p) : ["nothing placed"]).map((f) => `#${seed}${fold ? " folded" : ""}: ${f}`));
          if (p?.tight) wrong.push(`#${seed}: no room for an arrow`);
          if (p && confusing(d, p)) unclear++;
        }
      }
      expect(wrong).toEqual([]);
      expect(folds).toBeGreaterThan(0);
      expect(unclear / count).toBeLessThan(0.002);
    });
});
