// Pictures of a course that the course page and the course cards share: its progress as a line, its first slides as a
// fan, and a course map as a constellation of its units.
import { Star } from "@/components/site/Marks";
import { SlideStill } from "@/components/site/Pictures";
import type { Unit } from "@/lib/roadmap/types";
import type { CourseDetail } from "@/lib/types";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type SlideItem = CourseDetail["slides"][number];

/** The thin line of the course: one segment per slide (or unit), blue when done, a red star where they stopped. */
export function Line({ items, className = "mt-7 max-w-xl" }: { items: { key: string; state: "done" | "started" | "making" | "todo"; here: boolean }[]; className?: string }) {
  return (
    <ol aria-hidden className={cx("flex items-center gap-[3px]", className)}>
      {items.map((it, i) => (
        <li key={it.key} className="relative h-6 min-w-[4px] flex-1">
          <span className={cx("absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full origin-left",
            it.state === "done" ? "bg-byrne-blue" : it.state === "started" ? "bg-byrne-blue/40" : it.state === "making" ? "line-making bg-byrne-blue/25" : "bg-navy/15")}
            style={{ animation: `out-grow 700ms ${i * 40}ms cubic-bezier(0.2,0.7,0.1,1) both` }} />
          {it.here && <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-byrne-red"><Star size={18} /></span>}
        </li>
      ))}
    </ol>
  );
}

/** The first slides, fanned like cards on a table; pointing at them spreads them out. */
export function Fan({ slides, className }: { slides: Pick<SlideItem, "id" | "title" | "status">[]; className?: string }) {
  const pose = ["-rotate-[9deg] -translate-x-[26%] translate-y-[6%] group-hover:-translate-x-[46%] group-hover:-rotate-[12deg]", "rotate-[7deg] translate-x-[24%] translate-y-[4%] group-hover:translate-x-[44%] group-hover:rotate-[10deg]", "-rotate-[1deg] group-hover:-translate-y-[6%]"];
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

/** A course map drawn as a constellation: a star for each unit, bright once made, faint until it opens. */
export function Constellation({ units, seed = "" }: { units: Unit[]; seed?: string }) {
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
      {units.map((u, i) => {
        const [x, y] = pts[i];
        const lit = u.status === "ready", making = u.status === "making";
        const r = lit ? 16 : making ? 14 : 9;
        return (
          <g key={u.n} className="out-fade" style={{ animationDelay: `${300 + i * 160}ms`, transformOrigin: `${x}px ${y}px` }}>
            {(lit || making) && <circle cx={x} cy={y} r={r * 3.2} fill={`url(#unit-glow-${seed})`} className={making ? "animate-pulse" : undefined} />}
            <path d={starD(x, y, r)} fill={lit || making ? "var(--color-byrne-yellow)" : "none"} stroke="var(--color-navy)" strokeOpacity={lit || making ? 0.7 : 0.5} strokeWidth={1.2}
              className={making ? "origin-center animate-spin [animation-duration:9s] [transform-box:fill-box]" : undefined} />
            <text x={x} y={y + r + 24} textAnchor="middle" fontSize={15} fill="var(--color-navy)" opacity={lit || making ? 0.85 : 0.4} className="font-display italic">{u.n}</text>
          </g>
        );
      })}
    </svg>
  );
}

function starD(x: number, y: number, r: number) {
  const p: string[] = [];
  for (let i = 0; i < 16; i++) {
    const rr = i % 2 ? r * 0.42 : r, a = (i * Math.PI) / 8 - Math.PI / 2;
    p.push(`${(x + Math.cos(a) * rr).toFixed(1)} ${(y + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${p.join(" L")} Z`;
}
