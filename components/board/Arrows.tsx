"use client";
// His arrows from one thing on the board to another ({"type":"mark","how":"arrow"}): over everything, on the same sheet. They
// are measured from what the page shows, and go along while a thing glides, is dragged or grows.
import { useEffect, useRef } from "react";
import { byHand, pathOf, splitPart, type Box, type Pt } from "@/lib/board/sketch";
import type { BoardThing, ThingMark } from "@/lib/board/types";
import { labelBoxes, markedBoxes, markKey, pointsOf, withRing } from "./Marks";
import { around, inkOf } from "./measure";

type Arrow = Extract<ThingMark, { by: "him" }>;
/** Everything on the board glides for less than this. */
const GLIDE_MS = 700;

type Side = [Pt, Pt];
const sidesOf = (b: Box, by: number): Side[] => [
  [[b.x + b.w / 2, b.y - by], [0, -1]], [[b.x + b.w / 2, b.y + b.h + by], [0, 1]], [[b.x - by, b.y + b.h / 2], [-1, 0]], [[b.x + b.w + by, b.y + b.h / 2], [1, 0]],
  // Long things, such as a line of text, also a little in from their ends.
  ...(b.w > 200 ? [b.x + b.w * 0.2, b.x + b.w * 0.8].flatMap((x): Side[] => [[[x, b.y - by], [0, -1]], [[x, b.y + b.h + by], [0, 1]]]) : []),
];

/**
 * From one box to another, bent a little as a hand draws it, and its head. Of the ways there, the one that crosses the fewest
 * words (`words`) is taken, then the fewest lines of drawings (`lines`, as points), and of those the shortest and straightest.
 */
export function arrowBetween(a: Box, b: Box, words: readonly Box[], lines: readonly Pt[], seed: string): Pt[][] {
  let best: { way: Pt[]; cost: number } | null = null;
  for (const [s, out] of sidesOf(a, 6)) for (const [e, into] of sidesOf(b, 9)) {
    const l = Math.hypot(e[0] - s[0], e[1] - s[1]), d: Pt = [(e[0] - s[0]) / (l || 1), (e[1] - s[1]) / (l || 1)];
    if (l < 14) continue;
    // Leaving through its own thing, or coming in from behind.
    const away = Math.max(0, 0.15 - (d[0] * out[0] + d[1] * out[1])) + Math.max(0, 0.15 + d[0] * into[0] + d[1] * into[1]);
    for (const bend of [0.08, -0.08, 0.24, -0.24, 0.42, -0.42]) {
      const c: Pt = [(s[0] + e[0]) / 2 + d[1] * l * bend, (s[1] + e[1]) / 2 - d[0] * l * bend];
      const way = Array.from({ length: 25 }, (_, i): Pt => { const t = i / 24, u = 1 - t; return [u * u * s[0] + 2 * u * t * c[0] + t * t * e[0], u * u * s[1] + 2 * u * t * c[1] + t * t * e[1]]; });
      const over = words.reduce((n, w) => n + way.filter(([x, y]) => x > w.x - 9 && x < w.x + w.w + 9 && y > w.y - 2 && y < w.y + w.h + 2).length, 0);
      if (best && over * 120 + l > best.cost) continue;
      const across = lines.filter(([x, y]) => way.some(([p, q]) => Math.abs(p - x) < 14 && Math.abs(q - y) < 14 && Math.hypot(p - x, q - y) < 14)).length;
      const cost = over * 120 + Math.min(12, across) * 26 + l + away * 900 + Math.abs(bend) * 260;
      if (!best || cost < best.cost) best = { way, cost };
    }
  }
  if (!best) return [];
  const { way } = best, e = way[24], back: Pt = [way[20][0] - e[0], way[20][1] - e[1]], bl = Math.hypot(...back) || 1, size = Math.min(17, bl * 2.4);
  const barb = (r: number): Pt => [e[0] + ((back[0] * Math.cos(r) - back[1] * Math.sin(r)) / bl) * size, e[1] + ((back[0] * Math.sin(r) + back[1] * Math.cos(r)) / bl) * size];
  return [byHand(way, seed), [barb(0.48), e, barb(-0.48)]];
}

interface Props {
  things: readonly BoardThing[];
  /** A thing's box and what's in it. */
  elements: (id: string) => { box: HTMLElement; content: HTMLElement } | null;
  scale: number;
}

export function Arrows({ things, elements, scale }: Props) {
  const root = useRef<SVGSVGElement>(null);
  const arrows = things.flatMap((t) => (t.item.marks ?? []).flatMap((m, index) => (m.by === "him" && m.how === "arrow" && m.to ? [{ thing: t, mark: m as Arrow & { to: string }, index }] : [])));

  // After every change of the board, for as long as things glide.
  useEffect(() => {
    const svg = root.current;
    if (!svg || !arrows.length) return;
    const origin = svg.parentElement!;
    const place = (t: BoardThing, part: string | null, words: string | null, index: number): Box | null => {
      const el = elements(t.id);
      if (!el || "measuring" in el.box.dataset) return null;
      const at = around(markedBoxes(t.item, el.content, { part, words }, index));
      if (!at) return null;
      const inner = withRing(at, t.item, { part, words });
      const o = origin.getBoundingClientRect(), r = el.content.getBoundingClientRect(), k = o.width / origin.offsetWidth;
      return { ...inner, x: inner.x + (r.left - o.left) / k, y: inner.y + (r.top - o.top) / k };
    };
    /** Every word on the board: the lines of texts and formulas, the labels of drawings. */
    const wordsOn = (): Box[] => things.flatMap((t) => {
      const el = elements(t.id);
      if (!el || t.item.type === "widget" || "measuring" in el.box.dataset) return [];
      const o = origin.getBoundingClientRect(), r = el.content.getBoundingClientRect(), k = o.width / origin.offsetWidth;
      return (t.item.type === "sketch" ? labelBoxes(t.item, el.content).map((l) => l.box) : inkOf(el.content)).map((b) => ({ ...b, x: b.x + (r.left - o.left) / k, y: b.y + (r.top - o.top) / k }));
    });
    /** The lines of every drawing but the stroke the arrow goes to or comes from. */
    const linesOn = (from: string, to: string): Pt[] => things.flatMap((t) => {
      const el = elements(t.id);
      if (!el || t.item.type !== "sketch" || "measuring" in el.box.dataset) return [];
      const o = origin.getBoundingClientRect(), r = el.content.getBoundingClientRect(), k = o.width / origin.offsetWidth;
      const mine = [from, to].map(splitPart).find((x) => x.id === t.id);
      return mine && !mine.part ? [] : pointsOf(t.item, el.content, mine?.part ?? null).map(([x, y]): Pt => [x + (r.left - o.left) / k, y + (r.top - o.top) / k]);
    });
    const draw = () => {
      const words = wordsOn();
      for (const { thing, mark, index } of arrows) {
        const g = svg.querySelector<SVGGElement>(`g[data-arrow="${CSS.escape(`${thing.id} ${markKey(mark)}`)}"]`);
        if (!g) continue;
        const goes = splitPart(mark.to), target = things.find((t) => t.id === goes.id);
        const from = place(thing, mark.part, mark.words, index), to = target && place(target, goes.part, null, -1);
        const runs = from && to ? arrowBetween(from, to, words, linesOn(mark.part ? `${thing.id}.${mark.part}` : thing.id, mark.to), markKey(mark)) : [];
        g.toggleAttribute("data-off", !runs.length);
        [...g.children].forEach((path, i) => { const d = runs[i] ? pathOf(runs[i]) : ""; if (path.getAttribute("d") !== d) path.setAttribute("d", d); });
      }
    };
    const until = performance.now() + GLIDE_MS;
    let frame = 0;
    const tick = () => { draw(); frame = performance.now() < until ? requestAnimationFrame(tick) : 0; };
    tick();
    return () => cancelAnimationFrame(frame);
  });

  if (!arrows.length || !scale) return null;
  return (
    <svg ref={root} className="bd-marks bd-arrows" aria-hidden>
      {arrows.map(({ thing, mark }) => (
        <g key={`${thing.id} ${markKey(mark)}`} data-arrow={`${thing.id} ${markKey(mark)}`} data-color={mark.color ?? "him"} data-new={thing.pace ? "" : undefined}
          style={{ ["--n" as string]: 1.3, ["--t" as string]: `${Math.max(0.35, thing.pace || 0.45)}s` }}>
          <path pathLength={1} strokeWidth={3.4} style={{ ["--i" as string]: 0 }} /><path pathLength={1} strokeWidth={3.4} style={{ ["--i" as string]: 1 }} />
        </g>
      ))}
    </svg>
  );
}
