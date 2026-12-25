"use client";
// How it looks while it listens: the student's own words in its bubble. He swells with their voice (alive.ts).
import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { cx, Icon, IconButton } from "@/components/deck/ui";
import { copy } from "@/lib/copy";
import { SILENT, type Talk, type TalkState } from "@/lib/client/talk";
import { useTouch } from "@/lib/client/touch";
import { words } from "./words";

/** One thing about the listening. The loudness changes many times a second, so only what needs it should ask for it. */
export function useTalk<T extends string | number | boolean | null>(talk: Talk, read: (s: TalkState) => T): T {
  return useSyncExternalStore(talk.subscribe, () => read(talk.getState()), () => read(SILENT));
}

/**
 * What to call once it has been read why listening stopped by itself, or null when there is nothing to read. The next press may
 * stop for the same reason, and then it's said again.
 */
export function useProblem(talk: Talk): (() => void) | null {
  const problem = useTalk(talk, (s) => s.problem);
  const [isRead, setRead] = useState(false);
  if (isRead && !problem) setRead(false);
  return problem && !isRead ? () => setRead(true) : null;
}

/** How loud the student is, read every frame by the companion; undefined while they aren't talking. */
export function useHeard(talk: Talk) {
  return useCallback(() => { const s = talk.getState(); return s.on ? s.level : undefined; }, [talk]);
}

/** For a button: the key goes down and comes up at once, so it goes on listening until the next press. */
export function pressTalk(talk: Talk) {
  talk.down();
  talk.up();
}

interface YouProps {
  talk: Talk;
  /** The question that's being worked on. */
  asked: ReactNode;
  isThinking: boolean;
  /** From useProblem: why listening stopped is still to be read. */
  onProblemRead: (() => void) | null;
  under: boolean;
}

/** The student's side of the bubble: what it hears right now, or the question it's working on. Yellow, like everything that is theirs. */
export function You({ talk, asked, isThinking, onProblemRead, under }: YouProps) {
  const [on, heard, over, late, problem, usedUp] = [useTalk(talk, (s) => s.on), useTalk(talk, (s) => s.words), useTalk(talk, (s) => s.over), useTalk(talk, (s) => s.late), useTalk(talk, (s) => s.problem), useTalk(talk, (s) => s.usedUp)];
  const why = useTouch() ? words.problemTouch : words.problem;
  const line = cx("px-3.5 py-2", under && "border-t border-line");
  if (problem && onProblemRead && !on) {
    return (
      <div role="alert" className={cx(line, "flex items-start gap-2 pr-1.5")}>
        <p className="min-w-0 flex-1 py-1 leading-snug text-failed-ink">{usedUp ?? why[problem]}</p>
        <IconButton icon="close" label={copy.answer.dismiss} onClick={onProblemRead} />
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
