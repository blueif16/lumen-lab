// The companion's body. STAND-IN: the look is being designed with the user, and only this file will change for it.
// Everything else uses these props and tipOf(), and never looks inside the drawing.
import type { Face } from "@/lib/types";

export interface MascotProps {
  face: Face;
  /** It's saying something right now. */
  speaking?: boolean;
  /** Which side of its tip the body is on. The face stays upright on both. */
  side?: "right" | "left";
  size?: number;
}

/** Where the tip is in its square box, from 0 to 1. The cursor is placed so that this point is on the target. */
export const tipOf = (side: "right" | "left" = "right") => ({ x: side === "right" ? 0.08 : 0.92, y: 0.08 });

const MOUTH: Record<Face, string> = {
  attentive: "M15.5 22.5h5", curious: "M17 22.5h2", pleased: "M14.5 21.5q3.5 3.5 7 0", puzzled: "M14.5 23.5q3.5-3 7 0", thinking: "M16 22.5h4",
};

export function Mascot({ face, speaking = false, side = "right", size = 44 }: MascotProps) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden data-face={face} data-speaking={speaking || undefined} className="shrink-0">
      <path d="M2.5 2.5 29 13.5 13.5 29Z" transform={side === "left" ? "matrix(-1 0 0 1 32 0)" : undefined}
        fill="var(--color-companion)" stroke="var(--color-ink)" strokeWidth={1.6} strokeLinejoin="round" />
      <g transform={`translate(${side === "right" ? -3 : -1} -5.5)`} stroke="var(--color-ink)" strokeWidth={1.8} strokeLinecap="round" fill="none">
        <path d={face === "thinking" ? "M15 18h.01M21 18h.01" : "M15 17v2M21 17v2"} />
        <path d={MOUTH[face]} />
      </g>
    </svg>
  );
}
