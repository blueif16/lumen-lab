"use client";
// The tray under the board: where you are on the left, moving in the middle, tools on the right.
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";
import { copy } from "@/lib/copy";
import type { Command } from "./keys";
import { OutputIcon } from "./OutputIcon";
import { cx, Icon } from "./ui";

const tool = "flex h-9 shrink-0 cursor-pointer whitespace-nowrap items-center gap-2 rounded-md px-2.5 text-sm text-chalk-dim hover:bg-board-line/60 hover:text-chalk disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent";

interface ToolProps { icon: Parameters<typeof Icon>[0]["name"] | ReactElement; label: string; shortcut?: string; on?: boolean; bare?: boolean; disabled?: boolean; onClick: () => void }
function Tool({ icon, label, shortcut, on, bare, disabled, onClick }: ToolProps) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={on} aria-keyshortcuts={shortcut}
      aria-label={label} title={bare ? label : undefined} className={cx(tool, on && "bg-board-line text-chalk")}>
      {typeof icon === "string" ? <Icon name={icon} /> : icon}
      {!bare && <span className="max-md:hidden">{label}</span>}
      {!bare && shortcut && (
        <kbd aria-hidden className="grid h-5 min-w-5 place-items-center rounded border border-board-line px-1 font-mono text-[11px] text-chalk-dim max-xl:hidden">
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
  open: { tree: boolean; chat: boolean; ask: boolean; answers: boolean };
  onAnswers: () => void;
  fullscreen: boolean;
  /** Sits in the corner. */
  companion: ReactNode;
}

export function Toolbar({ run, path, middle, canPrevious, canNext, canAsk, answers, open, onAnswers, fullscreen, companion }: Props) {
  return (
    <footer className="relative z-30 grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)] items-center gap-3 border-t border-board-line bg-board-2 px-2">
      <div className="flex min-w-0 items-center gap-1">
        <Link href="/" aria-label={copy.deck.backToCourses} title={copy.deck.backToCourses} className={tool}><Icon name="courses" /></Link>
        <div className="min-w-0 flex-1">{path}</div>
      </div>
      <div className="flex items-center gap-1">
        <Tool bare icon="previous" label={copy.deck.previous} shortcut="ArrowLeft" disabled={!canPrevious} onClick={() => run("previous")} />
        {middle}
        <Tool bare icon="next" label={copy.deck.next} shortcut="ArrowRight" disabled={!canNext} onClick={() => run("next")} />
      </div>
      <div className="flex items-center justify-end gap-1">
        {answers > 0 && <Tool icon={<OutputIcon kind="text" />} label={copy.tree.answers(answers)} on={open.answers} onClick={onAnswers} />}
        <Tool icon="ask" label={copy.deck.question} shortcut="/" on={open.ask} disabled={!canAsk} onClick={() => run("ask")} />
        <Tool icon="chat" label={copy.deck.chat} shortcut="C" on={open.chat} onClick={() => run("chat")} />
        <Tool icon="tree" label={copy.deck.tree} shortcut="T" on={open.tree} onClick={() => run("tree")} />
        <Tool bare icon={fullscreen ? "window" : "fullscreen"} label={fullscreen ? copy.deck.leaveFullScreen : copy.deck.fullScreen} shortcut="F" onClick={() => run("fullscreen")} />
        {companion}
      </div>
    </footer>
  );
}
