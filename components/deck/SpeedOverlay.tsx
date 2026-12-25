"use client";
// How long the last question took, one bar per model call, with the session's numbers under it. Press S.
import { useEffect, useRef, useState } from "react";
import { copy } from "@/lib/copy";
import type { CallBar, SessionSpeed, Spread } from "@/lib/speed";
import "@/components/decor/decor.css";
import { usePanelFocus } from "./panel";
import { CloseButton, cx } from "./ui";

const REFRESH_MS = 1000;
const t = copy.speed;

/** A colour means what it means everywhere else: blue for an answer, green for a slide. Planning is neither. */
const TONE = (role: CallBar["role"]) =>
  role === "answer" ? { wait: "bg-answer/35", write: "bg-answer" } : role === "router" ? { wait: "bg-ink-dim/30", write: "bg-ink-dim" } : { wait: "bg-slide/35", write: "bg-slide" };
const nameOf = (b: CallBar) => [t.roles[b.role], b.slide].filter(Boolean).join(" ");

/** Round steps, few enough to read. */
function scale(end: number): { max: number; ticks: number[] } {
  const step = [250, 500, 1000, 2000, 5000, 10_000].find((s) => end / s <= 6) ?? 20_000;
  const max = Math.max(1, Math.ceil(end / step)) * step;
  return { max, ticks: Array.from({ length: max / step + 1 }, (_, i) => i * step) };
}

export function SpeedOverlay({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const [speed, setSpeed] = useState<SessionSpeed | null>(null);
  const panel = useRef<HTMLElement>(null);
  usePanelFocus(panel);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const now = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/speed`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<SessionSpeed>) : null)).catch(() => null);
      if (stopped) return;
      if (now) setSpeed(now);
      timer = setTimeout(look, REFRESH_MS);
    };
    void look();
    return () => { stopped = true; clearTimeout(timer); };
  }, [sessionId]);

  return (
    <aside ref={panel} tabIndex={-1} aria-label={t.title} className="quiet-focus tile absolute bottom-1 left-1 z-30 w-[min(calc(100%-8px),36rem)] p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{t.question}</h2>
          {speed?.last && <p className="truncate text-ink-dim">{speed.last.question ?? (speed.last.preset && copy.presets[speed.last.preset])}</p>}
        </div>
        <CloseButton label={t.close} onClick={onClose} className="-mr-1.5 -mt-1.5" />
      </div>
      {speed && (speed.last ? <SpeedView speed={speed} last={speed.last} /> : <p className="mt-2 text-ink-dim">{t.empty}</p>)}
    </aside>
  );
}

/** Drawn from data alone, so the UI page can show it too. */
export function SpeedView({ speed, last }: { speed: SessionSpeed; last: NonNullable<SessionSpeed["last"]> }) {
  const [pointed, setPointed] = useState<string | null>(null);
  const { bars } = last;
  const { max, ticks } = scale(Math.max(1000, last.slideShown ?? 0, last.firstSeen ?? 0, ...bars.map((b) => b.end)));
  const at = (ms: number) => `${(ms / max) * 100}%`;
  const models = [...new Set(bars.map((b) => b.model).filter(Boolean))];
  const shown = bars.find((b) => b.id === pointed);
  // When the slide is the first thing to see, one line says it.
  const marks = [
    ...(last.firstSeen !== null && last.firstSeen !== last.slideShown ? [{ name: t.firstSeen, ms: last.firstSeen }] : []),
    ...(last.slideShown !== null ? [{ name: t.slideShown, ms: last.slideShown }] : []),
  ];

  return (
    <>
      <div className="mt-3 grid grid-cols-[5.5rem_minmax(0,1fr)_6.5rem] gap-x-3" onPointerLeave={() => setPointed(null)}>
        <div className="relative col-start-2 row-start-1" style={{ height: marks.length * 18 }}>
          {marks.map((m, i) => (
            <p key={m.name} className="absolute z-10 whitespace-nowrap bg-card text-xs tabular-nums text-ink-dim"
              style={{ top: i * 18, ...(m.ms / max > 0.5 ? { right: `${100 - (m.ms / max) * 100}%`, paddingRight: 6 } : { left: at(m.ms), paddingLeft: 6 }) }}>
              {m.name} <span className="font-semibold text-ink">{t.seconds(m.ms)}</span>
            </p>
          ))}
        </div>
        <ul className="col-span-3 col-start-1 row-start-2 grid grid-cols-subgrid">
          {bars.map((b) => {
            const word = b.firstWord ?? b.end;
            return (
              <li key={b.id} tabIndex={0} onPointerEnter={() => setPointed(b.id)} onFocus={() => setPointed(b.id)} onBlur={() => setPointed(null)}
                className={cx("col-span-3 grid h-7 grid-cols-subgrid items-center rounded", pointed === b.id && "bg-soft")}
                aria-label={`${nameOf(b)}: ${describe(b)}`}>
                <span className="truncate pl-1 font-medium">{nameOf(b)}</span>
                <span className="relative h-3">
                  <span className={cx("absolute inset-y-0 rounded-l-sm", TONE(b.role).wait)} style={{ left: at(b.start), width: at(word - b.start) }} />
                  <span className={cx("absolute inset-y-0 rounded-r", TONE(b.role).write)} style={{ left: `calc(${at(word)} + 2px)`, width: `max(2px, calc(${at(b.end - word)} - 2px))` }} />
                </span>
                <span className="pr-1 text-right text-xs tabular-nums text-ink-dim">{b.tokensPerSecond === null ? "" : t.rate(b.tokensPerSecond)}</span>
              </li>
            );
          })}
        </ul>
        {/* Over the bars, so a line can be followed from its name down to the axis. */}
        <div aria-hidden className="pointer-events-none relative col-start-2 row-span-2 row-start-1">
          {marks.map((m, i) => <span key={m.name} className="absolute bottom-0 border-l-[1.5px] border-dashed border-ink-dim" style={{ left: at(m.ms), top: i * 18 + 2 }} />)}
        </div>
        <div aria-hidden className="relative col-start-2 row-start-3 h-5 border-t border-line text-xs tabular-nums text-ink-dim">
          {ticks.map((ms, i) => (
            <span key={ms} className={cx("absolute top-1 whitespace-nowrap", i === 0 ? "" : i === ticks.length - 1 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: at(ms) }}>
              {ms / 1000}{i === ticks.length - 1 && " s"}
            </span>
          ))}
        </div>
      </div>

      <p className="mt-2 min-h-8 text-xs text-ink-dim" aria-hidden>
        {shown ? <><span className="font-semibold text-ink">{nameOf(shown)}</span>: {describe(shown)}</>
          : last.running ? t.running : (
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-ink-dim/30" />{t.waiting}</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-ink-dim" />{t.writing}</span>
              {models.length > 0 && <span className="[overflow-wrap:anywhere]">{t.servedBy(models.join(", "))}</span>}
            </span>
          )}
      </p>

      <table className="mt-3 w-full border-t border-line text-left tabular-nums">
        <thead className="text-xs text-ink-dim">
          <tr><th className="py-1.5 font-normal">{t.session(speed.questions)}</th><th className="text-right font-normal">{t.half}</th><th className="text-right font-normal">{t.most}</th></tr>
        </thead>
        <tbody>
          <Row name={t.plan} of={speed.plan} />
          <Row name={t.firstSeen} of={speed.firstSeen} />
          <Row name={t.slideShown} of={speed.slideShown} />
        </tbody>
      </table>
    </>
  );
}

const time = (ms: number | null) => (ms === null ? "–" : t.seconds(ms));
function Row({ name, of }: { name: string; of: Spread }) {
  return <tr><th className="py-0.5 font-normal">{name}</th><td className="text-right font-semibold">{time(of.p50)}</td><td className="text-right">{time(of.p90)}</td></tr>;
}

function describe(b: CallBar): string {
  const took = t.call(t.seconds((b.firstWord ?? b.end) - b.start), t.seconds(b.end - b.start), b.tokens);
  return [b.failed ? t.callFailed : took, b.cached === null ? "" : t.fromCache(t.percent(b.cached)), b.model].filter(Boolean).join(", ");
}
