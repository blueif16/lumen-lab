"use client";
// One widget, in a frame of its own (docs/design/board.md). Lane `widgets` owns this folder and replaces this stub; the props stay.
import type { StyleTokens } from "@/lib/types";
import type { WidgetEvent, WidgetSpec } from "@/lib/board/types";

export interface WidgetFrameProps {
  spec: WidgetSpec;
  /** Its id on the board, or in the library. */
  id: string;
  /** The course's look, like a generated slide's. */
  tokens: StyleTokens;
  /** false: shown, not playable (a preview). */
  interactive: boolean;
  /** The standard frame around it: title, building, failed, save, open alone. The board's own chrome hides it when false. */
  chrome?: boolean;
  onEvent: (e: WidgetEvent) => void;
  onSave?: () => void;
  onFocus?: () => void;
}

/** Fills its parent. */
export function WidgetFrame({ spec }: WidgetFrameProps) {
  return <div className="flex h-full w-full items-center justify-center rounded-lg border border-ink/20 text-sm">{spec.title}</div>;
}
