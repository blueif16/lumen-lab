"use client";
// Pictures on the outside pages: a slide as it looks (its still, from /api/slides/:id/still), and the art of a subject for a
// course that has no slides yet. Both stand still until pointed at, then come alive (the user: "you got to see some
// movements", "covers that come alive on hover").
import { useCallback, useState, type ReactNode } from "react";
import type { Subject } from "@/lib/catalog";
import { Mascot } from "@/components/guide/Mascot";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** What came of a slide's picture. `last`: what the browser said, and of which slide: that is nothing yet for a slide that was read meanwhile. */
export const stillOf = (id: string | null, last: { id: string; state: "shown" | "none" } | null): "loading" | "shown" | "none" =>
  id === null ? "none" : last?.id === id ? last.state : "loading";

/**
 * A picture of one slide. Until its still exists (or when it can't be made), the slide's title is set on a sheet of its own,
 * like the title page of a book, so the tile never looks broken.
 */
export function SlideStill({ id, title, n, className, done = false, here = false }: {
  id: string | null; title: string; n?: number; className?: string;
  /** Its lesson was finished. */
  done?: boolean;
  /** Where they stopped. */
  here?: boolean;
}) {
  const [last, setLast] = useState<{ id: string; state: "shown" | "none" } | null>(null);
  const state = stillOf(id, last);
  // The page comes from the server with the picture in it, so it's often loaded before React listens for that: look once.
  const look = useCallback((img: HTMLImageElement | null) => { if (id && img?.complete && img.naturalWidth > 0) setLast({ id, state: "shown" }); }, [id]);
  return (
    <span className={cx("relative block aspect-video overflow-hidden rounded-[6px] bg-paper-raised text-navy", className)}>
      <span className={cx("absolute inset-0 flex flex-col p-[7%] transition-opacity duration-500", state === "shown" && "opacity-0")}>
        <span className="line-clamp-2 font-display text-[clamp(13px,1.25vw,18px)] leading-[1.18] [overflow-wrap:anywhere]">{title}</span>
        {/* The body of the slide, as faint lines, until its picture is here. */}
        <span aria-hidden className="mt-[7%] flex flex-col gap-[7px]">
          {lines(id ?? title).map((w, i) => <span key={i} className="h-[3px] rounded-full bg-navy/12" style={{ width: `${w}%` }} />)}
        </span>
        {n !== undefined && <span className="mt-auto self-end font-display text-[13px] text-navy/55 italic">{n}</span>}
      </span>
      {id && state !== "none" && (
        // eslint-disable-next-line @next/next/no-img-element -- a picture made on request, at whatever size the slide has
        <img ref={look} src={`/api/slides/${id}/still`} alt="" loading="lazy" decoding="async" onLoad={() => setLast({ id, state: "shown" })} onError={() => setLast({ id, state: "none" })}
          className={cx("absolute inset-0 h-full w-full object-cover transition-opacity duration-500", state === "shown" ? "opacity-100" : "opacity-0")} />
      )}
      {done && <span aria-hidden className="absolute right-2 bottom-2 grid size-6 place-items-center rounded-full bg-byrne-yellow text-navy shadow-[0_2px_8px_rgb(21_24_58/0.15)]"><Tick /></span>}
      {here && <span aria-hidden className="absolute top-3 left-3"><Mascot face="pleased" size={40} /></span>}
    </span>
  );
}

/** Three or four line lengths, the same every time for the same slide. */
function lines(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Array.from({ length: 3 + (h % 2) }, (_, i) => 45 + ((h >>> (i * 5)) % 45));
}

function Tick() {
  return <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5 L6.5 12 L13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

/** Construction's colourway (app/globals.css): navy lines and letters, yellow fills, blue for what stands out, red for one mark. */
const G = "var(--color-navy)", Y = "var(--color-byrne-yellow)", P = "var(--color-byrne-blue)", V = "var(--color-byrne-red)", B = "var(--color-navy)";

/** The art of a subject, in Byrne's ink and colours on paper. `alive` plays its movement; covers set it on hover through the `group` class. */
export function SubjectArt({ subject, className, seed = 0 }: { subject: Subject | null; className?: string; seed?: number }) {
  const line = { fill: "none", stroke: G, strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" } as const;
  // Two covers of one subject side by side shouldn't be twins: every other one is mirrored (never one with letters in it).
  const flip = seed % 2 && subject !== "languages" && subject !== "history" ? -1 : 1;
  const art: Record<Subject | "none", ReactNode> = {
    maths: <>
      <g className="art-spin-slow" style={{ transformOrigin: "200px 100px" }}>
        <circle {...line} cx={175} cy={100} r={50} opacity={0.7} />
        <circle {...line} cx={225} cy={100} r={50} opacity={0.7} />
      </g>
      <path {...line} className="art-draw" pathLength={1} d="M175 100 L200 56.7 L225 100 Z" stroke={P} strokeWidth={1.6} />
      <path {...line} d="M175 100 H225" />
      <path {...line} className="art-draw" pathLength={1} opacity={0.55} d="M40 170 A 60 60 0 0 1 100 110 A 37 37 0 0 1 137 147 A 23 23 0 0 1 114 170 A 14 14 0 0 1 100 156" />
      <circle cx={200} cy={56.7} r={3} fill={P} />
    </>,
    science: <>
      <g style={{ transformOrigin: "200px 100px", transform: "scale(1, 0.42)" }}>
        {[38, 66, 100, 140].map((r) => <circle key={r} {...line} cx={200} cy={100} r={r} opacity={0.55} />)}
        <g className="art-orbit" style={{ transformOrigin: "200px 100px", ["--dur" as string]: "7s" }}><circle cx={238} cy={100} r={4} fill={P} /></g>
        <g className="art-orbit" style={{ transformOrigin: "200px 100px", ["--dur" as string]: "13s" }}><circle cx={134} cy={100} r={6} fill={V} /></g>
        <g className="art-orbit" style={{ transformOrigin: "200px 100px", ["--dur" as string]: "24s" }}><circle cx={200} cy={240} r={9} fill={Y} /></g>
      </g>
      <circle cx={200} cy={100} r={11} fill={Y} opacity={0.9} />
    </>,
    computing: <>
      {[[90, 60, 160, 40], [90, 60, 160, 100], [90, 140, 160, 100], [90, 140, 160, 160], [160, 40, 240, 70], [160, 100, 240, 70], [160, 100, 240, 130], [160, 160, 240, 130], [240, 70, 310, 100], [240, 130, 310, 100]].map(([a, b, c, d], i) => (
        <g key={i}>
          <path {...line} d={`M${a} ${b} L${c} ${d}`} opacity={0.45} />
          <path {...line} className="art-pulse" pathLength={1} d={`M${a} ${b} L${c} ${d}`} stroke={P} strokeWidth={2} style={{ animationDelay: `${(i % 5) * 0.28}s` }} />
        </g>
      ))}
      {[[90, 60], [90, 140], [160, 40], [160, 100], [160, 160], [240, 70], [240, 130], [310, 100]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r={4.5} fill={P} />)}
    </>,
    languages: <>
      {[["字", 92, 120, 74], ["α", 196, 96, 64], ["ج", 290, 132, 60], ["Ж", 250, 62, 34], ["Ω", 150, 168, 30]].map(([g, x, y, s], i) => (
        <text key={i} x={x} y={y} fontSize={s} textAnchor="middle" className="art-float font-display" fill={i < 3 ? B : G} opacity={i < 3 ? 0.92 : 0.65}
          style={{ animationDelay: `${i * 0.5}s` }}>{g}</text>
      ))}
    </>,
    history: <>
      <g className="art-spin" style={{ transformOrigin: "200px 210px" }}>
        <circle {...line} cx={200} cy={210} r={150} opacity={0.6} />
        {Array.from({ length: 72 }, (_, i) => {
          const a = (i / 72) * Math.PI * 2, r1 = 150, r2 = i % 6 === 0 ? 162 : 155;
          return <path key={i} {...line} opacity={0.6} d={`M${f(200 + Math.cos(a) * r1)} ${f(210 + Math.sin(a) * r1)} L${f(200 + Math.cos(a) * r2)} ${f(210 + Math.sin(a) * r2)}`} />;
        })}
        {[["1440", -1.95], ["1687", -1.45], ["1859", -1.0], ["300 BC", -2.45]].map(([y, a]) => (
          <text key={y} x={f(200 + Math.cos(+a) * 182)} y={f(210 + Math.sin(+a) * 182)} fontSize={15} textAnchor="middle" fill={P} className="font-display">{y}</text>
        ))}
      </g>
    </>,
    // A course with no subject: one of three small constellations, so neighbouring covers differ.
    none: (() => {
      const sky = NONE_SKIES[seed % NONE_SKIES.length];
      return <>
        {sky.stars.map(([x, y, r], i) => (
          <g key={i} className="art-twinkle" style={{ animationDelay: `${i * 0.4}s`, transformOrigin: `${x}px ${y}px` }}>
            <path d={starPath(x, y, r)} fill={i % 2 ? Y : P} />
          </g>
        ))}
        <path {...line} opacity={0.35} d={sky.path} />
      </>;
    })(),
  };
  return (
    <svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" aria-hidden className={cx("block", className)} style={{ transform: flip < 0 ? "scaleX(-1)" : undefined }}>
      {art[subject ?? "none"]}
    </svg>
  );
}

const NONE_SKIES = [
  { stars: [[80, 50, 6], [150, 120, 9], [240, 60, 7], [300, 140, 5], [200, 170, 4]], path: "M80 50 L150 120 L240 60 L300 140 M150 120 L200 170" },
  { stars: [[70, 130, 6], [135, 62, 8], [200, 112, 6], [268, 48, 9], [330, 122, 5]], path: "M70 130 L135 62 L200 112 L268 48 L330 122" },
  { stars: [[62, 72, 5], [122, 92, 6], [182, 80, 7], [236, 112, 6], [246, 166, 8], [326, 172, 6], [330, 118, 5]], path: "M62 72 L122 92 L182 80 L236 112 L246 166 L326 172 L330 118 L236 112" },
];

/** Two decimals: the server's and the browser's trigonometry can differ in the last digits, and the markup must match. */
const f = (n: number) => n.toFixed(2);

function starPath(x: number, y: number, r: number) {
  const p: string[] = [];
  for (let i = 0; i < 16; i++) {
    const rr = i % 2 ? r * 0.42 : r, a = (i * Math.PI) / 8 - Math.PI / 2;
    p.push(`${(x + Math.cos(a) * rr).toFixed(1)} ${(y + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${p.join(" L")} Z`;
}

/** A subject's cover: its art on a plate of deeper paper. Put it inside an element with the `group` class to bring it alive on hover. */
export function Cover({ subject, className, seed }: { subject: Subject | null; className?: string; seed?: number }) {
  return (
    <span className={cx("plate grain relative block overflow-hidden", className)}>
      <SubjectArt subject={subject} seed={seed} className="absolute inset-0 h-full w-full" />
    </span>
  );
}
