"use client";
// The panel over the toolbar with the student's own choices: how they want to be taught, teaching on or off, the formats, and
// the companion's look.
import { useEffect, useEffectEvent } from "react";
import { FormatSwitches } from "@/components/deck/FormatSwitches";
import { CloseButton } from "@/components/deck/ui";
import { DEFAULT_LOOK, type Prefs } from "@/lib/types";
import { MascotPicker } from "./MascotPicker";
import { Wishes } from "./Wishes";
import { words } from "./words";
import { TourAgain } from "@/components/tour/TourAgain";

/** The companion adds to the notes on the server, so what this page knows of them can be old. */
async function notesNow(): Promise<string | null> {
  const res = await fetch("/api/prefs").catch(() => null);
  return res?.ok ? ((await res.json()) as Prefs).wishes ?? "" : null;
}

interface Props {
  prefs: Prefs;
  onChange: (changes: Partial<Prefs>) => void;
  /** What the server has says something else. Only to show it, not to save it again. */
  onFresh: (prefs: Prefs) => void;
  onClose: () => void;
}

export function Settings({ prefs, onChange, onFresh, onClose }: Props) {
  const take = useEffectEvent((wishes: string | null) => {
    if (wishes !== null && wishes !== (prefs.wishes ?? "")) onFresh({ ...prefs, wishes });
  });
  useEffect(() => {
    let gone = false;
    void notesNow().then((wishes) => { if (!gone) take(wishes); });
    return () => { gone = true; };
  }, []);
  return (
    <section aria-label={words.settings} className="card-in absolute bottom-3 right-3 z-30 flex max-h-[calc(100%-24px)] w-[min(330px,calc(100%-24px))] flex-col overflow-hidden rounded-card bg-card text-ink shadow-card">
      <header className="flex items-center justify-between border-b border-line py-1.5 pl-5 pr-2">
        <h2 className="text-[15px] font-semibold">{words.settings}</h2>
        <TourAgain />
        <CloseButton label={words.closeSettings} onClick={onClose} />
      </header>
      <div className="min-h-0 overflow-y-auto px-3 py-3">
        <Wishes value={prefs.wishes ?? ""} onChange={(wishes) => onChange({ wishes })} />
        {/* Without the wishes: the companion may have noted something since, and an old copy would wipe it out. */}
        <div className="mt-4 border-t border-line pt-3"><FormatSwitches value={prefs} onChange={({ teaching, off }) => onChange({ teaching, off })} /></div>
        <div className="mt-4 border-t border-line px-2 pt-3">
          <h2 className="mb-3 text-sm font-semibold">{words.look}</h2>
          <MascotPicker value={prefs.look ?? DEFAULT_LOOK} onChange={(look) => onChange({ look })} />
        </div>
      </div>
    </section>
  );
}
