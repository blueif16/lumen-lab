"use client";
// What an action gives back, as a picture: lines of writing for an answer, a framed slide for a new slide, a cursor for
// something the companion shows on the slide.
// One set for the chips, the plan and the results, so what was promised and what came look the same.
import type { ReactNode } from "react";
import { words } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import type { OutputKind } from "@/lib/client/session-store";
import type { TreeNode } from "@/lib/types";
import { cx } from "./ui";

const Frame = ({ className }: { className?: string }) => <rect x="1" y="1" width="20" height="12" rx="2" pathLength={1} className={className} />;

// A kind added to lib/interactions.ts won't typecheck until it has its drawing and its meaning here.
const DRAWING: Record<OutputKind, (state: TreeNode["status"]) => ReactNode> = {
  text: (state) => (state === "failed" ? <path d="M2 2.2h18M2 7h8M2 11.8h6m5.5-5 5 5m0-5-5 5" /> : <path d="M2 2.2h18M2 7h18M2 11.8h10" />),
  show: (state) => (
    <>
      <path d="M5 1 16.5 5 11 7.2 8.8 12.8Z" opacity={state === "pending" ? 0.4 : 1} />
      {state === "failed" && <path d="m15 8 5 5m0-5-5 5" />}
    </>
  ),
  slide: (state) => (
    <>
      {state === "pending" && <g opacity={0.3}><Frame /></g>}
      <Frame className={state === "pending" ? "slide-drawing" : undefined} />
      {state === "ready" && <path d="M5 5h7" strokeWidth={2.2} />}
      {state === "failed" && <path d="m8 4 6 6m0-6-6 6" />}
    </>
  ),
};

/** The colour of each kind, the same everywhere: as a line, behind an icon, and as text. */
export const TONE: Record<OutputKind, { line: string; fill: string; text: string }> = {
  text: { line: "stroke-answer", fill: "bg-answer", text: "text-answer-ink" },
  show: { line: "stroke-companion", fill: "bg-companion", text: "text-ink" },
  slide: { line: "stroke-slide", fill: "bg-slide", text: "text-slide-ink" },
};

interface Props {
  kind: OutputKind;
  /** pending: it's on its way. failed: it didn't work out. */
  state?: TreeNode["status"];
  /** Width in pixels. */
  size?: number;
  className?: string;
}

export function OutputIcon({ kind, state = "ready", size = 20, className }: Props) {
  return (
    <svg viewBox="0 0 22 14" width={size} height={(size * 14) / 22} role="img" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" className={cx("shrink-0 overflow-visible", className)}>
      <title>{kind === "show" ? words.kindShow : copy.kind[kind]}</title>
      {DRAWING[kind](state)}
    </svg>
  );
}
