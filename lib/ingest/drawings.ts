// What a PDF page draws with lines and shapes. Three things matter to whoever reads its text:
//   drawings  charts, sketches, and formulas a browser printed as shapes. They aren't text and they aren't pictures, so
//             without this nobody would know that something is missing there. A drawing is shapes that lie together and have
//             a curve or a slanted line among them.
//   grids     the borders of a table: straight lines alone, that make at least two columns and two rows. They say which
//             cell a word is in where its position alone doesn't, as when the cells of a row are centred.
//   bars      short level lines: with something above and something below, that is a fraction.
//   roots     what lies under the bar of a root sign that is drawn with lines, or as one shape: KaTeX has a root whose bar goes
//             on far beyond the page, and cuts it off where the root ends.

export interface Box { x: number; y: number; end: number; top: number }
/** What stands under a root, and where its sign begins. */
export interface Root extends Box { from: number }

interface Operators { fnArray: number[]; argsArray: unknown[] }
export type Matrix = [number, number, number, number, number, number];
type Ops = Record<"save" | "restore" | "transform" | "paintFormXObjectBegin" | "paintFormXObjectEnd" | "constructPath" | "endPath" | "clip" | "eoClip" | "paintSolidColorImageMask", number>;

export const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

export function boxOf(m: Matrix, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>): Box {
  const xs = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[0] * x + m[2] * y + m[4]));
  const ys = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[1] * x + m[3] * y + m[5]));
  return { x: Math.min(...xs), y: Math.min(...ys), end: Math.max(...xs), top: Math.max(...ys) };
}

/** PDF.js keeps a path as numbers: 0 x y (move), 1 x y (line), 2 with six (curve), 3 with four (curve), 4 (close). */
function isShaped(path: ArrayLike<number>): boolean {
  let x = 0, y = 0;
  for (let i = 0; i < path.length;) {
    const op = path[i];
    if (op === 2 || op === 3) return true;
    if (op === 4) { i++; continue; }
    if (op !== 0 && op !== 1) return false;
    const [nx, ny] = [path[i + 1], path[i + 2]];
    if (op === 1 && Math.abs(nx - x) > 1e-3 * (Math.abs(nx) + 1) && Math.abs(ny - y) > 1e-3 * (Math.abs(ny) + 1)) return true;
    [x, y] = [nx, ny];
    i += 3;
  }
  return false;
}

const common = (a: Box, b: Box): Box => ({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), end: Math.min(a.end, b.end), top: Math.min(a.top, b.top) });

/** What lies under a root drawn as one shape: everything of it that goes on beyond `cut` runs along its top. null for any other shape, such as a long arrow. */
function rootOf(path: ArrayLike<number>, m: Matrix, whole: Box, cut: Box): Root | null {
  const high = whole.top - whole.y;
  if (whole.end < cut.end + 1_000 || high < 8) return null;
  const at: { x: number; y: number }[] = [];
  for (let i = 0; i < path.length;) {
    const n = path[i] === 4 ? 0 : path[i] === 2 ? 6 : path[i] === 3 ? 4 : 2;
    if (n) { const p = boxOf(m, [path[i + n - 1], path[i + n], path[i + n - 1], path[i + n]]); at.push({ x: p.x, y: p.y }); }
    i += n + 1;
  }
  const top = at.filter((p) => p.y > whole.top - 0.15 * high);
  return top.length && at.every((p) => p.x < cut.end || top.includes(p)) ? { ...common(whole, cut), y: Math.max(whole.y, cut.y) - 2, x: Math.min(...top.map((p) => p.x)), from: whole.x } : null;
}

/** How close two shapes lie to belong to one drawing, in points. */
const NEAR = 7;
/** Smaller than this is a bullet, an arrow tip or a logo's corner. */
const SMALLEST = { width: 24, height: 10 };
const MOST_SHAPES = 6_000;

/** The lines between a table's columns, from left to right, and between its rows, from the top down. */
export interface Grid { xs: number[]; ys: number[] }

type Shape = Box & { shaped: boolean };

/** Shapes that touch, each group as the shapes in it. */
function groups(shapes: Shape[], near: number): (Box & { of: Shape[] })[] {
  const out: (Box & { of: Shape[] })[] = [];
  const touches = (a: Box, b: Box) => a.x <= b.end + near && b.x <= a.end + near && a.y <= b.top + near && b.y <= a.top + near;
  for (const s of shapes) {
    let mine: Box & { of: Shape[] } = { x: s.x, y: s.y, end: s.end, top: s.top, of: [s] };
    for (let k = 0; k < out.length;) {
      if (!touches(mine, out[k])) { k++; continue; }
      const o = out.splice(k, 1)[0];
      mine = { x: Math.min(mine.x, o.x), y: Math.min(mine.y, o.y), end: Math.max(mine.end, o.end), top: Math.max(mine.top, o.top), of: o.of.concat(mine.of) };
      k = 0;
    }
    out.push(mine);
  }
  return out;
}

/** Places where straight edges add up to a good part of the table's side: [position, length of the edge there][] → positions. */
function rules(edges: [number, number][], side: number): number[] {
  const at: { sum: number; n: number; length: number }[] = [];
  for (const [v, length] of edges.sort((a, b) => a[0] - b[0])) {
    const last = at.at(-1);
    if (last && v - last.sum / last.n < 3) { last.sum += v; last.n++; last.length += length; }
    else at.push({ sum: v, n: 1, length });
  }
  return at.filter((a) => a.length >= 0.4 * side).map((a) => a.sum / a.n);
}

function gridOf(g: Box & { of: Shape[] }): Grid | null {
  const [w, h] = [g.end - g.x, g.top - g.y];
  if (w < 60 || h < 20 || g.of.length < 4) return null;
  const upright: [number, number][] = [], level: [number, number][] = [];
  for (const s of g.of) {
    if (s.top - s.y > 3) { upright.push([s.x, s.top - s.y]); if (s.end - s.x > 3) upright.push([s.end, s.top - s.y]); }
    if (s.end - s.x > 3) { level.push([s.y, s.end - s.x]); if (s.top - s.y > 3) level.push([s.top, s.end - s.x]); }
  }
  const [xs, ys] = [rules(upright, h), rules(level, w).reverse()];
  return xs.length >= 3 && ys.length >= 3 ? { xs, ys } : null;
}

/** The drawings and the tables' borders on a page, in PDF units from its bottom left. `from`: how the page is turned (./upright.ts). */
export function shapesOf(list: Operators, ops: Ops, page: { width: number; height: number }, from: Matrix = [1, 0, 0, 1, 0, 0]): { drawings: Box[]; grids: Grid[]; bars: Box[]; roots: Root[] } {
  let now = from;
  /** Outside of this nothing is seen. */
  let cut: Box = { x: 0, y: 0, end: page.width, top: page.height };
  const kept: { now: Matrix; cut: Box }[] = [];
  const shapes: Shape[] = [];
  const whole: Root[] = [];
  const add = (drawn: Box, shaped: boolean) => {
    const box = common(drawn, cut);
    // A background, and what isn't seen.
    if ((box.end - box.x) * (box.top - box.y) > 0.6 * page.width * page.height || box.end < box.x || box.top < box.y) return;
    shapes.push({ ...box, shaped });
  };
  for (let i = 0; i < list.fnArray.length && shapes.length < MOST_SHAPES; i++) {
    const f = list.fnArray[i];
    const args = list.argsArray[i] as unknown[];
    if (f === ops.save) kept.push({ now, cut });
    else if (f === ops.restore || f === ops.paintFormXObjectEnd) ({ now, cut } = kept.pop() ?? { now, cut });
    else if (f === ops.transform) now = times(now, args as unknown as Matrix);
    else if (f === ops.paintFormXObjectBegin) { kept.push({ now, cut }); if (args?.[0]) now = times(now, args[0] as Matrix); }
    else if (f === ops.constructPath && args[2]) {
      const box = boxOf(now, args[2] as Float32Array);
      if (args[0] === ops.endPath) { if ([ops.clip, ops.eoClip].includes(list.fnArray[i - 1])) cut = common(cut, box); continue; }
      const path = (args[1] as ArrayLike<number>[])[0] ?? [];
      const shaped = isShaped(path);
      const root = shaped && rootOf(path, now, box, cut);
      if (root) whole.push(root);
      else add(box, shaped);
    }
    // One dot of colour, stretched: many papers written in TeX have the bars of their fractions and roots as that.
    else if (f === ops.paintSolidColorImageMask) add(boxOf(now, [0, 0, 1, 1]), false);
  }
  const bars = shapes.filter((s) => !s.shaped && s.top - s.y <= 1.5 && s.end - s.x >= 2 && s.end - s.x <= 300);
  return {
    drawings: groups(shapes, NEAR).filter((d) => d.of.some((s) => s.shaped) && d.end - d.x >= SMALLEST.width && d.top - d.y >= SMALLEST.height)
      .map(({ x, y, end, top }) => ({ x, y, end, top })).sort((a, b) => b.top - a.top),
    grids: groups(shapes.filter((s) => !s.shaped), 1.5).map(gridOf).filter((g) => g !== null),
    bars,
    // The last stroke of a root sign goes up to where its bar begins.
    roots: whole.concat(bars.flatMap((b) => {
      const stroke = shapes.find((s) => s.shaped && s.end - s.x < 14 && s.top - s.y >= 5 && Math.abs(s.end - b.x) < 1 && Math.abs(s.top - b.y) < 1.5);
      return stroke ? [{ x: b.x, end: b.end, y: stroke.y - 2, top: b.y, from: stroke.x }] : [];
    })),
  };
}
