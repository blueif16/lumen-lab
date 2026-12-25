"use client";
// A sketch, drawn by hand (docs/design/board.md, "Drawing by hand"): lib/board/sketch.ts works out the lines and where the
// labels go; this draws them stroke by stroke, at the pace he is given, each line growing from where his pen starts. What was
// there already stays; only what is new, or drawn anew, is drawn. Everything is sized from the width it gets (the svg's
// viewBox, and cqw for the labels), so it grows and shrinks as a whole.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { along, drawnUpTo, labelShare, layoutSketch, pathOf, type SketchLabel, type SketchLine } from "@/lib/board/sketch";
import type { Sketch } from "@/lib/board/types";
import { RUSH_S } from "./writeIn";
import { Written } from "./Written";

interface Props {
  sketch: Sketch;
  /** The stroke he is talking about now. */
  part?: string | null;
  /** The stroke the student picked. */
  picked?: string | null;
  /** The seconds he takes to draw what is new. Left out: it's all there at once. 0: the student went ahead. */
  pace?: number;
  /** It has its place and can be seen, so he can start. */
  ready?: boolean;
  /** Where the tip of his pen is on the screen while he draws, and null when he stops. */
  onPen?: (at: { x: number; y: number } | null) => void;
}

/** How long a stroke that was rubbed out takes to go. */
const GONE_MS = 300;
/** An even hand that only starts and stops softly. */
const ease = (t: number) => t - Math.sin(2 * Math.PI * t) * 0.07;

/** What is still to be drawn, and how far he is with it. */
interface Pen { drawn: Map<string, number>; todo: string[]; at: number; rate: number; frame: number; last: number }

export const Drawing = memo(function Drawing({ sketch, part = null, picked = null, pace, ready = true, onPen }: Props) {
  const layout = useMemo(() => layoutSketch(sketch), [sketch]);
  const { box, fit, lines } = layout;
  // Which addition each stroke came with: one drawn anew has a new number, and one that only moved or changed its size hasn't.
  const came = useMemo(() => new Map(sketch.strokes.map((s) => [s.id, s.n ?? 0])), [sketch]);
  // What was rubbed out goes away where it was.
  const [before, setBefore] = useState(lines);
  const [gone, setGone] = useState<readonly SketchLine[]>([]);
  if (before !== lines) {
    setBefore(lines);
    const left = pace === undefined ? [] : before.filter((l) => !lines.some((x) => x.id === l.id));
    if (left.length) setGone(left);
  }
  useEffect(() => {
    if (!gone.length) return;
    const t = setTimeout(() => setGone([]), GONE_MS);
    return () => clearTimeout(t);
  }, [gone]);
  const root = useRef<HTMLDivElement>(null);
  const pen = useRef<Pen>({ drawn: new Map(), todo: [], at: 0, rate: 1, frame: 0, last: 0 });
  const live = useRef({ lines, came, box, fit, onPen });
  useLayoutEffect(() => { live.current = { lines, came, box, fit, onPen }; });

  // What is new since the last time waits, unseen, for its turn.
  useLayoutEffect(() => {
    const p = pen.current, el = root.current;
    if (!el) return;
    const by = new Map(lines.map((l) => [l.id, l]));
    for (const id of [...p.drawn.keys()]) if (!by.has(id)) p.drawn.delete(id);
    p.todo = p.todo.filter((id) => by.has(id));
    for (const l of lines) {
      if (p.todo.includes(l.id) || p.drawn.get(l.id) === came.get(l.id)) continue;
      if (pace === undefined || l.kind === "pen") p.drawn.set(l.id, came.get(l.id) ?? 0);
      else { p.todo.push(l.id); p.drawn.delete(l.id); }
    }
    // The page has just put every line there as a whole: those still to come go back to how far they are.
    p.todo.forEach((id, i) => { const l = by.get(id)!; if (i || !p.at) show(el, l, 0, 0); else progress(el, l, Math.min(1, p.at / l.seconds)); });
  }, [lines, came, pace]);

  // He draws: one stroke after another, its words last.
  useEffect(() => {
    const p = pen.current, el = root.current;
    if (!el || !ready || !p.todo.length) return;
    const left = () => p.todo.reduce((n, id) => n + (live.current.lines.find((l) => l.id === id)?.seconds ?? 0), 0) - p.at;
    p.rate = pace ? Math.max(0.5, left() / pace) : left() / RUSH_S;
    if (p.frame) return;
    p.last = performance.now();
    const nib = el.querySelector<SVGCircleElement>(".bd-nib")!;
    const tick = (now: number) => {
      p.at += (Math.max(0, now - p.last) / 1000) * p.rate;
      p.last = now;
      let tip: [number, number] | null = null;
      while (p.todo.length) {
        const line = live.current.lines.find((l) => l.id === p.todo[0]);
        if (line && p.at < line.seconds) { tip = progress(el, line, p.at / line.seconds); break; }
        if (line) { show(el, line, 1, 1); p.drawn.set(line.id, live.current.came.get(line.id) ?? 0); p.at -= line.seconds; }
        p.todo.shift();
      }
      nib.toggleAttribute("data-on", !!tip);
      if (tip) { nib.setAttribute("cx", String(tip[0])); nib.setAttribute("cy", String(tip[1])); }
      const { onPen: tell, box: b, fit: f } = live.current;
      if (tell) {
        const r = el.getBoundingClientRect(), k = r.width / f;
        tell(tip && { x: r.left + (tip[0] - b.x) * k, y: r.top + (tip[1] - b.y) * k });
      }
      p.frame = p.todo.length ? requestAnimationFrame(tick) : 0;
      if (!p.todo.length) p.at = 0;
    };
    p.frame = requestAnimationFrame(tick);
  }, [ready, pace, lines]);
  // He is already talking about a stroke his hand hasn't reached: it hurries there.
  useEffect(() => {
    const p = pen.current;
    if (part && p.todo.includes(part)) p.rate = Math.max(p.rate, 3.5);
  }, [part]);
  useEffect(() => {
    const p = pen.current;
    return () => { cancelAnimationFrame(p.frame); p.frame = 0; if (p.todo.length) live.current.onPen?.(null); };
  }, []);

  const cq = (px: number) => `${((px / fit) * 100).toFixed(4)}cqw`;
  return (
    <div className="bd-draw">
      <div ref={root} className="bd-draw-sheet" style={{ aspectRatio: `${fit} / ${box.h}` }}>
        <svg viewBox={`${box.x} ${box.y} ${fit} ${box.h}`} aria-hidden>
          {lines.map((l) => {
            const d = l.runs.map(pathOf).join("");
            return (
              <g key={l.id} data-stroke={l.id} data-color={l.color} data-on={part === l.id ? "" : undefined} data-picked={picked === l.id ? "" : undefined}>
                {d && <path className="bd-halo" d={d} />}
                {l.color === "you" && <path className="bd-edge" d={d} strokeWidth={l.width + 2.4} />}
                {d && <path className="bd-line" d={d} strokeWidth={l.width} strokeDasharray={l.dash ? "11 10" : undefined} />}
                {d && <path className="bd-hit" d={d} {...(l.color === "you" && { "data-ink": l.id })} />}
              </g>
            );
          })}
          {gone.map((l) => <g key={`gone ${l.id}`} data-color={l.color} data-gone=""><path className="bd-line" d={l.runs.map(pathOf).join("")} strokeWidth={l.width} /></g>)}
          <circle className="bd-nib" r={5.5} />
        </svg>
        {lines.flatMap((l) => l.labels.map((x, i) => (
          <span key={`${l.id} ${i}`} data-label={l.id} data-color={l.color} data-align={x.align} data-on={part === l.id ? "" : undefined} data-picked={picked === l.id ? "" : undefined}
            className="bd-label" style={{ left: cq(x.x - box.x), top: cq(x.y - box.y), fontSize: cq(x.font), maxWidth: cq(x.maxWidth * 1.12), ...at(x) }}>
            <Written item={{ type: "write", id: l.id, kind: "text", text: x.text, place: sketch.place }} />
          </span>
        )))}
      </div>
    </div>
  );
});

const at = (x: SketchLabel): CSSProperties => ({ translate: `${x.align === "left" ? "0" : x.align === "right" ? "-100%" : "-50%"} -50%` });

const pathsOf = (el: HTMLElement, id: string) => [...el.querySelectorAll<SVGPathElement>(`g[data-stroke="${id}"] path`)];
const labelsOf = (el: HTMLElement, id: string) => [...el.querySelectorAll<HTMLElement>(`[data-label="${id}"]`)];

/** Shows a share of a stroke's line and of its words. */
function show(el: HTMLElement, line: SketchLine, share: number, words: number): [number, number] | null {
  let tip: [number, number] | null = null;
  if (line.length) {
    const { runs, pen } = share >= 1 ? { runs: line.runs, pen: null } : drawnUpTo(line.runs, line.length * share);
    const d = runs.map(pathOf).join("");
    for (const path of pathsOf(el, line.id)) path.setAttribute("d", d);
    tip = pen;
  }
  const labels = labelsOf(el, line.id);
  labels.forEach((l, i) => {
    // The numbers on axes come one after another.
    const mine = Math.min(1, Math.max(0, words * labels.length - i));
    if (mine >= 1) { l.style.removeProperty("mask-image"); l.style.removeProperty("visibility"); }
    else {
      l.style.visibility = mine > 0 ? "visible" : "hidden";
      l.style.maskImage = `linear-gradient(90deg, #000 ${mine * 115 - 15}%, transparent ${mine * 115}%)`;
    }
  });
  return tip;
}

/** A stroke part of the way: first its line, then its words. Gives where the pen is. */
function progress(el: HTMLElement, line: SketchLine, t: number): [number, number] | null {
  const words = labelShare(line), lift = Math.min(0.3, 0.1 / line.seconds), drawing = Math.max(0.001, 1 - words - lift);
  if (t < drawing && line.length) return show(el, line, ease(t / drawing), 0);
  show(el, line, 1, words ? Math.min(1, Math.max(0, (t - (line.length ? drawing : 0)) / words)) : 1);
  const run = line.runs.at(-1);
  return run ? along(run, 1).at : null;
}
