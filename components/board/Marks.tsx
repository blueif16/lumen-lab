"use client";
// The marks on a thing (docs/design/board.md, "Drawing by hand"): his underline, ring, line through and highlight, on the whole
// of it, on some words or on one term of a formula, and the lines of the student's pen. They are measured from what is on the
// page, so they stay on their words when the text wraps anew. Arrows go from thing to thing: Arrows.tsx.
import { useLayoutEffect, useState, type RefObject } from "react";
import { along, byHand, layoutSketch, lengthOf, pathOf, type Box, type Pt } from "@/lib/board/sketch";
import type { AnyThing, ThingMark } from "@/lib/board/types";
import { around, inkOf, movedWith, termIn, wordsIn } from "./measure";

type His = Extract<ThingMark, { by: "him" }>;
export const markKey = (m: ThingMark) => (m.by === "him" ? `${m.how} ${m.part ?? ""} ${m.words ?? ""} ${m.to ?? ""}` : m.id);
/** The words marked, by the index of their mark, as Written wants them. */
export const termsOf = (item: AnyThing): (string | null)[] => (item.marks ?? []).map((m) => (m.by === "him" ? m.words : null));

/** What a mark is on, in the pixels of the thing's content, one box a line. */
export function markedBoxes(item: AnyThing, content: HTMLElement, { part, words }: { part: string | null; words: string | null }, index: number): Box[] {
  if (item.type === "sketch") {
    const at = part ? strokeBox(item, content, part) : around(strokesOf(item, content));
    return at ? [at] : [];
  }
  if (item.type === "widget") return [{ x: 6, y: 6, w: content.offsetWidth - 12, h: content.offsetHeight - 12 }];
  if (words) return item.kind === "formula" ? termIn(content, index) : wordsIn(content, words);
  return inkOf(content);
}
const strokesOf = (item: Extract<AnyThing, { type: "sketch" }>, content: HTMLElement) =>
  layoutSketch(item).lines.filter((l) => l.kind !== "pen").flatMap((l) => strokeBox(item, content, l.id) ?? []);

/** Where a stroke of a sketch is, its label with it when the label is all there is. */
export function strokeBox(item: Extract<AnyThing, { type: "sketch" }>, content: HTMLElement, id: string): Box | null {
  const layout = layoutSketch(item), line = layout.lines.find((l) => l.id === id), sheet = content.querySelector<HTMLElement>(".bd-draw-sheet");
  if (!line || !sheet) return null;
  const k = sheet.offsetWidth / layout.fit;
  // A curve or a set of axes is what its line is; anything small is meant with its label.
  const b = line.labels.reduce((a, l) => (line.box.w * line.box.h < 9000 && line.kind !== "axes" ? around([a, l.box])! : a), line.box);
  return { x: sheet.offsetLeft + (b.x - layout.box.x) * k, y: sheet.offsetTop + (b.y - layout.box.y) * k, w: b.w * k, h: b.h * k };
}

/** A place to start or end at, and the way out from there. */
export type Side = [Pt, Pt];
/** Where an arrow can meet a line of a sketch: on either side of it, at places along it. The box round a slanted line is mostly
 *  empty, or full of other strokes, so its sides say little about where the line is. Null for anything that isn't a line. */
export function sidesAlong(item: Extract<AnyThing, { type: "sketch" }>, content: HTMLElement, id: string): Side[] | null {
  const layout = layoutSketch(item), line = layout.lines.find((l) => l.id === id), sheet = content.querySelector<HTMLElement>(".bd-draw-sheet");
  if (!line || !sheet || !["line", "arrow", "curve"].includes(line.kind)) return null;
  const run = [...line.runs].sort((a, b) => lengthOf(b) - lengthOf(a))[0], k = sheet.offsetWidth / layout.fit;
  if (!run) return null;
  return [0.5, 0.25, 0.75].flatMap((t): Side[] => {
    const { at: [x, y], dir: [dx, dy] } = along(run, t), at: Pt = [sheet.offsetLeft + (x - layout.box.x) * k, sheet.offsetTop + (y - layout.box.y) * k];
    return [[at, [dy, -dx]], [at, [-dy, dx]]];
  });
}

/** Where the words of a sketch are, and the stroke they belong to. */
export function labelBoxes(item: Extract<AnyThing, { type: "sketch" }>, content: HTMLElement): { stroke: string; text: string; box: Box }[] {
  const layout = layoutSketch(item), sheet = content.querySelector<HTMLElement>(".bd-draw-sheet");
  if (!sheet) return [];
  const k = sheet.offsetWidth / layout.fit;
  return layout.lines.flatMap((l) => l.labels.map(({ text, box: b }) => ({ stroke: l.id, text, box: { x: sheet.offsetLeft + (b.x - layout.box.x) * k, y: sheet.offsetTop + (b.y - layout.box.y) * k, w: b.w * k, h: b.h * k } })));
}

/** The lines of a sketch as points, about one every 12 pixels, but for the stroke named. */
export function pointsOf(item: Extract<AnyThing, { type: "sketch" }>, content: HTMLElement, except: string | null): Pt[] {
  const layout = layoutSketch(item), sheet = content.querySelector<HTMLElement>(".bd-draw-sheet");
  if (!sheet) return [];
  const k = sheet.offsetWidth / layout.fit;
  return layout.lines.filter((l) => l.id !== except && l.kind !== "hatch").flatMap((l) => l.runs.flatMap((run) => {
    const n = Math.max(1, Math.round(lengthOf(run) / 12));
    return Array.from({ length: n + 1 }, (_, i) => along(run, i / n).at);
  })).map(([x, y]) => [sheet.offsetLeft + (x - layout.box.x) * k, sheet.offsetTop + (y - layout.box.y) * k]);
}

/** How far outside its words a ring runs: a long one is flat and stays close to them, a round one needs more room at its corners. */
const roomRound = (b: Box) => ({ x: Math.min(12, 6 + b.h * 0.06), y: Math.min(12, 5 + b.h * 0.08) });
/** A box with the ring that is round it, if there is one: an arrow starts and ends at the ring, not inside it. */
export function withRing(b: Box, item: AnyThing, m: { part: string | null; words: string | null }): Box {
  if (!item.marks?.some((x) => x.by === "him" && x.how === "ring" && x.part === m.part && x.words === m.words)) return b;
  const { x, y } = roomRound(b);
  return { x: b.x - x, y: b.y - y, w: b.w + 2 * x, h: b.h + 2 * y };
}

/** A loop round a box, as a hand draws it: it ends a little past where it began. Long words get a flat one. */
function loop(b: Box): Pt[] {
  const { x: px, y: py } = roomRound(b), w = b.w / 2 + px, h = b.h / 2 + py, cx = b.x + b.w / 2, cy = b.y + b.h / 2, n = 2 + Math.min(3, Math.max(0, w / h - 1.4) * 1.6);
  return Array.from({ length: 74 }, (_, i) => {
    const a = -2.3 + (i / 70) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), k = 1 + 0.02 * (i / 70 - 0.5);
    return [cx + Math.sign(c) * Math.abs(c) ** (2 / n) * w * k, cy + Math.sign(s) * Math.abs(s) ** (2 / n) * h * k] as Pt;
  });
}

/** The lines of a mark on these boxes, and how thick its pen is. */
function linesFor(how: His["how"], boxes: Box[], seed: string, maths: boolean): { d: string; width: number }[] {
  if (!boxes.length) return [];
  // Below the tails of the letters: a formula's box ends right at them, a line of text's a little further down.
  const low = maths ? 5 : 0;
  switch (how) {
    case "ring": return [{ d: pathOf(byHand(loop(around(boxes)!), seed)), width: 3.4 }];
    case "underline": return boxes.map((b, i) => ({ d: pathOf(byHand([[b.x - 2, b.y + b.h + low + 1], [b.x + b.w + 3, b.y + b.h + low]], `${seed}${i}`)), width: 3.4 }));
    case "strike": return boxes.map((b, i) => ({ d: pathOf(byHand([[b.x - 5, b.y + b.h * 0.6], [b.x + b.w + 5, b.y + b.h * 0.48]], `${seed}${i}`)), width: 3.4 }));
    case "highlight": return boxes.map((b) => ({ d: pathOf([[b.x - 1, b.y + b.h / 2 + 0.01], [b.x + b.w + 1, b.y + b.h / 2]]), width: Math.min(b.h * 0.92, 260) }));
    case "arrow": return [];
  }
}

interface Props {
  item: AnyThing;
  content: RefObject<HTMLElement | null>;
  /** The seconds he takes to put up what came last. Left out: marks are there at once. */
  pace?: number;
}

export function Marks({ item, content, pace }: Props) {
  const marks = item.marks ?? [];
  const [drawn, setDrawn] = useState<{ sig: string; lines: Record<string, { d: string; width: number }[]> }>({ sig: "", lines: {} });

  // Measured after every change, and again whenever the words are laid out anew: another width, another size, a font that came.
  useLayoutEffect(() => {
    const el = content.current;
    if (!el || !marks.length) return;
    const measure = () => {
      const lines = Object.fromEntries(marks.flatMap((m, i) => (m.by === "student" ? [[m.id, [{ d: pathOf(movedWith(m.path as Pt[], m.on, item, el)), width: 4 }]]]
        : m.how !== "arrow" ? [[markKey(m), linesFor(m.how, markedBoxes(item, el, m, i), markKey(m), item.type === "write" && item.kind === "formula")]] : [])));
      const sig = JSON.stringify(lines);
      setDrawn((was) => (was.sig === sig ? was : { sig, lines }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the marks are the item's
  }, [item, content]);

  if (!marks.length) return null;
  return (
    <svg className="bd-marks" aria-hidden>
      {marks.map((m) => {
        if (m.by === "student") {
          const d = drawn.lines[m.id]?.[0]?.d ?? "";
          return (
            <g key={m.id} data-stroke={m.id} data-color="you">
              <path className="bd-edge" d={d} /><path className="bd-line" d={d} strokeWidth={4} /><path className="bd-hit" d={d} data-ink={m.id} />
            </g>
          );
        }
        const lines = drawn.lines[markKey(m)] ?? [];
        return (
          <g key={markKey(m)} data-mark={m.how} data-color={m.color ?? "him"} data-new={pace === undefined || pace === 0 ? undefined : ""}
            style={{ ["--n" as string]: lines.length, ["--t" as string]: `${pace || 0.45}s` }}>
            {lines.map((l, i) => <path key={i} d={l.d} strokeWidth={l.width} pathLength={1} style={{ ["--i" as string]: i }} />)}
          </g>
        );
      })}
    </svg>
  );
}
