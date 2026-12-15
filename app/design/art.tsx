// Flat vector pieces. One colour per kind of result, the same everywhere.
export type Kind = "text" | "slide" | "motion";

export function KindIcon({ kind, size = 20 }: { kind: Kind; size?: number }) {
  const s = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden {...s}>
      {kind === "text" && <path d="M4 7h16M4 12h16M4 17h9" />}
      {kind === "slide" && <><rect x="3" y="5" width="18" height="13" rx="3" /><path d="M8 10h8M8 14h4" /></>}
      {kind === "motion" && <><circle cx="15" cy="12" r="6" /><path d="M2 9h4M3 12h3M2 15h4" /></>}
    </svg>
  );
}

export const Leaf = ({ size = 18, turn = 0, tone = "leaf" }: { size?: number; turn?: number; tone?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden style={{ transform: `rotate(${turn}deg)` }}>
    <path d="M12 23C3 17 3 7 12 1c9 6 9 16 0 22Z" fill={`var(--${tone})`} />
    <path d="M12 22V9" stroke="var(--ink)" strokeOpacity=".35" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export type Mood = "idle" | "thinking" | "happy" | "oops";
/** The companion grows a leaf for each slide the student has asked for, up to five. */
export function Sprout({ mood = "idle", leaves = 2, size = 88 }: { mood?: Mood; leaves?: number; size?: number }) {
  const turns = [-38, 38, -72, 72, 0].slice(0, Math.max(1, Math.min(5, leaves)));
  return (
    <svg className={`sprout ${mood}`} width={size} height={size * 1.15} viewBox="0 0 100 115" role="img" aria-label="Study companion">
      <g className="crown">
        {turns.map((t, i) => (
          <path key={t} transform={`translate(50 46) rotate(${t})`} d="M0 0C-13-9-13-27 0-40 13-27 13-9 0 0Z" fill={i % 2 ? "var(--leaf-deep)" : "var(--leaf)"} />
        ))}
      </g>
      <path d="M50 42c24 0 38 14 38 36 0 21-15 33-38 33S12 99 12 78c0-22 14-36 38-36Z" fill="var(--grape)" />
      <path d="M22 92c6 12 17 19 28 19 23 0 38-12 38-33 0-7-1.500-13-4-18-2 24-22 38-62 32Z" fill="var(--grape-deep)" opacity=".45" />
      <g fill="var(--ink-fixed)">
        {mood === "happy"
          ? <path d="M31 76q5-7 10 0M59 76q5-7 10 0" fill="none" stroke="var(--ink-fixed)" strokeWidth="4" strokeLinecap="round" />
          : <><ellipse className="eye" cx={mood === "thinking" ? 39 : 36} cy={mood === "thinking" ? 71 : 75} rx="4" ry="5.500" /><ellipse className="eye" cx={mood === "thinking" ? 67 : 64} cy={mood === "thinking" ? 71 : 75} rx="4" ry="5.500" /></>}
      </g>
      <path d={{ idle: "M43 88q7 6 14 0", thinking: "M46 89h9", happy: "M41 86q9 13 18 0Z", oops: "M43 91q7-6 14 0" }[mood]} fill={mood === "happy" ? "var(--ink-fixed)" : "none"} stroke="var(--ink-fixed)" strokeWidth="3.500" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A course as a cutting: one dot per slide along the stem, one leaf per slide the student asked for. */
export function Plant({ slides, branches }: { slides: number; branches: number }) {
  const dots = Math.min(slides, 16);
  // Rounded, because the server and the browser can differ in the last digits of Math.sin.
  const at = (t: number) => ({ x: +(20 + t * 250).toFixed(1), y: +(128 - Math.sin(t * 2.4) * 46 - t * 30).toFixed(1) });
  const path = Array.from({ length: 41 }, (_, i) => at(i / 40)).map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join("");
  return (
    <svg viewBox="0 0 290 170" aria-hidden className="plant">
      <path d={path} stroke="var(--ink-fixed)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {Array.from({ length: branches }, (_, i) => {
        const p = at((i + 1) / (branches + 0.6));
        return <path key={i} transform={`translate(${p.x} ${p.y}) rotate(${i % 2 ? 82 : -12}) scale(${(1 + (i % 3) * 0.18).toFixed(2)})`} d="M0 0C-5-22 8-38 34-40 36-16 22 0 0 0Z" fill={i % 2 ? "var(--leaf-deep)" : "var(--leaf)"} />;
      })}
      {Array.from({ length: dots }, (_, i) => { const p = at(i / (dots - 1)); return <circle key={i} cx={p.x} cy={p.y} r={dots > 10 ? 4.5 : 6} fill="#fff" stroke="var(--ink-fixed)" strokeWidth="3" />; })}
    </svg>
  );
}

/** The ground behind the deck in the Garden and Evening looks. */
export const Scene = () => (
  <svg className="scene" viewBox="0 0 1440 260" preserveAspectRatio="none" aria-hidden>
    <path d="M0 120Q240 20 520 96T1010 70T1440 110V260H0Z" fill="var(--hill-far)" />
    <path d="M0 176Q320 96 700 160T1440 150V260H0Z" fill="var(--hill)" />
  </svg>
);
