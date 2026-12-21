"use client";
// A thing of the board open alone, over the board (his `focus`, or the student's "Open alone"): large, on its own, playable if
// it is a widget. Escape, the close button or a click beside it closes it, which the board reports as `pressed` focus null.
// A widget opened here starts afresh in a frame of its own; the one on the board keeps its own state.
import { useEffect, useRef } from "react";
import type { BoardThing, TextSize } from "@/lib/board/types";
import type { StyleTokens } from "@/lib/types";
import { savedOf } from "@/lib/widgets/saved";
import { ThingAlone } from "./ThingAlone";
import { words } from "./words";

export function Focused({ thing, size, tokens, onClose }: { thing: BoardThing; size: TextSize; tokens: StyleTokens; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { card.current?.focus({ preventScroll: true }); }, [thing.id]);
  const { item } = thing;
  const label = item.type === "widget" ? item.widget.title : item.text.slice(0, 80);
  return (
    <div className="bd-focus" data-board-focus={thing.id} role="dialog" aria-modal aria-label={label}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <div ref={card} tabIndex={-1} className="bd-focus-card" data-kind={item.type === "widget" ? "widget" : item.kind}>
        <button type="button" className="bd-focus-close" aria-label={words.close} title={words.close} onClick={onClose}>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden><path d="M5 5l10 10M15 5 5 15" /></svg>
        </button>
        <ThingAlone thing={{ ...savedOf(item), size }} id={`${thing.id}-alone`} tokens={tokens} />
      </div>
    </div>
  );
}
