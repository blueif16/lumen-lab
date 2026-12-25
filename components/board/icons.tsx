// The board's few icons, drawn like the deck's: 20 px, a 1.6 px line.
const PATHS = {
  back: "M7.5 4 4 7.5 7.5 11M4 7.5h7.5a4.25 4.25 0 0 1 0 8.5H8",
  full: "M3 4h14v12H3z",
  half: "M3 4h14v12H3zM10 4v12",
  // The board's paper: dots, a grid, ruled lines, plain.
  dots: "M5.5 5.5h.01M10 5.5h.01M14.5 5.5h.01M5.5 10h.01M10 10h.01M14.5 10h.01M5.5 14.5h.01M10 14.5h.01M14.5 14.5h.01",
  grid: "M3 3h14v14H3zM3 7.7h14M3 12.3h14M7.7 3v14M12.3 3v14",
  lines: "M3 5.5h14M3 10h14M3 14.5h14",
  plain: "M3.5 3.5h13v13h-13z",
  pen: "M4 16l.8-3.4L13.2 4.2a1.7 1.7 0 0 1 2.4 0l.2.2a1.7 1.7 0 0 1 0 2.4l-8.4 8.4L4 16Z",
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

// The tools on every thing, drawn like the rest: a 20 px box, a 1.6 px line. smaller and bigger: a small and a large A.
// save: a bookmark, as on the widget frame. alone: corners pulled outwards. corner: the lines in a resize corner.
const TOOLS = {
  smaller: "M5.5 14.5 8.5 7l3 7.5M6.6 12h3.8",
  bigger: "M3.5 16.5 8.5 4l5 12.5M5.3 12.3h6.4M15 6.5h3.5M16.75 4.75v3.5",
  save: "M6 3.5h8a1 1 0 0 1 1 1v12l-5-3.2-5 3.2v-12a1 1 0 0 1 1-1Z",
  alone: "M11.5 3.5h5v5M16.5 3.5l-6 6M8.5 16.5h-5v-5M3.5 16.5l6-6",
  corner: "M16 9 9 16M16 13.5 13.5 16",
} as const;

export function ToolIcon({ name }: { name: keyof typeof TOOLS }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={TOOLS[name]} />
    </svg>
  );
}
