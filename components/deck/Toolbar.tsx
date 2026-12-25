"use client";
// The dock: one tray floating at the foot of the canvas. The slide arrows on its left, the tools on its right, and in the
// corner the two keys that change the page itself. Where the student is lives in the rail at the top.
import { useCallback, type ReactElement, type ReactNode } from "react";
import { Keycap } from "@/components/decor/Keycap";
import "@/components/decor/decor.css";
import { words } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import type { Command } from "./keys";
import { useBegin } from "./opened";
import { OutputIcon } from "./OutputIcon";
import { cx, Icon } from "./ui";

const tool = "flex h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-[10px] px-2.5 text-sm disabled:cursor-default disabled:opacity-35";
/** At rest the tools are quiet. One whose panel is open is pressed in. */
const plain = "text-ink-dim hover:bg-soft hover:text-ink disabled:hover:bg-transparent aria-pressed:bg-soft aria-pressed:text-ink aria-pressed:shadow-[inset_0_2px_0_rgb(29_35_80/0.13)]";
/** Asking is the one thing this page wants the student to do, so it's the one tool with a colour, and it stands up. */
const ASK = "key bg-you font-semibold text-ink hover:brightness-[1.04] disabled:opacity-45 disabled:shadow-none";

interface ToolProps { /** Something is in there that they haven't seen. */ dot?: boolean; icon: Parameters<typeof Icon>[0]["name"] | ReactElement; label: string; shortcut?: string; on?: boolean; bare?: boolean; disabled?: boolean; look?: string; onClick: () => void }
function Tool({ icon, label, shortcut, on, bare, disabled, look, dot, onClick }: ToolProps) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={on} aria-keyshortcuts={shortcut}
      aria-label={label} title={bare ? label : undefined} className={cx(tool, look ?? plain, bare && "w-10 justify-center px-0")}>
      <span className="relative">
        {typeof icon === "string" ? <Icon name={icon} /> : icon}
        {/* News from him, so it has his colour. */}
        {dot && <span aria-hidden data-unread className="absolute -right-1.5 -top-1.5 size-2.5 rounded-full border-[1.5px] border-ink bg-companion" />}
      </span>
      {!bare && <span className="max-md:hidden">{label}</span>}
      {!bare && shortcut && <Keycap k={shortcut} className="max-xl:hidden" />}
    </button>
  );
}

/** Round, in the corner: these change the page, not the lesson. */
function CornerKey({ icon, label, shortcut, on, onClick }: { icon: Parameters<typeof Icon>[0]["name"]; label: string; shortcut?: string; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-keyshortcuts={shortcut} aria-label={label} title={shortcut ? `${label} (${shortcut})` : label}
      className="key grid size-10 cursor-pointer place-items-center rounded-full bg-card text-ink hover:bg-soft">
      <Icon name={icon} />
    </button>
  );
}

interface Props {
  run: (c: Command) => void;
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
  /** In Play, and he's going through it by himself right now. */
  playing: boolean;
  onPlay: () => void;
}

export function Toolbar({ run, middle, canPrevious, canNext, canAsk, answers, open, onAnswers, onSettings, unread, fullscreen, teaching, playing, onPlay }: Props) {
  useBegin(useCallback(() => run("step"), [run]));
  return (
    <footer className="relative z-30 grid h-[72px] shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-3 px-3.5 pb-2">
      <span />
      <div className="tile flex h-[54px] items-center gap-1 px-1.5">
        <Tool icon={playing ? "pause" : "play"} label={playing ? copy.play.pause : copy.play.play} shortcut="P" on={playing} onClick={onPlay} />
        <span aria-hidden className="mx-1 h-7 w-[1.5px] rounded-full bg-ink/15" />
        <Tool bare icon="previous" label={copy.deck.previous} shortcut={teaching ? "ArrowUp" : "ArrowLeft"} disabled={!canPrevious} onClick={() => run("previous")} />
        {middle}
        <Tool bare icon="next" label={copy.deck.next} shortcut={teaching ? "ArrowDown" : "ArrowRight"} disabled={!canNext} onClick={() => run("next")} />
        <span aria-hidden className="mx-1.5 h-7 w-[1.5px] rounded-full bg-ink/15" />
        {answers > 0 && <Tool icon={<OutputIcon kind="text" />} label={copy.tree.answers(answers)} on={open.answers} onClick={onAnswers} />}
        <Tool icon="ask" label={copy.deck.question} shortcut="/" look={cx(ASK, "mx-1")} on={open.ask} disabled={!canAsk} onClick={() => run("ask")} />
        <Tool icon="pen" label={copy.deck.draw} shortcut="D" on={open.pen} disabled={!canAsk} onClick={() => run("draw")} />
        <Tool icon="chat" label={copy.deck.chat} shortcut="C" dot={unread} on={open.chat} onClick={() => run("chat")} />
        <Tool icon="tree" label={copy.deck.tree} shortcut="T" on={open.tree} onClick={() => run("tree")} />
      </div>
      <div className="flex items-center justify-end gap-2.5">
        <CornerKey icon={fullscreen ? "window" : "fullscreen"} label={fullscreen ? copy.deck.leaveFullScreen : copy.deck.fullScreen} shortcut="F" onClick={() => run("fullscreen")} />
        <CornerKey icon="settings" label={words.settings} on={open.settings} onClick={onSettings} />
      </div>
    </footer>
  );
}
