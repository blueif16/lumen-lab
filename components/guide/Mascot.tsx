"use client";
// The companion's body: three shapes and four colours to choose from. The user settled the look on Dec 16, 2026.
// Everything else uses <Mascot> and tipOf() and never looks inside the drawings. Every shape has its tip in the same place.
// How he moves, and how he looks while he talks, is in alive.ts.
import { createContext, use, type CSSProperties, type ReactNode } from "react";
import { DEFAULT_LOOK, type Face, type MascotLook } from "@/lib/types";
import { BODIES } from "./alive";
import { LiveMascot } from "./LiveMascot";

export interface MascotProps {
  face: Face;
  /** It's saying something: it talks for a moment, and then shows the face. */
  speaking?: boolean;
  /** What it's saying, or a number for it. It speaks again when this changes. Never use a `key` for that: it would jump to the new face. */
  sentence?: string | number;
  /**
   * Play: his voice is sounding right now. Given, he talks exactly while it's true (his mouth, and his voice around him), and
   * `speaking` no longer starts him. Leave it out where there's no voice.
   */
  talking?: boolean;
  /** Play: the word his voice is on (or the caption, at reading pace). Each new word is a beat: a wider mouth. */
  word?: number;
  /** How loud his voice is right now, 0 to 1. Read every frame, so it costs no renders. Without it the beats come from `word`. */
  level?: () => number | undefined;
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

/** His round part in his box, as fractions of its size, for what goes around him while he listens (Rings). */
export function useRoundPart(side: "right" | "left" = "right") {
  const [x, y, r] = BODIES[use(Shape)].voice;
  return { x: (side === "right" ? x : 64 - x) / 64, y: y / 64, r: r / 64 };
}

/** Gives everything inside it the student's companion. Its marks on the slide use --color-companion too, so they match. */
export function MascotStyle({ look = DEFAULT_LOOK, children }: { look?: MascotLook; children: ReactNode }) {
  return (
    <Shape value={look.shape}>
      <div className="contents" style={{ "--color-companion": MASCOT_COLOR[look.color] } as CSSProperties}>{children}</div>
    </Shape>
  );
}

export function Mascot({ face, speaking = false, side = "right", size = 44, shape, sentence, talking, word, level }: MascotProps) {
  const chosen = use(Shape);
  // Nothing is said while it thinks.
  const says = face !== "thinking";
  return <LiveMascot face={face} speaking={speaking && says} talking={talking === undefined ? undefined : talking && says} word={word} level={level} side={side} size={size} shape={shape ?? chosen} sentence={sentence} />;
}
