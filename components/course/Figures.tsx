// Pictures of a course that the course page and the course cards share: its progress as a line, its first slides as a
// fan, and a course map as a constellation of its units.
import { Mascot } from "@/components/guide/Mascot";
import { SlideStill } from "@/components/site/Pictures";
import type { CourseDetail } from "@/lib/types";
import type { UnitState } from "./next";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type SlideItem = CourseDetail["slides"][number];

/** The thin line of the course: one segment per slide (or unit), filled when done, with him pointing at where they
 *  stopped. Its colour is --line, for a line on a coloured field. */
export function Line({ items, className = "mt-7 max-w-xl" }: { items: { key: string; state: "done" | "started" | "making" | "todo"; here: boolean }[]; className?: string }) {
  return (
    <ol aria-hidden className={cx("flex items-center gap-[3px]", className)}>
      {items.map((it, i) => (
        <li key={it.key} className="relative h-6 min-w-[4px] flex-1">
          <span className={cx("absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full origin-left",
            it.state === "done" ? "bg-[var(--line,var(--color-byrne-blue))]" : it.state === "started" ? "bg-[color-mix(in_srgb,var(--line,var(--color-byrne-blue))_45%,transparent)]" : it.state === "making" ? "line-making bg-byrne-blue/25" : "bg-navy/15")}
            style={{ animation: `out-grow 700ms ${i * 40}ms cubic-bezier(0.2,0.7,0.1,1) both` }} />
          {it.here && <span className="absolute top-1/2 left-1/2 z-10 -translate-x-[2px]"><Mascot face="pleased" size={24} /></span>}
        </li>
      ))}
    </ol>
  );
}

/** The first slides, fanned like cards on a table. Pointing at them opens the fan up and down, where the field has room: at rest it is as wide as its place. */
export function Fan({ slides, className }: { slides: Pick<SlideItem, "id" | "title" | "status">[]; className?: string }) {
  const pose = ["-rotate-[9deg] -translate-x-[26%] translate-y-[6%] group-hover:-translate-x-[29%] group-hover:translate-y-[20%] group-hover:-rotate-[13deg]", "rotate-[7deg] translate-x-[24%] translate-y-[4%] group-hover:translate-x-[27%] group-hover:translate-y-[18%] group-hover:rotate-[11deg]", "-rotate-[1deg] group-hover:-translate-y-[16%]"];
  return (
    <div className={cx("group absolute inset-0 grid place-items-center", className)}>
      {slides.map((s, i) => (
        <div key={s.id} className={cx("absolute w-[68%] shadow-[0_30px_70px_rgb(21_24_58/0.2)] transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)]", pose[slides.length === 1 ? 2 : i] ?? pose[2])}
          style={{ zIndex: i === slides.length - 1 ? 3 : i }}>
          <SlideStill id={s.status === "ready" ? s.id : null} title={s.title || "…"} className="rounded-[8px] ring-1 ring-black/10" />
        </div>
      ))}
    </div>
  );
}

/** A course map drawn as its units along a dotted way: a small ring for one that isn't made, a white disc once it is, and yellow with the tick when they have finished it. */
export function Constellation({ units, seed = "" }: { units: { n: number; state: UnitState }[]; seed?: string }) {
  const n = units.length;
  // Each course gets its own shape, the same every time.
  let h = 7;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const phase = ((h % 13) / 13) * Math.PI, amp = 80 + (h % 41), flip = h & 1 ? 1 : -1;
  const pts = units.map((_, i) => {
    const t = n > 1 ? i / (n - 1) : 0.5;
    return [Math.round(60 + t * 380), Math.round(190 - flip * Math.sin(t * Math.PI * 1.15 + phase) * amp + (((h >>> (i + 3)) & 1) ? 26 : -18))] as const;
  });
  return (
    <svg viewBox="0 0 500 360" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
      <defs>
        <radialGradient id={`unit-glow-${seed}`}><stop offset="0" stopColor="var(--color-byrne-yellow)" stopOpacity={0.45} /><stop offset="1" stopColor="var(--color-byrne-yellow)" stopOpacity={0} /></radialGradient>
      </defs>
      <path d={`M${pts.map(([x, y]) => `${x} ${y}`).join(" L")}`} fill="none" stroke="var(--color-navy)" strokeOpacity={0.35} strokeWidth={1.2} strokeDasharray="2 6" className="out-fade" />
      {units.map(({ n, state }, i) => {
        const [x, y] = pts[i];
        const making = state === "making", there = state === "made" || state === "started" || state === "done";
        const r = there ? 16 : making ? 14 : 9;
        return (
          <g key={n} className="out-fade" style={{ animationDelay: `${300 + i * 160}ms`, transformOrigin: `${x}px ${y}px` }}>
            {(making || state === "done") && <circle cx={x} cy={y} r={r * 3.2} fill={`url(#unit-glow-${seed})`} className={making ? "animate-pulse" : undefined} />}
            <circle cx={x} cy={y} r={r} fill={state === "done" ? "var(--color-byrne-yellow)" : there || making ? "var(--color-paper-raised)" : "none"} stroke="var(--color-navy)" strokeOpacity={there || making ? 0.8 : 0.5} strokeWidth={2} />
            {state === "done" && <path d={`M${x - 6.5} ${y + 0.5} l4.5 4.5 l8.5 -9.5`} fill="none" stroke="var(--color-navy)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />}
            <text x={x} y={y + r + 24} textAnchor="middle" fontSize={15} fill="var(--color-navy)" opacity={there || making ? 0.85 : 0.6} className="font-display italic">{n}</text>
          </g>
        );
      })}
    </svg>
  );
}
