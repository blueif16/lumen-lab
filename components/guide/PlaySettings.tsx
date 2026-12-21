"use client";
// Play or step by step, the pause after each step, and how fast he talks. Kept in this browser (lib/client/speech.ts).
import { useId } from "react";
import { cx } from "@/components/deck/ui";
import { copy } from "@/lib/copy";
import { PAUSE_MS, SPEED, type PlayPrefs } from "@/lib/client/speech";

const text = copy.play;

/** One of a few, side by side. The one chosen is filled in ink, like a switch that's on. */
function Choice<T extends string>({ label, shown = true, value, options, names, onPick }: { label: string; shown?: boolean; value: T; options: T[]; names: Record<T, string>; onPick: (v: T) => void }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-labelledby={id} className="grid gap-1 px-2">
      <h3 id={id} className={shown ? "text-xs font-semibold text-ink-dim" : "sr-only"}>{label}</h3>
      <div className="flex gap-1">
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={o === value} onClick={() => onPick(o)}
            className={cx("h-8 min-w-0 flex-1 cursor-pointer rounded-md border-[1.5px] px-2 text-sm", o === value ? "border-ink bg-ink text-card" : "border-ink/25 text-ink hover:bg-soft")}>
            {names[o]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PlaySettings({ value, onChange }: { value: PlayPrefs; onChange: (changes: Partial<PlayPrefs>) => void }) {
  return (
    <section aria-label={text.title} className="grid gap-3 text-ink">
      <div className="px-2">
        <h2 className="text-sm font-semibold">{text.title}</h2>
        <p className="text-xs text-ink-dim">{text.about}</p>
      </div>
      <Choice label={text.title} shown={false} value={value.play ? "play" : "step"} options={["step", "play"]} names={text.modes} onPick={(mode) => onChange({ play: mode === "play" })} />
      <Choice label={text.pauseLabel} value={value.pause} options={Object.keys(PAUSE_MS) as PlayPrefs["pause"][]} names={text.pauses} onPick={(pause) => onChange({ pause })} />
      <Choice label={text.speedLabel} value={value.speed} options={Object.keys(SPEED) as PlayPrefs["speed"][]} names={text.speeds} onPick={(speed) => onChange({ speed })} />
    </section>
  );
}
