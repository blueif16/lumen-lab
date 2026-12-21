// The board's few icons, drawn like the deck's: 20 px, a 1.6 px line.
const PATHS = {
  back: "M7.5 4 4 7.5 7.5 11M4 7.5h7.5a4.25 4.25 0 0 1 0 8.5H8",
  full: "M3 4h14v12H3z",
  half: "M3 4h14v12H3zM10 4v12",
} as const;

export function BoardIcon({ name, size = 16 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Two columns of three dots: the handle to drag a thing by. */
export function Grip() {
  return (
    <svg viewBox="0 0 14 20" aria-hidden fill="currentColor">
      {[4, 10, 16].flatMap((y) => [<circle key={`a${y}`} cx={4} cy={y} r={1.6} />, <circle key={`b${y}`} cx={10} cy={y} r={1.6} />])}
    </svg>
  );
}
