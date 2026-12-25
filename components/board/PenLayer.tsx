"use client";
// The student's own pen on the board: a layer over everything on the sheet, so nothing under it moves or reacts meanwhile.
// The line is theirs, yellow with a thin dark edge as on a slide. What a line is about is worked out when it is done
// (BoardView's `drew`), or the layer rubs their lines out. One finger draws, so two fingers scroll the board.
import { useRef, useState, type PointerEvent } from "react";
import { pathOf, type Pt } from "@/lib/board/sketch";

interface Props {
  mode: "draw" | "rub";
  scale: number;
  /** The paper around the columns, in board pixels: they can draw on that too. */
  paper: { left: number; top: number; right: number; bottom: number };
  onStart: () => void;
  onLine: (path: Pt[]) => void;
  /** Rubbing out: a line of theirs that the pointer went over. */
  onRub: (thing: string, stroke: string) => void;
}

export function PenLayer({ mode, scale, paper, onStart, onLine, onRub }: Props) {
  const points = useRef<Pt[]>([]);
  const [d, setD] = useState("");
  /** What draws now. */
  const drawing = useRef<{ id: number; type: string } | null>(null);
  /** The fingers on the board while two of them scroll it, by where they are. */
  const fingers = useRef(new Map<number, number>());
  const scrolling = useRef(false);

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
  const stop = (keep: boolean) => {
    if (keep && points.current.length) onLine(points.current);
    points.current = [];
    drawing.current = null;
    setD("");
  };
  const down = (e: PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    // A hand that rests on the glass while a stylus draws is neither a line nor a scroll.
    if (e.pointerType === "touch" && drawing.current?.type === "pen") return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.pointerType === "touch") {
      fingers.current.set(e.pointerId, e.clientY);
      if (fingers.current.size > 1) { scrolling.current = true; stop(false); }
      if (scrolling.current) return;
    }
    if (drawing.current) return;
    drawing.current = { id: e.pointerId, type: e.pointerType };
    onStart();
    add(e);
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const was = fingers.current.get(e.pointerId);
    if (was !== undefined) fingers.current.set(e.pointerId, e.clientY);
    if (scrolling.current) {
      const board = e.currentTarget.closest(".bd-scroll");
      if (board && was !== undefined) board.scrollTop -= (e.clientY - was) / fingers.current.size;
    } else if (drawing.current?.id === e.pointerId) add(e);
  };
  const up = (e: PointerEvent<HTMLElement>, keep: boolean) => {
    e.stopPropagation();
    fingers.current.delete(e.pointerId);
    if (!fingers.current.size) scrolling.current = false;
    if (drawing.current?.id === e.pointerId) stop(keep);
  };

  return (
    <div className="bd-pen-layer" data-board-pen={mode} style={{ inset: `${-paper.top}px ${-paper.right}px ${-paper.bottom}px ${-paper.left}px` }}
      onPointerDown={down} onPointerMove={move} onPointerUp={(e) => up(e, true)} onPointerCancel={(e) => up(e, false)}>
      {d && <svg className="bd-marks" aria-hidden style={{ left: paper.left, top: paper.top }}><g data-color="you"><path className="bd-edge" d={d} /><path className="bd-line" d={d} strokeWidth={4} /></g></svg>}
    </div>
  );
}
