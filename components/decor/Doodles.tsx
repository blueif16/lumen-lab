// His marks, in ink, for the places where nothing has happened yet: a path he took and the ring he drew at its end, an
// underline, the numbers he leaves. Drawn in the current colour, which is ink at low strength unless told otherwise.
import "./decor.css";

/** A dashed path that curves to a ring, with his tip on the way. For an empty chat or an empty list. */
export function PathToRing({ className, width = 168 }: { className?: string; width?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 168 84" width={width} height={(width * 84) / 168} fill="none" stroke="currentColor"
      strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className ?? "text-ink/30"}>
      <path className="decor-path" d="M8 70C38 70 44 28 82 30S118 58 128 46" />
      <ellipse cx="140" cy="34" rx="20" ry="13" transform="rotate(-8 140 34)" />
      <path d="M122 60h34" strokeWidth={2.5} />
      {/* His tip: the cursor's arrow, as he points. */}
      <path d="M76 18l4 13 3.5-5 5.5-1.5z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** The small numbered square he leaves on a thing for each step. */
export function StepNumber({ n, className }: { n: number; className?: string }) {
  return (
    <span aria-hidden className={`grid h-5 min-w-5 place-items-center rounded-full border-[1.5px] border-current px-1 text-[11px] font-semibold leading-none tabular-nums ${className ?? "text-ink-dim"}`}>
      {n}
    </span>
  );
}
