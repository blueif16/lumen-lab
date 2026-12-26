"use client";
// The tour's card: his face and one segment for each step in a band of his colour, then the one task, its hint, and the way out.
import type { CSSProperties, ReactNode } from "react";
import { Mascot } from "@/components/guide/Mascot";
import { copy } from "@/lib/copy";
import { stepsOf, type TourState } from "@/lib/tour/steps";
import "./tour.css";

const words = copy.tour;

/** Words with keys in braces, {→}, drawn as keycaps. */
export function Said({ text }: { text: string }) {
  const parts = text.split(/(\{[^}]+\})/);
  return <>{parts.map((p, i) => (p.startsWith("{") && p.endsWith("}") ? <kbd key={i} className="tour-key">{p.slice(1, -1)}</kbd> : p))}</>;
}

export const textButton = "cursor-pointer rounded-md px-2 py-1 text-sm font-medium text-ink-dim hover:bg-soft hover:text-ink";
export const goButton = "h-9 cursor-pointer rounded-md border-2 border-ink bg-slide px-3.5 font-semibold text-ink shadow-[2px_2px_0_var(--color-ink)] hover:bg-slide/80 active:translate-x-px active:translate-y-px active:shadow-none";
export const plainButton = "h-9 cursor-pointer rounded-md border-2 border-ink bg-card px-3.5 font-semibold text-ink hover:bg-soft";

interface CardProps {
  /** null: no steps to show (the invitation, a closing line). */
  tour: TourState | null;
  /** The task, the green line or a closing line. */
  children: ReactNode;
  /** The step just done: the body is the green band. */
  done?: boolean;
  /** Something didn't work: a coral line under the task. */
  failed?: string | null;
  hint?: string | null;
  actions?: ReactNode;
  onSkip?: () => void;
  /** In place of "Skip this step", where a step can't be skipped: a quieter way out. */
  footer?: ReactNode;
  onLeave?: () => void;
  className?: string;
  style?: CSSProperties;
  /** Changes when the task changes, so the new one slides in. */
  taskKey?: string;
  cardRef?: React.Ref<HTMLDivElement>;
}

export function Card({ tour, children, done, failed, hint, actions, onSkip, footer, onLeave, className, style, taskKey, cardRef }: CardProps) {
  const steps = tour ? stepsOf(tour) : [];
  const at = tour ? steps.indexOf(tour.step) : -1;
  return (
    <section ref={cardRef} role="dialog" aria-modal={false} aria-label={words.name} data-tour-card className={`tour-card pointer-events-auto w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[12px] text-ink ${className ?? ""}`} style={style}>
      <header className="tour-band flex h-11 items-center gap-2 pl-2 pr-1">
        <span className="grid size-8 place-items-center rounded-full border-2 border-ink bg-card"><Mascot face={done ? "pleased" : "attentive"} size={24} /></span>
        <span className="font-semibold">{words.name}</span>
        {tour && (
          <ol aria-label={words.stepOf(at + 1, steps.length)} className={`ml-auto flex items-center gap-1 ${onLeave ? "" : "mr-2"}`}>
            {steps.map((s, i) => (
              <li key={s} className={`h-2.5 rounded-full border-[1.5px] border-ink transition-all duration-300 ${i === at ? "w-6" : "w-3"} ${
                tour.done.includes(s) ? "bg-slide" : i === at ? "bg-card" : tour.skipped.includes(s) ? "bg-ink/25" : "bg-companion"}`} />
            ))}
          </ol>
        )}
        {onLeave && (
          <button type="button" onClick={onLeave} aria-label={words.leave} title={words.leave}
            className={`grid size-8 cursor-pointer place-items-center rounded-md hover:bg-card/50 ${tour ? "" : "ml-auto"}`}>
            <svg viewBox="0 0 16 16" width={14} height={14} aria-hidden><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" /></svg>
          </button>
        )}
      </header>
      {done ? (
        <div key={`done-${taskKey}`} className="tour-done tour-in flex items-start gap-3 px-4 py-3.5 text-[17px] font-medium leading-snug">
          <svg viewBox="0 0 24 24" width={26} height={26} aria-hidden className="mt-px shrink-0">
            <circle cx={12} cy={12} r={11} fill="var(--color-card)" stroke="var(--color-ink)" strokeWidth={2} />
            <path className="tour-tick" d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="var(--color-ink)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <p role="status">{children}</p>
        </div>
      ) : (
        <div key={taskKey} className="tour-task tour-in grid gap-2.5 px-4 pb-3 pt-3.5">
          <p role="status" className="text-[17px] leading-snug">{children}</p>
          {hint && <p className="tour-in rounded-md bg-soft px-3 py-2 text-[15px] leading-snug text-ink-dim"><Said text={hint} /></p>}
          {failed && <p className="tour-in border-l-4 border-failed pl-2.5 text-[15px] font-medium leading-snug text-failed-ink">{failed}</p>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          {(onSkip || footer || tour) && (
            <div className="tour-foot -mx-1 flex items-center justify-between">
              {onSkip ? <button type="button" onClick={onSkip} className={textButton}>{words.skip}</button> : footer ?? <span />}
              {tour && <span className="tour-count text-sm text-ink-dim">{words.stepOf(at + 1, steps.length)}</span>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
