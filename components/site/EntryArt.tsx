// A drawing for each course in the library, of what that course is about, in the same navy line and Byrne colours on
// paper as the subject art. One part of each moves when the course is pointed at (outside.css, "art-*"). A course with no drawing here gets its
// subject's art.
import type { ReactNode } from "react";
import type { Subject } from "@/lib/catalog";
import { SubjectArt } from "./Pictures";

/** Construction's colourway (app/globals.css): navy lines, yellow fills, blue for what stands out, red for the moving mark. */
const G = "var(--color-navy)";
const Y = "var(--color-byrne-yellow)";
const P = "var(--color-byrne-blue)";
const V = "var(--color-byrne-red)";
const L = { fill: "none", stroke: G, strokeWidth: 1.3, strokeLinecap: "round", strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" } as const;
/** Two decimals, so the server's markup and the browser's match. */
const f = (n: number) => n.toFixed(2);
const polar = (cx: number, cy: number, r: number, a: number) => `${f(cx + Math.cos(a) * r)} ${f(cy + Math.sin(a) * r)}`;
const serif = { fontFamily: "var(--font-display)" } as const;

function sector(cx: number, cy: number, r: number, a0: number, a1: number) {
  return `M${cx} ${cy} L${polar(cx, cy, r, a0)} A${r} ${r} 0 0 1 ${polar(cx, cy, r, a1)} Z`;
}

const DRAWINGS: Record<string, ReactNode> = {
  // Three eighths of a round, and where 3/8 sits between 0 and 1.
  fractions: <>
    {Array.from({ length: 8 }, (_, i) => {
      const a0 = -Math.PI / 2 + (i * Math.PI) / 4, a1 = a0 + Math.PI / 4;
      return <path key={i} {...L} d={sector(150, 92, 58, a0, a1)} fill={i < 3 ? Y : "none"} fillOpacity={i < 3 ? 0.28 : 0} opacity={i < 3 ? 1 : 0.6} />;
    })}
    <path {...L} d="M228 150 H332" opacity={0.7} />
    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => <path key={i} {...L} d={`M${228 + i * 13} ${i % 4 ? 146 : 142} V${i % 4 ? 154 : 158}`} opacity={0.7} />)}
    <text x={228} y={176} fontSize={14} fill={P} textAnchor="middle" style={serif}>0</text>
    <text x={332} y={176} fontSize={14} fill={P} textAnchor="middle" style={serif}>1</text>
    <g className="art-float"><path d="M267 136 l-5 -8 h10 Z" fill={V} /><text x={267} y={120} fontSize={16} fill={P} textAnchor="middle" style={serif}>3/8</text></g>
    <path {...L} className="art-draw" pathLength={1} d="M210 92 C 240 92, 255 110, 262 128" strokeDasharray="1" opacity={0.6} />
  </>,

  // A curve, and the slope of it at one point: the tangent with its rise and run.
  derivatives: <>
    <path {...L} d="M60 165 H345 M70 175 V22" opacity={0.35} />
    <path {...L} className="art-draw" pathLength={1} d="M70 150 C 120 150, 140 40, 200 52 S 280 150, 340 120" stroke={P} strokeWidth={1.6} />
    <path {...L} d="M128 120 L268 46" />
    <path {...L} d="M172 97 H222 V71" strokeDasharray="3 4" opacity={0.8} />
    <text x={197} y={113} fontSize={13} fill={P} textAnchor="middle" style={serif} fontStyle="italic">run</text>
    <text x={232} y={88} fontSize={13} fill={P} style={serif} fontStyle="italic">rise</text>
    <g className="art-twinkle" style={{ transformOrigin: "172px 97px" }}><circle cx={172} cy={97} r={5} fill={V} /></g>
  </>,

  // Two dice, and how often each total comes up: seven most, two and twelve least.
  chance: <>
    {[1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1].map((h, i) => (
      <rect key={i} {...L} x={176 + i * 15} y={168 - h * 20} width={11} height={h * 20} rx={1.5} fill={i === 5 ? Y : "none"} fillOpacity={0.3} opacity={i === 5 ? 1 : 0.65} />
    ))}
    <text x={258} y={186} fontSize={12} fill={P} textAnchor="middle" style={serif}>7</text>
    <g className="art-float"><g transform="rotate(-12 100 78)">
      <rect {...L} x={72} y={50} width={56} height={56} rx={9} stroke={P} />
      {[[86, 64], [114, 92], [100, 78]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={4} fill={P} />)}
    </g></g>
    <g transform="rotate(14 118 140)">
      <rect {...L} x={94} y={116} width={48} height={48} rx={8} />
      {[[106, 128], [130, 128], [106, 152], [130, 152]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={3.5} fill={G} />)}
    </g>
  </>,

  // The Earth with its two bulges of sea, one toward the Moon and one away, and the Moon going round.
  tides: <>
    <ellipse {...L} cx={200} cy={100} rx={62} ry={44} fill={Y} fillOpacity={0.12} stroke={P} />
    <circle {...L} cx={200} cy={100} r={38} fill="var(--color-paper-deep)" />
    <path {...L} d="M172 82 q10 -8 22 -2 t18 4 M180 112 q14 6 30 -4" opacity={0.7} />
    <circle {...L} cx={200} cy={100} r={92} strokeDasharray="2 6" opacity={0.5} />
    <g className="art-orbit" style={{ transformOrigin: "200px 100px", ["--dur" as string]: "16s" }}>
      <circle cx={292} cy={100} r={9} fill={P} />
    </g>
    {[-1, 0, 1].map((k) => <path key={k} {...L} d={`M62 ${100 + k * 22} H96`} opacity={0.5} />)}
    <circle cx={50} cy={100} r={11} fill={Y} opacity={0.9} />
  </>,

  // A cell: its membrane, the nucleus with its nucleolus, and mitochondria.
  cells: <>
    <path {...L} d="M80 100 C 80 40, 170 22, 230 30 S 330 60, 326 108 S 270 178, 190 174 S 80 160, 80 100 Z" stroke={P} strokeWidth={1.6} />
    <path {...L} d="M88 100 C 88 48, 170 32, 230 38 S 318 64, 316 108 S 266 168, 190 166 S 88 152, 88 100 Z" opacity={0.4} />
    <g className="art-spin-slow" style={{ transformOrigin: "190px 98px" }}>
      <circle {...L} cx={190} cy={98} r={34} fill={Y} fillOpacity={0.12} />
      <circle cx={202} cy={90} r={9} fill={Y} opacity={0.8} />
      <path {...L} d="M168 104 q8 -10 16 0 t16 0" opacity={0.6} />
    </g>
    {[[118, 70, -20], [268, 132, 18], [262, 66, 30]].map(([x, y, r], i) => (
      <g key={i} className="art-float" style={{ animationDelay: `${i * -1.4}s` }} transform={`rotate(${r} ${x} ${y})`}>
        <rect {...L} x={x - 20} y={y - 9} width={40} height={18} rx={9} />
        <path {...L} d={`M${x - 13} ${y} l5 -5 l5 9 l5 -9 l5 9 l5 -5`} opacity={0.7} />
      </g>
    ))}
    <path {...L} d="M128 132 q12 -8 24 0 t24 0 M132 144 q12 -8 24 0 t24 0" opacity={0.55} />
  </>,

  // Sunlight comes straight in; the Earth sends heat back out, and some of it is turned back by the air.
  greenhouse: <>
    <path {...L} d="M40 190 Q 200 120, 360 190" stroke={P} strokeWidth={1.6} />
    <path {...L} d="M30 150 Q 200 60, 370 150" strokeDasharray="3 5" opacity={0.6} />
    <circle cx={70} cy={36} r={16} fill={Y} />
    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <path key={i} {...L} d={`M${polar(70, 36, 22, (i * Math.PI) / 4)} L${polar(70, 36, 30, (i * Math.PI) / 4)}`} />)}
    {[0, 1].map((k) => <path key={k} {...L} d={`M${100 + k * 26} ${52 + k * 6} L${168 + k * 26} ${148 - k * 4}`} />)}
    {[0, 1, 2].map((k) => (
      <path key={k} {...L} className="art-pulse" pathLength={1} style={{ animationDelay: `${k * 0.7}s` }} stroke={V}
        d={`M${222 + k * 34} 150 q6 -8 0 -16 t0 -16 t0 -16 t0 -16 q8 10 16 20 t16 18`} />
    ))}
    {[0, 1, 2].map((k) => <path key={k} {...L} d={`M${222 + k * 34} 150 q6 -8 0 -16 t0 -16 t0 -16 t0 -16`} opacity={0.35} />)}
  </>,

  // What the robot sees becomes tokens, and the tokens become the arm's next move.
  vlas: <>
    <rect {...L} x={64} y={52} width={76} height={58} rx={4} stroke={P} />
    <path {...L} d="M70 102 L92 78 L106 92 L118 80 L134 102" opacity={0.8} />
    <circle cx={122} cy={66} r={5} fill={Y} />
    {Array.from({ length: 8 }, (_, i) => (
      <rect key={i} {...L} x={160 + (i % 4) * 15} y={64 + Math.floor(i / 4) * 15} width={11} height={11} rx={2} fill={i === 2 || i === 5 ? Y : "none"} fillOpacity={0.5} opacity={0.85} />
    ))}
    <path {...L} d="M146 81 H154 M226 81 H236" opacity={0.6} />
    <path {...L} d="M252 170 H322 M287 170 V150" stroke={P} />
    <circle cx={287} cy={150} r={4} fill={G} />
    <g className="art-float" style={{ animationDuration: "5.5s" }}>
      <path {...L} d="M287 150 L262 106 L300 70" stroke={P} strokeWidth={1.6} />
      <circle cx={262} cy={106} r={4} fill={G} />
      <path {...L} d="M300 70 l10 -4 M300 70 l4 10" />
    </g>
  </>,

  // Two voices on one stretch of time: hers above, his below, and the moment in the middle where both of them talk.
  "full-duplex": <>
    <rect {...L} x={168} y={44} width={62} height={112} rx={6} strokeDasharray="3 5" fill={Y} fillOpacity={0.22} opacity={0.8} />
    <path {...L} d="M56 74 H344 M56 126 H344" opacity={0.35} />
    {[10, 22, 30, 18, 26, 34, 20, 28, 16, 24, 12].map((h, i) => <path key={i} {...L} d={`M${72 + i * 15} ${74 - h / 2} V${74 + h / 2}`} stroke={P} strokeWidth={3} />)}
    <g className="art-pulse">{[12, 24, 16, 30, 22, 34, 18, 28, 20, 26, 14].map((h, i) => <path key={i} {...L} d={`M${176 + i * 15} ${126 - h / 2} V${126 + h / 2}`} stroke={V} strokeWidth={3} />)}</g>
  </>,

  // Learning as going downhill on the error: the valley's contours and the steps taken down it.
  "neural-networks": <>
    {[0, 1, 2, 3, 4].map((k) => <ellipse key={k} {...L} cx={232} cy={104} rx={30 + k * 28} ry={14 + k * 15} transform="rotate(-14 232 104)" opacity={0.25 + k * 0.1} />)}
    <path {...L} className="art-draw" pathLength={1} d="M100 54 L156 92 L178 62 L208 98 L216 84 L230 104" stroke={V} strokeWidth={1.6} />
    {[[100, 54], [156, 92], [178, 62], [208, 98], [216, 84]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={3.5} fill={P} />)}
    <g className="art-twinkle" style={{ transformOrigin: "232px 104px" }}><circle cx={232} cy={104} r={5} fill={Y} /></g>
  </>,

  // A square inside a square inside a square: the same step, smaller each time.
  recursion: <>
    <g className="art-spin-slow" style={{ transformOrigin: "200px 100px" }}>
      {Array.from({ length: 9 }, (_, i) => {
        const s = 150 * Math.pow(0.82, i);
        return <rect key={i} {...L} x={200 - s / 2} y={100 - s / 2} width={s} height={s} transform={`rotate(${i * 9} 200 100)`} opacity={1 - i * 0.07} stroke={i === 0 ? P : G} />;
      })}
    </g>
    <circle cx={200} cy={100} r={3} fill={V} />
  </>,

  // A story's background goes on (era: was, kept being) while one thing happens at a point (fue: happened, once).
  "spanish-past": <>
    <path {...L} className="art-draw" pathLength={1} d="M50 120 q15 -12 30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0 t30 0" stroke={P} strokeWidth={1.6} />
    <text x={116} y={92} fontSize={30} fill={P} style={serif} fontStyle="italic">era</text>
    <path {...L} d="M262 54 V146" stroke={V} strokeWidth={1.8} />
    <circle cx={262} cy={120} r={6} fill={V} />
    <text x={276} y={72} fontSize={30} fill={P} style={serif} fontStyle="italic">fue</text>
    <text x={330} y={176} fontSize={44} fill={G} opacity={0.35} style={serif}>ñ</text>
  </>,

  // 字 split into its two parts: the roof that hints at the meaning and the child that hints at the sound.
  characters: <>
    <text x={152} y={150} fontSize={116} fill={P} textAnchor="middle" style={serif}>字</text>
    <path {...L} className="art-draw" pathLength={1} d="M86 74 H218" strokeDasharray="1" stroke={V} />
    <path {...L} d="M232 40 q12 0 12 16 q0 16 -12 16 M232 80 q12 0 12 30 q0 30 -12 30" opacity={0.8} />
    <text x={256} y={62} fontSize={15} fill={P} style={serif} fontStyle="italic">meaning</text>
    <text x={256} y={116} fontSize={15} fill={P} style={serif} fontStyle="italic">sound</text>
    <text x={330} y={172} fontSize={34} fill={G} opacity={0.4} textAnchor="middle" style={serif}>文</text>
  </>,

  // A tray of type and the page it prints, its lines coming off the press.
  "printing-press": <>
    {Array.from({ length: 15 }, (_, i) => {
      const x = 66 + (i % 5) * 24, y = 52 + Math.floor(i / 5) * 32;
      return <rect key={i} {...L} x={x} y={y} width={20} height={28} rx={2} opacity={0.75} />;
    })}
    {["A", "e", "s"].map((c, i) => <text key={c} x={76 + [0, 2, 4][i] * 24} y={[72, 104, 136][i]} fontSize={18} fill={P} textAnchor="middle" style={serif} transform={`scale(-1 1) translate(${-2 * (76 + [0, 2, 4][i] * 24)} 0)`}>{c}</text>)}
    <rect {...L} x={226} y={34} width={98} height={132} rx={3} stroke={P} />
    {Array.from({ length: 9 }, (_, i) => (
      <path key={i} {...L} className="art-draw" pathLength={1} style={{ animationDelay: `${-1.8 + i * 0.15}s` }} d={`M240 ${54 + i * 12} H${i % 4 === 3 ? 288 : 310}`} opacity={0.75} />
    ))}
    <path {...L} d="M196 100 H214 M208 94 l6 6 -6 6" opacity={0.7} />
  </>,

  // An arch of the Republic, with a crack running through it.
  "roman-republic": <>
    <path {...L} d="M110 176 V96 A90 90 0 0 1 290 96 V176" stroke={P} strokeWidth={1.6} />
    <path {...L} d="M150 176 V100 A50 50 0 0 1 250 100 V176" />
    <path {...L} d="M96 176 H304 M100 60 H300" opacity={0.6} />
    <text x={200} y={46} fontSize={20} fill={P} textAnchor="middle" letterSpacing={6} style={serif}>SPQR</text>
    {[-2, -1, 1, 2].map((k) => <path key={k} {...L} d={`M${200 + k * 46} 66 V${k === -2 || k === 2 ? 92 : 80}`} opacity={0.35} />)}
    <path {...L} className="art-draw" pathLength={1} d="M214 52 L206 72 L218 86 L204 104 L212 120" stroke={V} strokeWidth={1.6} />
  </>,
};

export const hasDrawing = (slug: string | null | undefined) => !!slug && slug in DRAWINGS;

/** The course's own drawing when there is one, otherwise its subject's art. */
export function EntryArt({ slug, subject, seed = 0, className }: { slug: string | null; subject: Subject | null; seed?: number; className?: string }) {
  if (!slug || !(slug in DRAWINGS)) return <SubjectArt subject={subject} seed={seed} className={className} />;
  return (
    <svg viewBox="30 10 340 180" preserveAspectRatio="xMidYMid meet" aria-hidden className={className}>
      {DRAWINGS[slug]}
    </svg>
  );
}
