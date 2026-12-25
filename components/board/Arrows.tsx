"use client";
// His arrows from one thing on the board to another ({"type":"mark","how":"arrow"}): over everything, on the same sheet. They
// are measured from what the page shows, and go along while a thing glides, is dragged or grows.
import { useEffect, useRef } from "react";
import { byHand, lengthOf, pathOf, splitPart, type Box, type Pt } from "@/lib/board/sketch";
import type { BoardThing, ThingMark } from "@/lib/board/types";
import { labelBoxes, markedBoxes, markKey, pointsOf, sidesAlong, withRing, type Side } from "./Marks";
import { around, inkOf } from "./measure";

type Arrow = Extract<ThingMark, { by: "him" }>;
/** Everything on the board glides for less than this. */
const GLIDE_MS = 700;

/** What an arrow goes from or to: something with a box, or the places where it can meet a line, and the box of the line's name. */
export type End = Box | { sides: Side[]; name: Box | null };
const sidesOf = (b: End, by: number): Side[] => ("sides" in b ? [
  ...b.sides.map(([[x, y], out]): Side => [[x + out[0] * by, y + out[1] * by], out]),
  ...(b.name ? sidesOf(b.name, by) : []),
] : [
  [[b.x + b.w / 2, b.y - by], [0, -1]], [[b.x + b.w / 2, b.y + b.h + by], [0, 1]], [[b.x - by, b.y + b.h / 2], [-1, 0]], [[b.x + b.w + by, b.y + b.h / 2], [1, 0]],
  // Long things, such as a line of text, also a little in from their ends.
  ...(b.w > 200 ? [b.x + b.w * 0.2, b.x + b.w * 0.8].flatMap((x): Side[] => [[[x, b.y - by], [0, -1]], [[x, b.y + b.h + by], [0, 1]]]) : []),
]);

/** A curve through four points, at 33 places along it. */
const CURVE = Array.from({ length: 33 }, (_, i) => { const t = i / 32, u = 1 - t; return [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; });
/** Crossing a whole tangle of lines is no worse than crossing this many of their points. */
const MOST_ACROSS = 12;

/**
 * From one thing to another, bent a little as a hand draws it, and its head. Of the ways there, the one that stays on the sheet and crosses the
 * fewest words (`words`) is taken, then the fewest lines of drawings (`lines`, as points), and of those the shortest and straightest.
 */
export function arrowBetween(a: End, b: End, words: readonly Box[], lines: readonly Pt[], seed: string): Pt[][] {
  // This runs on every frame while things glide, so a way that can't win any more isn't looked at.
  const found: { way: Pt[]; cost: number }[] = [], near = words.map((w) => [w.x - 9, w.x + w.w + 9, w.y - 2, w.y + w.h + 2]);
  let enough = Infinity;
  for (const [s, out] of sidesOf(a, 6)) for (const [e, into] of sidesOf(b, 9)) {
    const l = Math.hypot(e[0] - s[0], e[1] - s[1]), d: Pt = [(e[0] - s[0]) / (l || 1), (e[1] - s[1]) / (l || 1)];
    if (l < 14) continue;
    // Leaving through its own thing, or coming in from behind.
    const away = Math.max(0, 0.15 - (d[0] * out[0] + d[1] * out[1])) + Math.max(0, 0.15 + d[0] * into[0] + d[1] * into[1]);
    // Nearly straight, at a slant to the sides, or in an arc that leaves and arrives square to them, over what stands beside.
    const reach = Math.min(110, l * 0.35);
    const ways: { by: Pt[]; more: number }[] = [
      ...[0.08, -0.08, 0.24, -0.24, 0.42, -0.42].map((bend) => {
        // A third of the way in from each end, pulled to one side.
        const at = (t: number): Pt => [s[0] + (e[0] - s[0]) * t + d[1] * l * bend * (2 / 3), s[1] + (e[1] - s[1]) * t - d[0] * l * bend * (2 / 3)];
        return { by: [s, at(1 / 3), at(2 / 3), e], more: away * 900 + Math.abs(bend) * 260 };
      }),
      { by: [s, [s[0] + out[0] * reach, s[1] + out[1] * reach], [e[0] + into[0] * reach, e[1] + into[1] * reach], e], more: 70 },
    ];
    for (const { by, more } of ways) {
      if (l + more > enough) continue;
      const way = CURVE.map((k): Pt => [k[0] * by[0][0] + k[1] * by[1][0] + k[2] * by[2][0] + k[3] * by[3][0], k[0] * by[0][1] + k[1] * by[1][1] + k[2] * by[2][1] + k[3] * by[3][1]]);
      let over = 0;
      for (const [x, y] of way) {
        if (y < -24 || x < -44) over++;
        for (const w of near) if (x > w[0] && x < w[1] && y > w[2] && y < w[3]) over++;
      }
      const cost = over * 90 + lengthOf(way) + more;
      found.push({ way, cost });
      enough = Math.min(enough, cost + MOST_ACROSS * 26);
    }
  }
  // The lines it would cross are looked at last, for as few ways as it takes.
  let best: { way: Pt[]; cost: number } | null = null;
  for (const { way, cost } of found.sort((p, q) => p.cost - q.cost)) {
    if (best && cost >= best.cost) break;
    const across = lines.filter(([x, y]) => way.some(([p, q]) => Math.abs(p - x) < 14 && Math.abs(q - y) < 14 && Math.hypot(p - x, q - y) < 14)).length, all = cost + Math.min(MOST_ACROSS, across) * 26;
    if (!best || all < best.cost) best = { way, cost: all };
  }
  if (!best) return [];
  const { way } = best, e = way[32], back: Pt = [way[27][0] - e[0], way[27][1] - e[1]], bl = Math.hypot(...back) || 1, size = Math.min(17, bl * 2.4);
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
    const place = (t: BoardThing, part: string | null, words: string | null, index: number): End | null => {
      const el = elements(t.id);
      if (!el || "measuring" in el.box.dataset) return null;
      const at = around(markedBoxes(t.item, el.content, { part, words }, index));
      if (!at) return null;
      const inner = withRing(at, t.item, { part, words });
      const o = origin.getBoundingClientRect(), r = el.content.getBoundingClientRect(), k = o.width / origin.offsetWidth;
      const dx = (r.left - o.left) / k, dy = (r.top - o.top) / k, on = (b: Box): Box => ({ ...b, x: b.x + dx, y: b.y + dy });
      // A ring round it is what the arrow meets, line or not.
      const sides = t.item.type === "sketch" && part && inner === at ? sidesAlong(t.item, el.content, part) : null;
      if (!sides || t.item.type !== "sketch") return on(inner);
      const name = labelBoxes(t.item, el.content).find((l) => l.stroke === part)?.box;
      return { sides: sides.map(([[x, y], out]): Side => [[x + dx, y + dy], out]), name: name ? on(name) : null };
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
