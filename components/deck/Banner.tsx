"use client";
// The course has new slides. It waits at the foot of the board until it's used or closed.
import { copy } from "@/lib/copy";
import "@/components/decor/decor.css";
import { OutputIcon } from "./OutputIcon";
import { CloseButton } from "./ui";

export function Banner({ busy, onRefresh, onClose }: { busy: boolean; onRefresh: () => void; onClose: () => void }) {
  return (
    <div role="status" className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center">
      <div className="tile card-in pointer-events-auto flex max-w-full items-center gap-1 py-1 pl-1.5 pr-1.5 text-sm text-ink">
        {/* The mark every new slide has: green. */}
        <span aria-hidden className="grid size-8 place-items-center rounded-[9px] bg-slide/25 text-slide-ink"><OutputIcon kind="slide" /></span>
        <span className="ml-1.5 mr-1">{copy.deck.newSlides}</span>
        <button type="button" onClick={onRefresh} disabled={busy}
          className="key h-8 shrink-0 cursor-pointer rounded-[9px] bg-slide px-2.5 font-semibold text-ink hover:brightness-[1.04] disabled:opacity-50">
          {copy.deck.refresh}
        </button>
        <CloseButton label={copy.answer.dismiss} onClick={onClose} />
      </div>
    </div>
  );
}
