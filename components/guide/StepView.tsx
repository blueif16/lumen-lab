"use client";
// One step of any stream: what it says, what it does, and the way on. The lesson, an answer and a slide made for the student
// all come through here.
import type { CSSProperties, ReactNode } from "react";
import { Markdown } from "@/components/deck/Markdown";
import { cx, Icon } from "@/components/deck/ui";
import type { LessonStep } from "@/lib/types";
import { Arrows } from "./Around";
import { words } from "./words";

interface Props {
  /** What it says on this page. A step longer than the bubble is cut at the ends of its sentences. */
  say: string;
  /** The last page, which has everything else the step does. The others keep it too, hidden, so it can be measured. */
  isLast?: boolean;
  step: LessonStep | null;
  /** A quiet line under the words: the slide a question is from, or how the questions of this slide went. */
  note?: string | null;
  /** What came of their tap or their pick. */
  reply: { text: string; right: boolean } | null;
  /** It waits for a tap on the slide. */
  isAsking: boolean;
  act: ReactNode;
  /** In Play: the words as he says them, in place of the plain text, and the same for what he says to their tap or pick. */
  caption?: ReactNode;
  replyCaption?: ReactNode;
}

/** How long the words take to appear, line by line. */
export const revealMs = (say: string) => Math.round(Math.min(1600, Math.max(450, say.split(/\s+/).length * 40)));

/** From top to bottom, and what comes later is always further down, so nothing that's being read moves away. */
export function StepView({ say, isLast = true, step, note, reply, isAsking, act, caption, replyCaption }: Props) {
  return (
    // His voice brings the words in, so with a caption they don't also come line by line.
    <div className="guide-step grid content-start gap-2 px-3.5 pt-2.5" style={{ "--reveal": `${caption ? 0 : revealMs(say)}ms` } as CSSProperties}>
      <div key={say} data-say className={caption ? undefined : "guide-words"}>{caption ?? <Markdown text={say} streaming={false} />}</div>
      <div data-act hidden={!isLast} className="guide-after grid gap-2 empty:hidden">
        {step?.added && <p data-added className="-mt-1 text-[0.82em] leading-snug text-ink-dim">{words.notInSlides(step.added)}</p>}
        {note && <p data-note className="-mt-1 text-[0.82em] leading-snug text-ink-dim">{note}</p>}
        {act && <div className="text-[0.95em]">{act}</div>}
        {isAsking && !reply && <p data-tap className="flex items-center gap-1.5 text-[0.88em] text-ink-dim"><Icon name="pointer" size={16} />{words.tapIt}</p>}
        {reply && (
          <div data-reply={reply.right ? "right" : "wrong"} className={cx("flex items-start gap-2 rounded-md px-2.5 py-1.5", reply.right ? "bg-slide/20" : "bg-failed/20")}>
            <span className="mt-[0.2em]"><Icon name={reply.right ? "check" : "close"} size={17} /></span>
            <div className="min-w-0 flex-1">{replyCaption ?? <Markdown text={reply.text} streaming={false} />}</div>
          </div>
        )}
      </div>
    </div>
  );
}

interface WayProps {
  /** Which step of its stream this is, from 0, and how many there are so far. */
  at: number;
  /** In Play: his pause button, and the countdown back to the lesson. */
  play?: ReactNode;
  steps: number;
  /** The stream is still being written. */
  isWriting: boolean;
  canBack: boolean;
  onBack: () => void;
  onNext?: () => void;
}
/** The way on: back, how far it is, and forward. The squares fill up in the colour of the lesson or of the answer. */
export function Way({ at, steps, isWriting, play, ...arrows }: WayProps) {
  return (
    <div data-way className="flex min-h-8 items-center px-1.5 pb-1 pt-0.5">
      <Arrows {...arrows}>
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5 px-2">
          {play}
          {at >= 0 && (steps > 1 || isWriting) && (
            <span role="img" aria-label={words.stepOf(at + 1, steps)} className="flex items-center gap-1">
              {Array.from({ length: steps }, (_, i) => <span key={i} className={cx("h-1.5 rounded-full", i === at ? "w-4 bg-(--color-track)" : i < at ? "w-1.5 bg-(--color-track)" : "w-1.5 bg-line")} />)}
            </span>
          )}
          {isWriting && <span data-more className="if-slow whitespace-nowrap text-[13px] text-ink-dim">{words.more}</span>}
        </div>
      </Arrows>
    </div>
  );
}
