"use client";
// The yellow ring around the control a step asks for, with a small tab that shows its key. It follows the control as it moves.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTouch } from "@/lib/client/touch";
import "./tour.css";

export interface Rect { x: number; y: number; w: number; h: number }

/** Where the first visible element for this selector is on screen, every frame. null while there is none. */
export function useTracked(selector: string | null): Rect | null {
  const [seen, setSeen] = useState<{ selector: string; rect: Rect | null } | null>(null);
  useEffect(() => {
    if (!selector) return;
    let frame = 0;
    let last = "-";
    const tick = () => {
      const found = [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).find((r) => r.width > 0 && r.height > 0);
      const next = found ? { x: found.left, y: found.top, w: found.width, h: found.height } : null;
      const key = next ? `${Math.round(next.x)},${Math.round(next.y)},${Math.round(next.w)},${Math.round(next.h)}` : "";
      if (key !== last) { last = key; setSeen({ selector, rect: next }); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [selector]);
  return selector && seen?.selector === selector ? seen.rect : null;
}

const PAD = 6;

/** `keyLabel`: the key that does the same, on a small tab. Not for a finger, which has none. */
export function Ring({ selector, keyLabel, round }: { selector: string | null; keyLabel?: string; round?: boolean }) {
  const at = useTracked(selector);
  const touch = useTouch();
  if (!at || typeof document === "undefined") return null;
  const w = at.w + PAD * 2;
  const h = at.h + PAD * 2;
  const r = round ? Math.min(w, h) / 2 : 10;
  return createPortal(
    <div aria-hidden data-tour-ring={selector} key={selector} className="tour-ring pointer-events-none fixed z-[70]" style={{ left: at.x - PAD, top: at.y - PAD, width: w, height: h }}>
      <svg width={w} height={h} className="absolute inset-0 overflow-visible">
        <rect x={1.5} y={1.5} width={w - 3} height={h - 3} rx={r} fill="none" stroke="var(--color-ink)" strokeWidth={6} strokeOpacity={0.9} />
        <rect x={1.5} y={1.5} width={w - 3} height={h - 3} rx={r} fill="none" stroke="var(--color-you)" strokeWidth={3.5} strokeDasharray="16 12" strokeLinecap="round" />
      </svg>
      {keyLabel && !touch && (
        <span className="absolute -top-3.5 left-1/2 grid h-6 min-w-6 -translate-x-1/2 place-items-center rounded-md border-2 border-ink bg-you px-1.5 text-[13px] font-bold leading-none text-ink">
          {keyLabel}
        </span>
      )}
    </div>,
    document.body,
  );
}
