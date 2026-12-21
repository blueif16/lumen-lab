"use client";
// How it looks while it listens: rings that follow the voice, and the student's own words in its bubble.
import { useSyncExternalStore, type ReactNode } from "react";
import { cx, Icon, IconButton } from "@/components/deck/ui";
import { copy } from "@/lib/copy";
import { SILENT, type Talk, type TalkState } from "@/lib/client/talk";
import { useRoundPart } from "./Mascot";
import { words } from "./words";

/** One thing about the listening. The loudness changes many times a second, so only what needs it should ask for it. */
export function useTalk<T extends string | number | boolean | null>(talk: Talk, read: (s: TalkState) => T): T {
  return useSyncExternalStore(talk.subscribe, () => read(talk.getState()), () => read(SILENT));
}

/** For a button: the key goes down and comes up at once, so it goes on listening until the next press. */
export function pressTalk(talk: Talk) {
  talk.down();
  talk.up();
}

/**
 * Behind the companion while they talk: Freefall's listening rings, exactly (~/freefall, BuddyViews.swift). Two thin circles in
 * his colour around his round part, 11/9 of it (Freefall's 9 pt round part, 22 pt rings), nothing filled. The inner one grows
 * by 0.9 with their voice and is 0.55 opaque, the outer starts at 1.3 and grows by 1.3, 0.22 opaque; lines of 1.6 and 1.2 pt
 * that widen as the circles grow. Their size is the loudness itself, so they also work with movement switched off.
 */
export function Rings({ talk, side }: { talk: Talk; side: "right" | "left" }) {
  const level = useTalk(talk, (s) => (s.on ? s.level : null));
  const round = useRoundPart(side);
  if (level === null) return null;
  const r = (11 / 9) * round.r * 64;
  return (
    <svg aria-hidden data-rings viewBox="0 0 64 64" fill="none" className="pointer-events-none absolute inset-0 size-full overflow-visible text-companion">
      {([[1 + 0.9 * level, 1.6, 0.55], [1.3 + 1.3 * level, 1.2, 0.22]] as const).map(([grow, line, opacity], i) => (
        <circle key={i} cx={round.x * 64} cy={round.y * 64} r={r * grow} stroke="currentColor" strokeWidth={(line / 9) * round.r * 64 * grow} opacity={opacity} />
      ))}
    </svg>
  );
}

interface YouProps {
  talk: Talk;
  /** The question that's being worked on. */
  asked: ReactNode;
  isThinking: boolean;
  /** The sentence about the microphone has been read. */
  onClose: () => void;
  under: boolean;
}

/** The student's side of the bubble: what it hears right now, or the question it's working on. Yellow, like everything that is theirs. */
export function You({ talk, asked, isThinking, onClose, under }: YouProps) {
  const [on, heard, over, late, problem] = [useTalk(talk, (s) => s.on), useTalk(talk, (s) => s.words), useTalk(talk, (s) => s.over), useTalk(talk, (s) => s.late), useTalk(talk, (s) => s.problem)];
  const line = cx("px-3.5 py-2", under && "border-t border-line");
  if (problem && !on) {
    return (
      <div role="alert" className={cx(line, "flex items-start gap-2 pr-1.5")}>
        <p className="min-w-0 flex-1 py-1 leading-snug text-failed-ink">{words.problem[problem]}</p>
        <IconButton icon="close" label={copy.answer.dismiss} onClick={onClose} />
      </div>
    );
  }
  return (
    <div data-you={heard ? "hearing" : asked ? "asked" : "listening"} className={cx(line, "flex items-start gap-2.5")}>
      {on ? <span className="mt-px grid size-6 shrink-0 place-items-center rounded-full bg-you"><Icon name="mic" size={15} /></span>
        : <span aria-hidden className="w-1 shrink-0 self-stretch rounded-full bg-you" />}
      {late || heard || !asked ? (
        // A long sentence keeps its end in view, because that's where the new words come.
        <div className="flex max-h-[6.9em] min-w-0 flex-1 flex-col justify-end overflow-hidden leading-snug [overflow-wrap:anywhere]">
          {/* Whatever was heard so far, the student first needs to know that nothing gets through. */}
          <div className={cx((late || !heard) && "text-ink-dim")}>{late ? words.late : heard || words.listening}{!late && heard && over && <Dots />}</div>
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 items-end leading-snug [overflow-wrap:anywhere]">
          <div className="line-clamp-5 min-w-0">{asked}</div>
          {isThinking && <Dots className="mb-[0.45em] ml-2 shrink-0" />}
        </div>
      )}
    </div>
  );
}

/** It's thinking about it. */
export const Dots = ({ className = "ml-2" }: { className?: string }) => <span aria-hidden className={cx("inline-flex gap-1 align-middle animate-pulse", className)}>{[0, 1, 2].map((i) => <span key={i} className="size-1.5 rounded-full bg-ink-dim" />)}</span>;
