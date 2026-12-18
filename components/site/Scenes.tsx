"use client";
// The four small scenes beside "Meet the instructor": a slide with him on it, made of the app's own parts (his body, his
// bubble and its words, the step squares) with sample words and no model. Each plays while it's on screen and loops slowly.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Dots } from "@/components/guide/Listening";
import { Mascot } from "@/components/guide/Mascot";
import { StepView, Way } from "@/components/guide/StepView";
import "@/components/guide/guide.css";
import type { Face } from "@/lib/types";
import { copy } from "@/lib/copy";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const w = copy.landing.scene;
const none = () => {};

/** Counts up once every `ms` while the scene is on screen, and stops where it is while it's not. */
function useTicks(ms: number): [RefObject<HTMLDivElement | null>, number, boolean] {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    const t = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [seen, ms]);
  return [ref, tick, seen];
}

type Spot = { x: number; y: number; w: number; h: number };
/** Where each of the lines is inside the scene, measured, so he can go to the end of one. */
function useSpots(root: RefObject<HTMLElement | null>, count: number) {
  const lines = useRef<(HTMLElement | null)[]>([]);
  const [spots, setSpots] = useState<Spot[]>([]);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const o = el.getBoundingClientRect();
      setSpots(lines.current.slice(0, count).map((l) => {
        const r = l?.getBoundingClientRect();
        return r ? { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height } : { x: 0, y: 0, w: 0, h: 0 };
      }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [root, count]);
  return { lines, spots };
}

const SIZE = 40;
/** Him, with his tip on a point. He glides there as he does on a slide. */
function Him({ at, face, speaking, sentence }: { at: { x: number; y: number } | null; face: Face; speaking?: boolean; sentence?: number }) {
  return (
    <span aria-hidden className="absolute z-20 transition-[left,top,opacity] duration-700 ease-in-out"
      style={{ left: (at?.x ?? 0) - SIZE / 16, top: (at?.y ?? 0) - SIZE / 16, opacity: at ? 1 : 0 }}>
      <Mascot face={face} speaking={speaking} sentence={sentence} size={SIZE} />
    </span>
  );
}

/** His bubble, as on the slide: a white box with an edge in the colour of what he's saying. */
function Bubble({ children, tone = "lesson", className, style, aside }: { children: ReactNode; tone?: "lesson" | "answer" | "you"; className?: string; style?: CSSProperties; aside?: boolean }) {
  const edge = { lesson: "border-companion", answer: "border-answer", you: "border-line" }[tone];
  return <div data-aside={aside || undefined} className={cx("absolute z-10 rounded-card border-2 bg-card text-[15px] text-ink shadow-card", aside && "guide", edge, className)} style={style}>{children}</div>;
}

/** A teacher's slide, small: a title and three lines. */
function MiniSlide({ lines, children, className }: { lines: RefObject<(HTMLElement | null)[]>; children?: ReactNode; className?: string }) {
  return (
    <div className={cx("absolute rounded-[8px] border-[1.5px] border-ink/20 bg-card px-[6%] pt-[5%] shadow-[0_2px_0_rgb(29_35_80/0.12)]", className)}>
      <p className="text-[19px] font-semibold leading-tight">{w.slide}</p>
      <ul className="mt-4 grid gap-2.5 text-[14px] leading-snug">
        {w.lines.map((l, i) => (
          <li key={l} className="flex gap-2"><span aria-hidden className="mt-[0.5em] size-1.5 shrink-0 rounded-full bg-ink/60" />
            <span ref={(el) => { lines.current[i] = el; }}>{l}</span>
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}

const frame = "guide scene relative w-full max-w-[34rem] overflow-hidden rounded-[14px] border-2 border-ink bg-ground";
const tall = "h-[22rem] sm:h-[24rem]";
/** The scenes with more in them get more room on a phone, where their lines wrap. */
const taller = "h-[27rem] sm:h-[24rem]";
const dotsBg = "paper absolute inset-0 bg-transparent";

/** A ring or a line under the words, drawn as he arrives. */
function Mark({ spot, kind, tone = "companion" }: { spot: Spot | undefined; kind: "ring" | "underline" | "box"; tone?: "companion" | "you" }) {
  if (!spot || !spot.w) return null;
  const stroke = tone === "you" ? "var(--color-you)" : "var(--color-companion)";
  const pad = kind === "underline" ? 0 : 5;
  const box = { x: spot.x - pad, y: spot.y - pad, w: spot.w + pad * 2, h: spot.h + pad * 2 };
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible">
      {kind === "underline"
        ? <path d={`M${box.x} ${box.y + box.h + 3}H${box.x + box.w}`} pathLength={1} className="site-draw" fill="none" stroke={stroke} strokeWidth={3.5} strokeLinecap="round" />
        : <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={6} pathLength={1} className={kind === "ring" ? "site-draw" : "site-fade"}
          fill={kind === "box" ? "rgb(255 204 62 / 0.18)" : "none"} stroke={stroke} strokeWidth={kind === "box" ? 2.5 : 3.5} />}
    </svg>
  );
}

const endOf = (s: Spot | undefined) => (s && s.w ? { x: s.x + s.w + 8, y: s.y + s.h / 2 } : null);

/* ---------- 1. He takes you through each slide ---------- */

export function TeachScene({ className }: { className?: string }) {
  const [ref, tick] = useTicks(3400);
  const { lines, spots } = useSpots(ref, 3);
  const at = tick % 3;
  const kind = at === 1 ? "ring" : "underline";
  return (
    <div ref={ref} data-play className={cx(frame, tall, className)}>
      <span aria-hidden className={dotsBg} />
      <MiniSlide lines={lines} className="left-5 right-10 top-5 h-[62%]" />
      <Mark key={`m${tick}`} spot={spots[at]} kind={kind} />
      <Him at={endOf(spots[at])} face={at === 2 ? "curious" : "attentive"} speaking sentence={tick} />
      <Bubble className="bottom-4 right-4 w-[min(19rem,80%)]">
        <StepView key={tick} say={w.steps[at]} step={null} reply={null} isAsking={false} act={null} />
        <Way at={at} steps={3} isWriting={false} canBack={at > 0} onBack={none} onNext={none} />
      </Bubble>
    </div>
  );
}

/* ---------- 2. Stop him whenever you like ---------- */

/** Each loop asks the same question another way: typed, said, pointed at, or by dropping him on the words. */
export function AskScene({ className }: { className?: string }) {
  const [ref, tick] = useTicks(2300);
  const { lines, spots } = useSpots(ref, 3);
  const phase = tick % 4;
  const way = Math.floor(tick / 4) % 4;
  const target = spots[1];
  // Pointing marks the words at once; dropping him marks them where he lands.
  const pointed = way === 2 || (way === 3 && phase >= 1);
  // Where he was when you stopped him: at the first line.
  const rest = endOf(spots[0]);
  const him = way === 3 ? (phase === 0 ? rest : endOf(target)) : phase >= 2 ? endOf(target) : rest;
  return (
    <div ref={ref} data-play className={cx(frame, taller, className)}>
      <span aria-hidden className={dotsBg} />
      <MiniSlide lines={lines} className="left-5 right-10 top-[5.5rem] h-[56%] sm:top-14" />
      <ul aria-hidden className="absolute left-5 right-5 top-3.5 z-20 flex flex-wrap gap-1.5 sm:right-10">
        {w.ways.map((name, i) => (
          <li key={name} className={cx("rounded-full border-[1.5px] px-2.5 py-0.5 text-[13px] font-semibold transition-colors duration-300",
            i === way ? "border-ink bg-you" : "border-ink/20 bg-card text-ink-dim")}>{name}</li>
        ))}
      </ul>
      {pointed && <Mark key={`p${way}`} spot={target} kind="box" tone="you" />}
      <Him at={him} face={phase === 2 ? "thinking" : phase === 3 ? "pleased" : "attentive"} speaking={phase === 3} sentence={tick} />
      {phase >= 1 && (
        <Bubble tone="you" className="bottom-4 left-5 w-[min(15rem,62%)] px-3.5 py-2.5 site-fade">
          <p className="font-medium">{w.question}{phase === 2 && <Dots />}</p>
        </Bubble>
      )}
      {phase === 0 && way === 0 && (
        <Bubble tone="you" className="bottom-4 left-5 w-[min(15rem,62%)] px-3.5 py-2.5">
          <span className="site-type font-medium" style={{ "--chars": w.question.length, "--type": "1.4s" } as CSSProperties}>{w.question}</span>
        </Bubble>
      )}
      {phase === 0 && way === 1 && (
        <Bubble tone="you" className="bottom-4 left-5 flex items-center gap-2.5 px-3.5 py-2.5">
          <kbd className="keycap bg-you">V</kbd>
          <span aria-hidden className="site-wave flex h-5 items-center gap-1">{[0, 1, 2].map((i) => <span key={i} className="h-5 w-1.5 rounded-full bg-ink" />)}</span>
          <span className="text-[14px] text-ink-dim">{w.listening}</span>
        </Bubble>
      )}
      {phase === 3 && (
        <Bubble tone="answer" className="bottom-4 right-4 w-[min(17rem,70%)] site-fade" aside>
          <StepView say={w.answer} step={null} reply={null} isAsking={false} act={null} />
          <div className="h-3" />
        </Bubble>
      )}
    </div>
  );
}

/* ---------- 3. He makes new slides, quizzes and games ---------- */

const FALL = [1, 0.25, 0.0625, 0.0156, 0.0039];
const BIN_OF = [0, 1, 1];

export function MakeScene({ className }: { className?: string }) {
  const [ref, tick] = useTicks(1700);
  const placed = Math.min(3, tick % 5);
  return (
    <div ref={ref} data-play className={cx(frame, taller, className)}>
      <span aria-hidden className={dotsBg} />
      {/* The slide he made: green, with its label under the one it came from. */}
      <div className="absolute left-5 top-5 w-[56%] rounded-[8px] border-[1.5px] border-ink/20 bg-card p-4 shadow-[0_2px_0_rgb(29_35_80/0.12)]">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-slide px-2 py-0.5 text-[13px] font-semibold">{w.madeLabel}</span>
        <p className="mt-2 text-[15px] font-semibold leading-tight">{w.made}</p>
        <div aria-hidden className="mt-3 flex h-[4.5rem] items-end gap-2 border-b-[1.5px] border-l-[1.5px] border-ink/40 pl-2">
          {FALL.map((v, i) => (
            <span key={v} className="flex flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[10px] text-ink-dim">{i === 0 ? "1" : v.toFixed(i < 2 ? 2 : 3).replace(/^0/, "")}</span>
              <span className="w-full rounded-t-[3px] bg-ink/75" style={{ height: `${Math.max(2, v * 46)}px` }} />
            </span>
          ))}
        </div>
      </div>
      <span className="absolute left-[56%] top-9 -ml-2"><Mascot face="pleased" size={36} /></span>
      {/* A game made from the same idea. */}
      <div className="absolute bottom-4 right-4 w-[60%] rounded-[8px] border-2 border-ink bg-card p-3.5">
        <p className="text-[14px] font-semibold leading-snug">{w.game}</p>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {w.bins.map((b, bi) => (
            <div key={b} className="min-h-[4.6rem] rounded-md border-[1.5px] border-dashed border-ink/35 bg-soft p-1.5">
              <p className="text-[12px] font-medium text-ink-dim">{b}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {w.cards.map((c, ci) => ci < placed && BIN_OF[ci] === bi && (
                  <span key={c} className="site-fade rounded-[5px] border-[1.5px] border-ink bg-card px-1.5 py-0.5 text-[12px] font-semibold">{c}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex min-h-7 flex-wrap gap-1">
          {w.cards.map((c, ci) => ci >= placed && (
            <span key={c} className={cx("rounded-[5px] border-[1.5px] border-ink bg-card px-1.5 py-0.5 text-[12px] font-semibold", ci === placed && "bg-you")}>{c}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- 4. Tell him how you like to learn ---------- */

export function WishScene({ className }: { className?: string }) {
  const [ref, tick] = useTicks(2600);
  const phase = tick % 4;
  return (
    <div ref={ref} data-play className={cx(frame, tall, className)}>
      <span aria-hidden className={dotsBg} />
      <div className="absolute left-5 right-5 top-5 rounded-[10px] border-[1.5px] border-ink/20 bg-card p-4">
        <p className="text-[15px] font-semibold">{w.wishLabel}</p>
        <p className="mt-2.5 min-h-[4.5rem] rounded-md border-2 border-ink/25 bg-card px-3 py-2 text-[15px] leading-snug">
          {phase === 0
            ? <span key={tick} className="site-words">{w.wish}</span>
            : w.wish}
        </p>
      </div>
      <span className="absolute left-7 top-[52%]"><Mascot face={phase >= 1 ? "pleased" : "attentive"} speaking={phase === 1} sentence={tick} size={40} /></span>
      {phase >= 1 && (
        <Bubble className="left-20 right-5 top-[52%] px-3.5 py-2.5 site-fade">
          <p>{w.reply}</p>
        </Bubble>
      )}
      {phase >= 2 && (
        <p className="site-fade absolute bottom-5 left-5 right-5 flex items-center gap-2 rounded-md bg-ink px-3 py-2 text-[14px] font-medium text-card">
          <svg aria-hidden viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 10.5 L8.5 15 L16 5.5" /></svg>
          {w.remembered}
        </p>
      )}
    </div>
  );
}

/* ---------- Bringing your own slides ---------- */

/** Sets data-play while it's on screen, so the CSS animations inside run only then (site.css). */
export function Play({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} data-play={seen || undefined} className={cx("scene", className)}>{children}</div>;
}

/** Two files drop into the box, and their slides fill in one after another as they're read. */
export function ImportScene({ className }: { className?: string }) {
  const files = copy.landing.import.files;
  return (
    <Play className={cx("relative overflow-hidden rounded-[14px] border-2 border-ink bg-card p-5 sm:p-7", className)}>
      <span aria-hidden className="paper absolute inset-0 bg-transparent opacity-70" />
      <div aria-hidden className="relative grid min-h-36 place-items-center rounded-[10px] border-2 border-dashed border-ink/40 bg-card/80 p-4">
        <div className="flex flex-wrap justify-center gap-3">
          {files.map((f, i) => (
            <span key={f} className="site-drop flex items-center gap-2 rounded-md border-2 border-ink bg-card px-3 py-2 text-[14px] font-semibold" style={{ animationDelay: `${i * 260}ms` }}>
              <svg viewBox="0 0 20 24" width="16" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M2 2 H13 L18 7 V22 H2 Z M13 2 V7 H18" /></svg>
              {f}
            </span>
          ))}
        </div>
      </div>
      <ul aria-hidden className="relative mt-5 grid grid-cols-4 gap-2.5 sm:grid-cols-6">
        {Array.from({ length: 12 }, (_, i) => (
          <li key={i} className={cx("grid gap-1", i >= 8 && "hidden sm:grid")} style={{ "--i": i } as CSSProperties}>
            <span className="site-fill block aspect-video rounded-[4px] border-[1.5px] border-ink/50" />
            <span className="h-1 overflow-hidden rounded-full bg-ink/10"><span className="site-bar block h-full rounded-full bg-slide" /></span>
          </li>
        ))}
      </ul>
    </Play>
  );
}
