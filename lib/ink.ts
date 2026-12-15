// Pen strokes: the same line on the student's screen and in the picture the models get.
import { CANVAS, MAX_STROKES, type BBox, type Selection, type Stroke } from "./types";

const px = (n: number, size: number) => Math.round(n * size * 10) / 10;

/** A smooth line through the points, in canvas pixels, as the `d` of an SVG path. */
export function strokePath(stroke: Stroke): string {
  const p = stroke.map(([x, y]) => [px(x, CANVAS.width), px(y, CANVAS.height)]);
  if (p.length < 3) return `M${p[0]} L${p.at(-1)}`;
  const middle = (a: number[], b: number[]) => `${(a[0] + b[0]) / 2},${(a[1] + b[1]) / 2}`;
  return `M${p[0]} ${p.slice(1, -1).map((q, i) => `Q${q} ${middle(q, p[i + 2])}`).join(" ")} L${p.at(-1)}`;
}
export const inkPath = (strokes: Stroke[]) => strokes.map(strokePath).join(" ");

const MAX_POINTS = 400;
const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;

/** A pen reports far more points than its line needs. */
export function tidyStroke(points: Stroke): Stroke {
  let kept: Stroke = [];
  for (const [x, y] of points) {
    const last = kept.at(-1);
    if (!last || Math.hypot(x - last[0], (y - last[1]) * (CANVAS.height / CANVAS.width)) > 0.0015) kept.push([round(x), round(y)]);
  }
  while (kept.length > MAX_POINTS) kept = kept.filter((_, i) => i % 2 === 0 || i === kept.length - 1);
  return kept;
}

/** What was drawn, as the thing the student asks about. The box leaves room for the width of the pen, so a straight line has one too. */
export function drawingOf(strokes: Stroke[]): Selection {
  const xs = strokes.flat().map(([x]) => x);
  const ys = strokes.flat().map(([, y]) => y);
  const bbox: BBox = [round(Math.min(...xs) - 0.005), round(Math.min(...ys) - 0.009), round(Math.max(...xs) + 0.005), round(Math.max(...ys) + 0.009)];
  return { kind: "drawing", bbox, text: "", strokes: strokes.slice(0, MAX_STROKES) };
}
