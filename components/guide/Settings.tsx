"use client";
// The panel over the corner keys with the student's own choices: how they want to be taught, what helps them learn, teaching
// on or off, the formats, and the companion's look. A tile on the canvas, its parts split by his dashed path.
import Link from "next/link";
import { useEffect, useEffectEvent, useRef } from "react";
import { FormatSwitches } from "@/components/deck/FormatSwitches";
import { usePanelFocus } from "@/components/deck/panel";
import { CloseButton } from "@/components/deck/ui";
import "@/components/decor/decor.css";
import type { PlayPrefs } from "@/lib/client/speech";
import { DEFAULT_LEARNING } from "@/lib/learning";
import { copy } from "@/lib/copy";
import { DEFAULT_LOOK, type Prefs } from "@/lib/types";
import { LearningChoices } from "./Learning";
import { MascotPicker } from "./MascotPicker";
import { PlaySettings } from "./PlaySettings";
import { Wishes } from "./Wishes";
import { words } from "./words";
import { TourAgain } from "@/components/tour/TourAgain";

/** The companion adds to the notes on the server, so what this page knows of them can be old. */
async function notesNow(): Promise<string | null> {
  const res = await fetch("/api/prefs").catch(() => null);
  return res?.ok ? ((await res.json()) as Prefs).wishes ?? "" : null;
}

/** Between the parts: his path, dashed. */
const PATH = "border-t-[1.5px] border-dashed border-ink/20";

interface Props {
  prefs: Prefs;
  onChange: (changes: Partial<Prefs>) => void;
  /** What the server has says something else. Only to show it, not to save it again. */
  onFresh: (prefs: Prefs) => void;
  onClose: () => void;
  /** Shows them the buttons on this slide (lib/tour/quick.ts). */
  onButtons: () => void;
  play: PlayPrefs;
  onPlay: (changes: Partial<PlayPrefs>) => void;
}

export function Settings({ prefs, onChange, onFresh, onClose, onButtons, play, onPlay }: Props) {
  const panel = useRef<HTMLElement>(null);
  usePanelFocus(panel);
  const take = useEffectEvent((wishes: string | null) => {
    if (wishes !== null && wishes !== (prefs.wishes ?? "")) onFresh({ ...prefs, wishes });
  });
  useEffect(() => {
    let gone = false;
    void notesNow().then((wishes) => { if (!gone) take(wishes); });
    return () => { gone = true; };
  }, []);
  return (
    <section ref={panel} tabIndex={-1} aria-label={words.settings} data-overlay className="quiet-focus tile card-in absolute bottom-3 right-3 z-30 flex max-h-[calc(100%-24px)] w-[min(340px,calc(100%-24px))] flex-col overflow-hidden text-ink">
      <header className="flex items-center justify-between border-b-[1.5px] border-ink/15 py-1.5 pl-5 pr-2">
        <h2 className="text-[15px] font-semibold">{words.settings}</h2>
        <TourAgain />
        <CloseButton label={words.closeSettings} onClick={onClose} />
      </header>
      <div className="min-h-0 overflow-y-auto px-3 py-3">
        <Wishes value={prefs.wishes ?? ""} onChange={(wishes) => onChange({ wishes })} />
        <div className={`mt-4 pt-3 ${PATH}`}><LearningChoices value={prefs.learning ?? DEFAULT_LEARNING} off={prefs.off} onChange={(learning) => onChange({ learning })} /></div>
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 px-2">
          <Link href="/recall" target="_blank" className="text-sm underline decoration-ink/30 underline-offset-4 hover:decoration-ink">{words.whatYouKnow}</Link>
          <button type="button" onClick={onButtons} className="cursor-pointer text-sm underline decoration-ink/30 underline-offset-4 hover:decoration-ink">{copy.tour.quick.again}</button>
        </p>
        <div className={`mt-4 pt-3 ${PATH}`}><PlaySettings value={play} onChange={onPlay} /></div>
        {/* Without the wishes: the companion may have noted something since, and an old copy would wipe it out. */}
        <div className={`mt-4 pt-3 ${PATH}`}><FormatSwitches value={prefs} onChange={({ teaching, off }) => onChange({ teaching, off })} /></div>
        <div className={`mt-4 px-2 pb-1 pt-3 ${PATH}`}>
          <h2 className="mb-2 text-sm font-semibold">{words.look}</h2>
          <MascotPicker value={prefs.look ?? DEFAULT_LOOK} onChange={(look) => onChange({ look })} />
        </div>
      </div>
    </section>
  );
}
