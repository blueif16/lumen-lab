"use client";
// The student's own pen on the board: a layer over everything on the sheet, so nothing under it moves or reacts meanwhile.
// The line is theirs, yellow with a thin dark edge as on a slide. What a line is about is worked out when it is done
// (BoardView's `drew`), or the layer rubs their lines out.
import { useRef, useState, type PointerEvent } from "react";
import { pathOf, type Pt } from "@/lib/board/sketch";

interface Props {
  mode: "draw" | "rub";
  scale: number;
  onStart: () => void;
  onLine: (path: Pt[]) => void;
  /** Rubbing out: a line of theirs that the pointer went over. */
  onRub: (thing: string, stroke: string) => void;
}

export function PenLayer({ mode, scale, onStart, onLine, onRub }: Props) {
  const points = useRef<Pt[]>([]);
  const [d, setD] = useState("");

  const rub = (e: PointerEvent) => {
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const stroke = el instanceof SVGElement ? el.dataset.ink : undefined, thing = stroke && el.closest<HTMLElement>("[data-thing]")?.dataset.thing;
      if (stroke && thing) { onRub(thing, stroke); return; }
    }
  };
  const add = (e: PointerEvent<HTMLElement>) => {
    if (mode === "rub") return rub(e);
    const o = e.currentTarget.parentElement!.getBoundingClientRect();
    const more = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const p of more.length ? more : [e]) {
      const at: Pt = [(p.clientX - o.left) / scale, (p.clientY - o.top) / scale], last = points.current.at(-1);
      if (!last || Math.hypot(at[0] - last[0], at[1] - last[1]) > 1.5) points.current.push(at);
    }
    setD(pathOf(points.current.length === 1 ? [points.current[0], points.current[0]] : points.current));
  };
  const end = () => {
    if (points.current.length) onLine(points.current);
    points.current = [];
    setD("");
  };

  return (
    <div className="bd-pen-layer" data-board-pen={mode}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onStart();
        add(e);
      }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) add(e); }}
      onPointerUp={(e) => { e.stopPropagation(); end(); }} onPointerCancel={end}>
      {d && <svg className="bd-marks" aria-hidden><g data-color="you"><path className="bd-edge" d={d} /><path className="bd-line" d={d} strokeWidth={4} /></g></svg>}
    </div>
  );
}
