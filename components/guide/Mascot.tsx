"use client";
// The companion's body: three shapes and four colours to choose from. The user settled the look on Dec 16, 2026.
// Everything else uses <Mascot> and tipOf() and never looks inside the drawings. Every shape has its tip in the same place.
import { createContext, use, useId, type CSSProperties, type ReactNode } from "react";
import { DEFAULT_LOOK, type Face, type MascotLook } from "@/lib/types";
import "./mascot.css";

export interface MascotProps {
  face: Face;
  /** It's saying something. The mouth moves for a moment and then shows the face, so give it a new `key` for each sentence. */
  speaking?: boolean;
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

type Look = Pick<MascotProps, "face" | "speaking" | "side">;

const MOUTH: Record<Face, string> = {
  attentive: "M-3.8 6.2q3.8 2.8 7.6 0", curious: "M-1.2 7.5h2.4", pleased: "M-5 5.5q5 5 10 0", puzzled: "M-4.5 8.5q2.2-3.5 4.5-1t4.5-1", thinking: "M-1 8h4",
};

/** Two eyes and a mouth around 0,0. `w` is half the distance between the eyes. */
function LineFace({ face, speaking, side, w }: Look & { w: number }) {
  const eye = (x: number, up = 0) => <path className="mascot-eye" d={`M${x} ${-4 - up}v5`} />;
  const eyes: Record<Face, ReactNode> = {
    attentive: <>{eye(-w)}{eye(w)}</>,
    curious: <>{eye(-w)}{eye(w, 1)}<path d={`M${w - 3} -9.5q3-2.2 6 0`} strokeWidth={2.4} /></>,
    pleased: <path d={`M${-w - 3} -1q3-4.5 6 0M${w - 3} -1q3-4.5 6 0`} />,
    puzzled: <>{eye(-w)}{eye(w)}<path d={`M${-w - 3} -7.8l6-1.8M${w - 3} -9.6l6 1.8`} strokeWidth={2.4} /></>,
    thinking: <g className="mascot-look"><path d={`M${-w} -4v.01M${w} -4v.01`} strokeWidth={5} /></g>,
  };
  return (
    <g fill="none" stroke={INK} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" transform={side === "left" ? "scale(-1 1)" : undefined}>
      {eyes[face]}
      {speaking && <ellipse className="mascot-talk" cx={0} cy={7.5} rx={3.2} ry={2.6} fill={INK} stroke="none" />}
      <path className={speaking ? "mascot-after" : undefined} d={MOUTH[face]} strokeWidth={3} />
    </g>
  );
}

/** Eyes that look at the student when it starts to speak, and then at what the tip is on. The lids do the rest. */
function Eyes({ face, speaking }: Look) {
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

/** Moved so that the tip of the dark outline is at 4,4 in each of them. */
const DRAW: Record<MascotLook["shape"], (look: Look) => ReactNode> = {
  drop: (look) => (
    <g transform="translate(0.4 0.4)"><Outline d="M5 5 39.5 11.3A25 25 0 1 1 11.3 39.5Z" /><g transform="translate(36.5 35.5)"><LineFace {...look} w={8.5} /></g></g>
  ),
  arrow: (look) => (
    <g transform="translate(-0.6 -0.6)"><Outline d="M6 6 60 28 45 45 28 60Z" /><g transform="translate(32 33)"><LineFace {...look} w={6.5} /></g></g>
  ),
  glance: (look) => (
    <g transform="translate(-1.6 0.6)"><Outline d="M7 5V52L19 42 27 59 37 54.5 29.5 38.5H47Z" /><Eyes {...look} /></g>
  ),
};

export function Mascot({ face, speaking = false, side = "right", size = 44, shape }: MascotProps) {
  const chosen = use(Shape);
  // Nothing is said while it thinks.
  const look = { face, speaking: speaking && face !== "thinking", side };
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden data-face={face} data-speaking={look.speaking || undefined} className="block shrink-0 overflow-visible">
      <g transform={side === "left" ? "matrix(-1 0 0 1 64 0)" : undefined}>{DRAW[shape ?? chosen](look)}</g>
    </svg>
  );
}
