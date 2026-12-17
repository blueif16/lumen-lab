"use client";
// The tray under the board: where you are on the left, moving in the middle, tools on the right.
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";
import { words } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import type { Command } from "./keys";
import { OutputIcon } from "./OutputIcon";
import { cx, Icon } from "./ui";

/** Asking is the one thing this page wants the student to do, so it's the one tool with a colour. */
const ASK = "bg-you font-semibold text-ink hover:bg-you/75 disabled:hover:bg-you";
const tool = "flex h-9 shrink-0 cursor-pointer whitespace-nowrap items-center gap-2 rounded-md px-2.5 text-sm disabled:cursor-default disabled:opacity-35";
const plain = "text-ink-dim hover:bg-soft hover:text-ink disabled:hover:bg-transparent";

interface ToolProps { /** Something is in there that they haven't seen. */ dot?: boolean; icon: Parameters<typeof Icon>[0]["name"] | ReactElement; label: string; shortcut?: string; on?: boolean; bare?: boolean; disabled?: boolean; look?: string; onClick: () => void }
function Tool({ icon, label, shortcut, on, bare, disabled, look, dot, onClick }: ToolProps) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={on} aria-keyshortcuts={shortcut}
      aria-label={label} title={bare ? label : undefined} className={cx(tool, look ?? (on ? "bg-line text-ink" : plain))}>
      <span className="relative">
        {typeof icon === "string" ? <Icon name={icon} /> : icon}
        {dot && <span aria-hidden data-unread className="absolute -right-1.5 -top-1.5 size-2.5 rounded-full bg-you ring-2 ring-card" />}
      </span>
      {!bare && <span className="max-md:hidden">{label}</span>}
      {!bare && shortcut && (
        <kbd aria-hidden className="grid h-5 min-w-5 place-items-center rounded border border-current/30 px-1 text-[11px] max-xl:hidden">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

interface Props {
  run: (c: Command) => void;
  /** Breadcrumbs. */
  path: ReactNode;
  /** What goes between the arrows: the way out of a branch, or nothing. */
  middle: ReactNode;
  canPrevious: boolean;
  canNext: boolean;
  canAsk: boolean;
  answers: number;
  open: { tree: boolean; chat: boolean; ask: boolean; pen: boolean; answers: boolean; settings: boolean };
  onAnswers: () => void;
  onSettings: () => void;
  /** The companion said something that they haven't looked at. It's in the chat. */
  unread: boolean;
  fullscreen: boolean;
  /** The companion teaches: then → and ← go through the lesson, and these buttons have the other two arrows. */
  teaching: boolean;
}

export function Toolbar({ run, path, middle, canPrevious, canNext, canAsk, answers, open, onAnswers, onSettings, unread, fullscreen, teaching }: Props) {
  return (
    <footer className="relative z-30 grid h-[52px] shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)] items-center gap-3 bg-card px-2">
      <div className="flex min-w-0 items-center gap-1">
        <Link href="/" aria-label={copy.deck.backToCourses} title={copy.deck.backToCourses} className={cx(tool, plain)}><Icon name="courses" /></Link>
        <div className="min-w-0 flex-1">{path}</div>
      </div>
      <div className="flex items-center gap-1">
        <Tool bare icon="previous" label={copy.deck.previous} shortcut={teaching ? "ArrowUp" : "ArrowLeft"} disabled={!canPrevious} onClick={() => run("previous")} />
        {middle}
        <Tool bare icon="next" label={copy.deck.next} shortcut={teaching ? "ArrowDown" : "ArrowRight"} disabled={!canNext} onClick={() => run("next")} />
      </div>
      <div className="flex items-center justify-end gap-1">
        {answers > 0 && <Tool icon={<OutputIcon kind="text" />} label={copy.tree.answers(answers)} on={open.answers} onClick={onAnswers} />}
        <Tool icon="ask" label={copy.deck.question} shortcut="/" look={ASK} on={open.ask} disabled={!canAsk} onClick={() => run("ask")} />
        <Tool icon="pen" label={copy.deck.draw} shortcut="D" on={open.pen} disabled={!canAsk} onClick={() => run("draw")} />
        <Tool icon="chat" label={copy.deck.chat} shortcut="C" dot={unread} on={open.chat} onClick={() => run("chat")} />
        <Tool icon="tree" label={copy.deck.tree} shortcut="T" on={open.tree} onClick={() => run("tree")} />
        <Tool bare icon={fullscreen ? "window" : "fullscreen"} label={fullscreen ? copy.deck.leaveFullScreen : copy.deck.fullScreen} shortcut="F" onClick={() => run("fullscreen")} />
        <Tool bare icon="settings" label={words.settings} on={open.settings} onClick={onSettings} />
      </div>
    </footer>
  );
}
