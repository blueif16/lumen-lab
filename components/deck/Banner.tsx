"use client";
// The course has new slides. It waits at the foot of the board until it's used or closed.
import { copy } from "@/lib/copy";
import { CloseButton } from "./ui";

export function Banner({ busy, onRefresh, onClose }: { busy: boolean; onRefresh: () => void; onClose: () => void }) {
  return (
    <div role="status" className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center">
      <div className="on-paper card-in pointer-events-auto flex max-w-full items-center gap-1 rounded-card bg-paper py-1 pl-4 pr-1.5 text-sm text-ink shadow-card">
        <span className="mr-1">{copy.deck.newSlides}</span>
        <button type="button" onClick={onRefresh} disabled={busy}
          className="h-8 cursor-pointer rounded-md px-2.5 font-semibold text-branch-ink underline-offset-2 hover:underline disabled:opacity-50">
          {copy.deck.refresh}
        </button>
        <CloseButton label={copy.answer.dismiss} onClick={onClose} />
      </div>
    </div>
  );
}
