"use client";
// Drawing on the slide. The pen works on a layer above it, so nothing in the slide moves or reacts meanwhile.
import "@/components/decor/decor.css";
import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from "react";
import { copy } from "@/lib/copy";
import { inkPath, tidyStroke } from "@/lib/ink";
import { CANVAS, type Stroke } from "@/lib/types";
import { fitCanvas, type Size } from "./place";
import { cx, Icon } from "./ui";
import { useUndoKey } from "./undo";

/** After this long without a new line, the question box opens. Long enough to draw a ring and then an arrow. */
const PAUSE_MS = 800;

const VIEW = `0 0 ${CANVAS.width} ${CANVAS.height}`;
const boxOf = (stage: Size) => {
  const { x, y, w, h } = fitCanvas(stage);
  return { left: x, top: y, width: w, height: h };
};

/** The student's pen: yellow with a thin dark edge, like every other mark of theirs. */
export function Ink({ strokes, stage, className }: { strokes: Stroke[]; stage: Size; className?: string }) {
  const d = inkPath(strokes);
  return (
    <svg aria-hidden viewBox={VIEW} fill="none" strokeLinecap="round" strokeLinejoin="round" style={boxOf(stage)}
      className={cx("pointer-events-none absolute z-10", className)}>
      <path d={d} vectorEffect="non-scaling-stroke" strokeWidth={6.5} className="stroke-ink/55" />
      <path d={d} vectorEffect="non-scaling-stroke" strokeWidth={4} className="stroke-you" />
    </svg>
  );
}

interface Props {
  stage: Size;
  strokes: Stroke[];
  onStroke: (stroke: Stroke) => void;
  onPause: () => void;
  onUndo: () => void;
  onDone: () => void;
}

export function Pen({ stage, strokes, onStroke, onPause, onUndo, onDone }: Props) {
  const [line, setLine] = useState<Stroke | null>(null);
  const points = useRef<Stroke>([]);
  const pause = useEffectEvent(onPause);
  const drawing = line !== null;
  useUndoKey(true, onUndo);

  useEffect(() => {
    if (drawing || !strokes.length) return;
    const timer = setTimeout(pause, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [drawing, strokes]);

  const add = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    for (const p of e.nativeEvent.getCoalescedEvents?.() ?? []) points.current.push([(p.clientX - r.left) / r.width, (p.clientY - r.top) / r.height]);
    if (!points.current.length) points.current.push([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
    setLine(tidyStroke(points.current));
  };
  const end = () => {
    if (!line) return;
    onStroke(line);
    points.current = [];
    setLine(null);
  };

  return (
    <>
      <Ink strokes={line ? [...strokes, line] : strokes} stage={stage} className="z-20" />
      <div data-pen className="absolute z-20 cursor-crosshair touch-none" style={boxOf(stage)}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          add(e);
        }}
        // Words being typed about the drawing keep the keyboard while more is drawn.
        onMouseDown={(e) => e.preventDefault()}
        onPointerMove={(e) => { if (drawing) add(e); }}
        onPointerUp={end} onPointerCancel={end} />
      <div className="tile card-in absolute bottom-3 left-1/2 z-20 flex h-11 w-max max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-1 pl-4 pr-1.5 text-sm text-ink">
        {strokes.length
          ? <button type="button" onClick={onUndo} className="-ml-2 flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md px-2.5 font-medium hover:bg-soft"><Icon name="undo" size={16} />{copy.pen.undo}</button>
          : <p className="pr-2 leading-[1.2] text-balance">{copy.pen.hint}</p>}
        <button type="button" onClick={onDone} className="h-8 shrink-0 cursor-pointer rounded-md px-2.5 font-medium text-ink-dim hover:bg-soft hover:text-ink">{copy.pen.done}</button>
      </div>
    </>
  );
}
