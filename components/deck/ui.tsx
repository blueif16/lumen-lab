"use client";
// Small pieces the deck's parts share.
import type { ComponentProps, ReactNode } from "react";
import { copy } from "@/lib/copy";
import type { Exchange } from "@/lib/client/session-store";
import type { Selection } from "@/lib/types";

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

const PATHS = {
  tree: "M5 4v12M5 8h6M5 14h6M13 6.5h3v3h-3zM13 12.5h3v3h-3zM3.5 2.5h3v3h-3z",
  chat: "M3 4.5h14v9H9l-3.5 3v-3H3z",
  ask: "M7.2 7.4a2.8 2.8 0 1 1 4.2 2.4c-.9.5-1.4 1-1.4 2M10 14.6v.2M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16z",
  pen: "M3 17l1-4L13.5 3.5a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2L7 16zM12 5l3 3",
  undo: "M7.5 4 4 7.5 7.5 11M4 7.5h7.5a4.25 4.25 0 0 1 0 8.5H8",
  previous: "M12.5 4.5 7 10l5.5 5.5",
  next: "M7.5 4.5 13 10l-5.5 5.5",
  close: "m5 5 10 10M15 5 5 15",
  courses: "M3 4h5v5H3zM12 4h5v5h-5zM3 12h5v5H3zM12 12h5v5h-5z",
  fullscreen: "M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5",
  settings: "M3 6h7M14 6h3M12 4v4M3 14h3M10 14h7M8 12v4",
  mic: "M10 2.5A2.5 2.5 0 0 0 7.5 5v4.5a2.5 2.5 0 0 0 5 0V5A2.5 2.5 0 0 0 10 2.5zM4.8 9.5a5.2 5.2 0 0 0 10.4 0M10 14.7v2.8",
  pointer: "M4 3l4.6 13 2-5.4L16 8.6z",
  check: "m4.5 10.5 3.7 3.7 7.3-8.4",
  window: "M7.5 3v4.5H3M17 7.5h-4.5V3M12.5 17v-4.5H17M3 12.5h4.5V17",
  play: "M6.5 4.2v11.6L16 10z",
  pause: "M7 4.5v11M13 4.5v11",
} as const;

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      <path d={PATHS[name]} />
    </svg>
  );
}

interface IconButtonProps { icon: keyof typeof PATHS; label: string; onClick: () => void; className?: string }
export function IconButton({ icon, label, onClick, className }: IconButtonProps) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className={cx("grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-ink-dim hover:bg-soft hover:text-ink", className)}>
      <Icon name={icon} size={16} />
    </button>
  );
}
export const CloseButton = (props: Omit<IconButtonProps, "icon">) => <IconButton icon="close" {...props} />;

const BUTTONS = {
  ask: "bg-you font-semibold text-ink hover:bg-you/75 disabled:bg-soft disabled:text-ink-dim",
  quiet: "bg-soft text-ink hover:bg-line disabled:text-ink-dim",
  text: "bg-answer/20 text-ink hover:bg-answer/45",
  slide: "bg-slide/20 text-ink hover:bg-slide/45",
  show: "bg-companion/20 text-ink hover:bg-companion/45",
} as const;
interface ButtonProps extends ComponentProps<"button"> { look?: keyof typeof BUTTONS; icon?: ReactNode }
export function Button({ look = "quiet", icon, className, children, ...props }: ButtonProps) {
  return (
    <button type="button" {...props}
      className={cx("h-9 shrink-0 cursor-pointer rounded-md px-3.5 text-sm font-medium disabled:cursor-default",
        !!icon && "flex items-center gap-2.5 pl-1.5 pr-3", BUTTONS[look], className)}>
      {icon}
      {children}
    </button>
  );
}

/** What a question was about, in a line of text. Nothing for the whole slide. */
export const aboutWhat = ({ kind, text }: Selection) =>
  kind === "slide" ? "" : kind === "drawing" ? copy.pen.drawing : text.trim();

/** What was asked: the chip, the typed question, or both. */
export function Question({ ask, className }: { ask: Exchange["ask"]; className?: string }): ReactNode {
  const chip = ask.preset && copy.presets[ask.preset];
  const text = ask.question;
  return (
    <span className={cx("block min-w-0 text-[15px] leading-snug [overflow-wrap:anywhere]", className)}>
      {chip && <span className="font-semibold">{chip}</span>}
      {chip && text && <br />}
      {text}
    </span>
  );
}
