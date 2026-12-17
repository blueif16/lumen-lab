"use client";
// The companion's body: three shapes and four colours to choose from. The user settled the look on Dec 16, 2026.
// Everything else uses <Mascot> and tipOf() and never looks inside the drawings. Every shape has its tip in the same place.
import { createContext, use, useId, type CSSProperties, type ReactNode } from "react";
import { DEFAULT_LOOK, type Face, type MascotLook } from "@/lib/types";
import { LiveMascot } from "./LiveMascot";
import "./mascot.css";

export interface MascotProps {
  face: Face;
  /** It's saying something: the mouth or the eyes move for a moment, and then show the face. */
  speaking?: boolean;
  /** What it's saying, or a number for it. It speaks again when this changes. Never use a `key` for that: it would jump to the new face. */
  sentence?: string | number;
  /** Which side of its tip the body is on. The face stays upright on both. */
  side?: "right" | "left";
  size?: number;
  /** Only for choosing between them. Otherwise it's the student's choice, from MascotStyle. */
  shape?: MascotLook["shape"];
}

/** Where the tip is in its square box, from 0 to 1. The cursor is placed so that this point is on the target. */
export const tipOf = (side: "right" | "left" = "right") => ({ x: side === "right" ? 1 / 16 : 15 / 16, y: 1 / 16 });

/** Yellow, blue, green and coral already mean something in the app (docs/UI.md), so the companion can't have those. */
export const MASCOT_COLOR: Record<MascotLook["color"], string> = { purple: "#a98ff5", pink: "#f598cc", slate: "#a5b3cf", sand: "#d8bd98" };

const Shape = createContext<MascotLook["shape"]>(DEFAULT_LOOK.shape);

/** Gives everything inside it the student's companion. Its marks on the slide use --color-companion too, so they match. */
export function MascotStyle({ look = DEFAULT_LOOK, children }: { look?: MascotLook; children: ReactNode }) {
  return (
    <Shape value={look.shape}>
      <div className="contents" style={{ "--color-companion": MASCOT_COLOR[look.color] } as CSSProperties}>{children}</div>
    </Shape>
  );
}

const INK = "var(--color-ink)";
const BODY = "var(--color-companion)";

/** A dark outline for light slides, with a thin white edge around it for dark ones, like a computer's own cursor. */
const Outline = ({ d }: { d: string }) => (
  <>
    <path d={d} fill="none" stroke="#fff" strokeWidth={8} strokeLinejoin="round" />
    <path d={d} fill={BODY} stroke={INK} strokeWidth={4} strokeLinejoin="round" />
  </>
);

/** Eyes that look at the student when it starts to speak, and then at what the tip is on. The lids do the rest. */
function Eyes({ face, speaking }: Pick<MascotProps, "face" | "speaking">) {
  const id = useId();
  const [x, y] = face === "thinking" ? [2.6, -3] : [-2.6, -2.4];
  return [25, 43].map((at, i) => (
    <g key={at} transform={`translate(${at} 26)`}>
      <clipPath id={`${id}${i}`}><circle r={8.6} /></clipPath>
      <circle r={8.6} fill="#fff" stroke="#fff" strokeWidth={7} />
      {face !== "pleased" && (
        <g className={face === "thinking" ? "mascot-look" : speaking ? "mascot-glance" : undefined}>
          <circle cx={x} cy={y} r={face === "curious" ? 4.6 : 3.8} fill={INK} />
        </g>
      )}
      <g clipPath={`url(#${id}${i})`} fill={BODY}>
        {face === "attentive" && <rect x={-9} y={-10} width={18} height={3.6} />}
        {face === "puzzled" && <rect x={-11} y={-12} width={22} height={i ? 11 : 4.5} transform={`rotate(${i ? 8 : 0})`} />}
        {face === "thinking" && <rect x={-9} y={4} width={18} height={6} />}
      </g>
      {face === "pleased" && <path d="M-4.4 1.6q4.4-6 8.8 0" fill="none" stroke={INK} strokeWidth={3.2} strokeLinecap="round" />}
      <circle r={8.6} fill="none" stroke={INK} strokeWidth={3} />
    </g>
  ));
}

export function Mascot({ face, speaking = false, side = "right", size = 44, shape, sentence }: MascotProps) {
  const chosen = use(Shape);
  const body = shape ?? chosen;
  // Nothing is said while it thinks.
  const says = speaking && face !== "thinking";
  if (body !== "glance") return <LiveMascot face={face} speaking={says} side={side} size={size} shape={body} sentence={sentence} />;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden data-face={face} className="block shrink-0 overflow-visible">
      <g transform={side === "left" ? "matrix(-1 0 0 1 64 0)" : undefined}>
        {/* Moved so that the tip of the dark outline is at 4,4, as in the other two. */}
        <g transform="translate(-1.6 0.6)"><Outline d="M7 5V52L19 42 27 59 37 54.5 29.5 38.5H47Z" /><Eyes key={sentence} face={face} speaking={says} /></g>
      </g>
    </svg>
  );
}
