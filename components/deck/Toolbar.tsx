"use client";
// The dock: one tray floating at the foot of the canvas. The slide arrows on its left, the tools on its right, and in the
// corner the two keys that change the page itself. Where the student is lives in the rail at the top.
// On a phone it's one row across the foot of the page, and what doesn't fit in it is behind its last button (deck.css).
import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import { Keycap } from "@/components/decor/Keycap";
import "@/components/decor/decor.css";
import { words as his } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import type { Command } from "./keys";
import { OutputIcon } from "./OutputIcon";
import { OnPhone, usePhone } from "./phone";
import { cx, Icon } from "./ui";

const tool = "flex h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-[10px] px-2.5 text-sm disabled:cursor-default disabled:opacity-35";
/** At rest the tools are quiet. One whose panel is open is pressed in. */
const plain = "text-ink-dim hover:bg-soft hover:text-ink disabled:hover:bg-transparent aria-pressed:bg-soft aria-pressed:text-ink aria-pressed:shadow-[inset_0_2px_0_rgb(29_35_80/0.13)]";
/** Asking is the one thing this page wants the student to do, so it's the one tool with a colour, and it stands up. */
const ASK = "dock-ask key bg-you font-semibold text-ink hover:brightness-[1.04] disabled:opacity-45 disabled:shadow-none";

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
      {!bare && <span className="dock-name max-md:hidden">{label}</span>}
      {!bare && shortcut && <Keycap k={shortcut} className="max-xl:hidden! pointer-coarse:hidden!" />}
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

/** On a phone: what the row has no room for, by name. Any tap closes it, the one that picks something too. */
function More({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    // Not yet: the tap that opened it is still on its way up to the window.
    const timer = setTimeout(() => window.addEventListener("click", close));
    return () => { clearTimeout(timer); window.removeEventListener("click", close); };
  }, [open]);
  return (
    <>
      <button type="button" aria-label={words.more} aria-expanded={open} onClick={() => setOpen(!open)} className={cx(tool, plain, "aria-expanded:bg-soft aria-expanded:text-ink")}>
        <svg aria-hidden viewBox="0 0 20 20" width={18} height={18} fill="currentColor"><circle cx="4" cy="10" r="1.6" /><circle cx="10" cy="10" r="1.6" /><circle cx="16" cy="10" r="1.6" /></svg>
      </button>
      {open && (
        <>
          {/* A tap on the slide is the slide's own and is never heard here, so this lies over it. */}
          <div className="fixed inset-0 z-30" />
          <div data-more className="tile fixed z-40 grid p-1.5">{children}</div>
        </>
      )}
    </>
  );
}

// COPY:
const words = { more: "More" };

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
  /** Not at the end of the course, where nothing runs. */
  canPlay: boolean;
  onPlay: () => void;
}

export function Toolbar({ run, middle, canPrevious, canNext, canAsk, answers, open, onAnswers, onSettings, unread, fullscreen, teaching, playing, canPlay, onPlay }: Props) {
  const phone = usePhone();
  const answersTool = answers > 0 && <Tool icon={<OutputIcon kind="text" />} label={copy.tree.answers(answers)} on={open.answers} onClick={onAnswers} />;
  const drawTool = <Tool icon="pen" label={copy.deck.draw} shortcut="D" on={open.pen} disabled={!canAsk} onClick={() => run("draw")} />;
  const screen = { icon: fullscreen ? "window" : "fullscreen", label: fullscreen ? copy.deck.leaveFullScreen : copy.deck.fullScreen } as const;
  return (
    <footer className="dock relative z-30 grid h-[72px] shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-3 px-3.5 pb-2">
      {!phone && <span />}
      {/* At the end of a branch, where the tray is short (a small window, a phone on its side), there's room for one way, on, and in a window
          not for the tools' names. The way back is in the path over the slide, too. */}
      <div className={cx("dock-tray tile flex h-[54px] items-center gap-1 px-1.5", !phone && "max-lg:[&:has(.dock-middle:not(:empty))_.dock-name]:hidden")}>
        <Tool icon={playing ? "pause" : "play"} label={playing ? copy.play.pause : copy.play.play} shortcut="P" on={playing} disabled={!canPlay} onClick={onPlay} />
        {!phone && <span aria-hidden className="mx-1 h-7 w-[1.5px] rounded-full bg-ink/15" />}
        <Tool bare icon="previous" label={copy.deck.previous} shortcut={teaching ? "ArrowUp" : "ArrowLeft"} disabled={!canPrevious} onClick={() => run("previous")} />
        <div className={cx("dock-middle contents", phone ? "landscape:[&_button:has(+button)]:hidden landscape:[&_button+p]:hidden" : "max-lg:[&_button:has(+button)]:hidden max-lg:[&_button+p]:hidden")}>{middle}</div>
        <Tool bare icon="next" label={copy.deck.next} shortcut={teaching ? "ArrowDown" : "ArrowRight"} disabled={!canNext} onClick={() => run("next")} />
        {!phone && <span aria-hidden className="mx-1.5 h-7 w-[1.5px] rounded-full bg-ink/15" />}
        {!phone && answersTool}
        <Tool icon="ask" label={copy.deck.question} shortcut="/" look={cx(ASK, "mx-1")} on={open.ask} disabled={!canAsk} onClick={() => run("ask")} />
        {!phone && drawTool}
        <Tool icon="chat" label={copy.deck.chat} shortcut="C" dot={unread} on={open.chat} onClick={() => run("chat")} />
        <Tool icon="tree" label={copy.deck.tree} shortcut="T" on={open.tree} onClick={() => run("tree")} />
        {phone && (
          <More>
            {answersTool}
            {drawTool}
            {/* Not every phone lets a page fill its screen. */}
            {document.fullscreenEnabled && <Tool {...screen} onClick={() => run("fullscreen")} />}
            <Tool icon="settings" label={his.settings} on={open.settings} onClick={onSettings} />
          </More>
        )}
      </div>
      {!phone && (
        <div className="flex items-center justify-end gap-2.5">
          <CornerKey {...screen} shortcut="F" onClick={() => run("fullscreen")} />
          <CornerKey icon="settings" label={his.settings} on={open.settings} onClick={onSettings} />
        </div>
      )}
      {phone && <OnPhone />}
    </footer>
  );
}
