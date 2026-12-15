"use client";
// The study companion in the corner of the tray, and the short things it says. Its look is all in CompanionFace.
import { useEffect, useRef, useState } from "react";
import { copy } from "@/lib/copy";
import type { Exchange, News, NewsLine } from "@/lib/client/session-store";
import type { TreeNode } from "@/lib/types";
import { CompanionFace } from "./CompanionFace";
import { cx } from "./ui";

// COPY: the companion's lines about more than one answer, and more than one question that failed
const MANY = {
  answers: (n: number) => `I answered ${n} of your questions.`,
  failed: (n: number) => `${n} of your questions didn't work out.`,
};

/** Long enough to read and decide. After that only the dot stays, and the same words are in the chat. */
const readingMs = (lines: number) => 8000 + 4000 * lines;

interface Known { talk: Exchange[]; nodes: TreeNode[] }

export function wordsFor({ kind, items, slides }: NewsLine, { talk, nodes }: Known): string {
  const { companion } = copy;
  const askedOn = () => nodes.find((n) => n.id === talk.find((x) => x.key === items[0].key)?.nodeId)?.label ?? "";
  if (kind === "answer") return items.length > 1 ? MANY.answers(items.length) : companion.answerReady(askedOn());
  if (kind === "failed") return items.length > 1 ? MANY.failed(items.length) : companion.failed(askedOn());
  const slide = nodes.find((n) => n.id === slides[0]);
  return slides.length === 1 && slide ? companion.slideReady(slide.label, slide.title) : companion.slidesReady(slides.length);
}

export const ACTION: Record<News["kind"], string> = { answer: copy.companion.read, slides: copy.companion.open, failed: copy.ask.retry };

export const textButton = "h-8 shrink-0 cursor-pointer rounded-md px-2 text-sm font-semibold text-branch-ink underline-offset-2 hover:underline";

interface Props extends Known {
  lines: NewsLine[];
  working: boolean;
  /** Something was said that the student hasn't looked at. */
  unread: boolean;
  chatOpen: boolean;
  onChat: () => void;
  /** About the first thing on that line. The rest stays. */
  onAct: (news: News) => void;
  onNotNow: () => void;
  onQuiet: () => void;
}

export function Companion({ lines, working, unread, chatOpen, talk, nodes, onChat, onAct, onNotNow, onQuiet }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const [held, setHeld] = useState(false);
  const said = lines.flatMap((l) => l.items.map((n) => n.id)).join();

  useEffect(() => {
    if (!said || held) return;
    // Time only counts while the page is in front of the student.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(onQuiet, readingMs(said.split(",").length));
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", run); };
  }, [said, held, onQuiet]);

  /** The bubble is about to go, so a keyboard that was in it comes back to the companion. */
  const leave = (then: () => void) => {
    setHeld(false);
    button.current?.focus({ preventScroll: true });
    then();
  };

  const several = lines.length > 1;
  const act = (l: NewsLine) => (
    <button type="button" onClick={() => leave(() => onAct(l.items[0]))} className={textButton}>{ACTION[l.kind]}</button>
  );

  return (
    <div className="relative ml-1 shrink-0">
      <button ref={button} type="button" onClick={onChat} aria-label={copy.companion.openChat} aria-pressed={chatOpen}
        title={working ? copy.companion.working : copy.companion.openChat}
        className={cx("relative grid size-11 cursor-pointer place-items-center rounded-full hover:bg-board-line/60", chatOpen && "bg-board-line")}>
        <CompanionFace mood={lines.length ? "speaking" : working ? "working" : "idle"} />
        {unread && <span aria-hidden data-unread className="absolute right-0.5 top-0.5 size-2.5 rounded-full bg-marker ring-2 ring-board-2" />}
      </button>
      <div role="status" className="sr-only">{lines.map((l) => <p key={l.items.map((n) => n.id).join()}>{wordsFor(l, { talk, nodes })}</p>)}</div>
      {lines.length > 0 && (
        // Held while the pointer moves over it. One that was resting there when the bubble came up isn't reading it.
        <div role="group" aria-label={copy.companion.name} onPointerMove={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
          className="on-paper bubble-in absolute bottom-[calc(100%+10px)] right-0 w-max max-w-[min(330px,calc(100vw-24px))] rounded-card rounded-br-[3px] bg-paper py-1.5 pl-4 pr-1.5 text-ink shadow-card">
          {lines.map((l) => (
            <div key={l.kind} className={several ? "flex items-center justify-between gap-1 border-b border-paper-line py-0.5" : undefined}>
              <p className="min-w-0 py-1 pr-2 text-[14.5px] leading-snug [overflow-wrap:anywhere]">{wordsFor(l, { talk, nodes })}</p>
              {several && act(l)}
            </div>
          ))}
          <div className="flex justify-end">
            {!several && act(lines[0])}
            <button type="button" onClick={() => leave(onNotNow)} className={cx(textButton, "font-medium text-ink-dim")}>{copy.companion.stay}</button>
          </div>
        </div>
      )}
    </div>
  );
}
