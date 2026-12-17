"use client";
// The panel over the toolbar with the student's own choices: teaching on or off, the formats, and the companion's look.
import { FormatSwitches } from "@/components/deck/FormatSwitches";
import { CloseButton } from "@/components/deck/ui";
import { DEFAULT_LOOK, type Prefs } from "@/lib/types";
import { MascotPicker } from "./MascotPicker";
import { words } from "./words";

export function Settings({ prefs, onChange, onClose }: { prefs: Prefs; onChange: (changes: Partial<Prefs>) => void; onClose: () => void }) {
  return (
    <section aria-label={words.settings} className="card-in absolute bottom-3 right-3 z-30 flex max-h-[calc(100%-24px)] w-[min(330px,calc(100%-24px))] flex-col overflow-hidden rounded-card bg-card text-ink shadow-card">
      <header className="flex items-center justify-between border-b border-line py-1.5 pl-5 pr-2">
        <h2 className="text-[15px] font-semibold">{words.settings}</h2>
        <CloseButton label={words.closeSettings} onClick={onClose} />
      </header>
      <div className="min-h-0 overflow-y-auto px-3 py-3">
        <FormatSwitches value={prefs} onChange={onChange} />
        <div className="mt-4 border-t border-line px-2 pt-3">
          <h2 className="mb-3 text-sm font-semibold">{words.look}</h2>
          <MascotPicker value={prefs.look ?? DEFAULT_LOOK} onChange={(look) => onChange({ look })} />
        </div>
      </div>
    </section>
  );
}
