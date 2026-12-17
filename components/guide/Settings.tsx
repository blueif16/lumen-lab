"use client";
// The panel over the toolbar with the student's own settings. What belongs to the companion's look and to the formats goes
// in as children, below the switch for teaching.
import type { ReactNode } from "react";
import { CloseButton } from "@/components/deck/ui";
import type { Prefs } from "@/lib/types";
import { words } from "./words";

interface Props { prefs: Prefs; onChange: (changes: Partial<Prefs>) => void; onClose: () => void; children?: ReactNode }

export function Settings({ prefs, onChange, onClose, children }: Props) {
  return (
    <section aria-label={words.settings} className="card-in absolute bottom-3 right-3 z-30 flex max-h-[calc(100%-24px)] w-[min(400px,calc(100%-24px))] flex-col overflow-hidden rounded-card bg-card text-ink shadow-card">
      <header className="flex items-center justify-between border-b border-line py-2 pl-5 pr-2">
        <h2 className="text-[15px] font-semibold">{words.settings}</h2>
        <CloseButton label={words.closeSettings} onClick={onClose} />
      </header>
      <div className="min-h-0 space-y-5 overflow-y-auto px-5 py-4">
        <label className="flex cursor-pointer items-start justify-between gap-4">
          <span>
            <span className="block text-[15px] font-semibold">{words.teaching}</span>
            <span className="mt-1 block text-sm leading-snug text-ink-dim">{words.teachingAbout}</span>
          </span>
          <input type="checkbox" role="switch" checked={prefs.teaching} onChange={(e) => onChange({ teaching: e.target.checked })} className="peer sr-only" />
          <span aria-hidden className="relative mt-0.5 h-6 w-10 shrink-0 rounded-full bg-line transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-card after:transition-transform peer-checked:bg-companion peer-checked:after:translate-x-4 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink" />
        </label>
        {children}
      </div>
    </section>
  );
}
