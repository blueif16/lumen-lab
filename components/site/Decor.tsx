// Decoration made of the product's own things: subject marks, the deck's progress line, slide outlines and keys.
// All of it is ink or white. A meaning colour appears only where it means its thing (yellow: where you are).
import type { CSSProperties, ReactNode } from "react";
import type { Subject } from "@/lib/catalog";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** The background colour of a subject's covers. Covers may use the meaning colours to tell things apart (docs/UI.md). */
export const SUBJECT_BG: Record<Subject, string> = {
  maths: "bg-answer", science: "bg-slide", computing: "bg-companion", languages: "bg-you", history: "bg-failed",
};

/** A small drawing for each subject, in ink lines: a curve and its tangent, an orbit, a network, two speech bubbles, a timeline. */
export function SubjectMark({ subject, size = 56, className }: { subject: Subject; size?: number; className?: string }) {
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  const dot = { fill: "var(--color-card)", stroke: "currentColor", strokeWidth: 2.5 } as const;
  const marks: Record<Subject, ReactNode> = {
    maths: <>
      <path {...line} d="M8 8 V56 H58" />
      <path {...line} d="M12 52 C 26 52, 30 16, 56 12" />
      <path {...line} strokeDasharray="3 5" d="M18 49 L50 13" opacity={0.6} />
      <circle {...dot} cx="33" cy="31" r="4" />
    </>,
    science: <>
      <ellipse {...line} cx="32" cy="32" rx="27" ry="11" transform="rotate(-24 32 32)" />
      <ellipse {...line} cx="32" cy="32" rx="27" ry="11" transform="rotate(36 32 32)" opacity={0.55} />
      <circle {...dot} cx="32" cy="32" r="7" />
      <circle {...dot} cx="55" cy="21" r="3.5" />
    </>,
    computing: <>
      <path {...line} d="M12 18 L32 12 M12 18 L32 32 M12 46 L32 32 M12 46 L32 52 M12 18 L32 52 M32 12 L52 24 M32 32 L52 24 M32 32 L52 42 M32 52 L52 42" opacity={0.7} />
      {[[12, 18], [12, 46], [32, 12], [32, 32], [32, 52], [52, 24], [52, 42]].map(([x, y]) => <circle key={`${x}${y}`} {...dot} cx={x} cy={y} r="4" />)}
    </>,
    languages: <>
      <path {...line} d="M8 12 H40 V34 H22 L14 41 V34 H8 Z" />
      <path {...line} d="M14 20 H34 M14 27 H28" />
      <path {...line} d="M28 40 V48 H44 L51 54 V48 H57 V28 H46" opacity={0.7} />
    </>,
    history: <>
      <path {...line} d="M6 40 H58" />
      <path {...line} d="M14 36 V44 M28 36 V44 M44 36 V44" opacity={0.6} />
      <path {...line} d="M36 40 V12 L52 16 L36 22" />
      <circle {...dot} cx="14" cy="40" r="3.5" />
      <circle {...dot} cx="36" cy="40" r="5" />
    </>,
  };
  return <svg aria-hidden viewBox="0 0 64 64" width={size} height={size} className={className}>{marks[subject]}</svg>;
}

/** The deck's thin progress line, one segment per section. Yellow is where the reader is. */
export function Segments({ total, at, className }: { total: number; at: number; className?: string }) {
  return (
    <div aria-hidden className={cx("flex gap-1.5", className)}>
      {Array.from({ length: total }, (_, i) => <span key={i} className={cx("h-1 flex-1 rounded-full", i === at ? "bg-you" : i < at ? "bg-ink/30" : "bg-ink/12")} />)}
    </div>
  );
}

/** A row of slides: solid when they're made, dashed and hatched when they're only planned. */
export function SlideRow({ count, made, max = 14, className, tone = "light" }: { count: number; made: boolean; max?: number; className?: string; tone?: "light" | "ink" }) {
  const shown = Math.min(count, max);
  const solid = tone === "light" ? "bg-card shadow-[0_1px_0_rgb(29_35_80/0.25)]" : "bg-ink/80";
  const outline = tone === "light" ? "border-[1.5px] border-dashed border-card hatch-light" : "border-[1.5px] border-dashed border-ink/50 hatch";
  return (
    <span aria-hidden className={cx("flex flex-wrap content-end gap-1.5", className)}>
      {Array.from({ length: shown }, (_, n) => <span key={n} className={cx("aspect-video w-7 rounded-[2px]", made ? solid : outline)} />)}
    </span>
  );
}

/** A dashed line where he travelled, ending in a small arrow tip. `d` is drawn in a viewBox of `w` by `h`. */
export function Path({ d, w, h, className, style }: { d: string; w: number; h: number; className?: string; style?: CSSProperties }) {
  return (
    <svg aria-hidden viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={cx("pointer-events-none overflow-visible text-ink", className)} style={style}>
      <defs>
        <marker id="site-tip" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 Z" fill="currentColor" />
        </marker>
      </defs>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" markerEnd="url(#site-tip)" opacity={0.45} />
    </svg>
  );
}

export function Keycap({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cx("keycap", className)}>{children}</kbd>;
}
