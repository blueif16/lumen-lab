"use client";
// Play or step by step, the pause after each step, how fast he talks and in whose voice. Kept in this browser
// (lib/client/speech.ts).
import { useId } from "react";
import { cx } from "@/components/deck/ui";
import { copy } from "@/lib/copy";
import { PAUSE_MS, SPEED, type PlayPrefs } from "@/lib/client/speech";
import { useTouch } from "@/lib/client/touch";
import { VOICE_IDS, voiceIdOf, type VoiceId } from "@/lib/voices";

const text = copy.play;

/** One of a few, side by side. The one chosen is filled in ink, like a switch that's on. Learning.tsx uses it too. */
export function Choice<T extends string>({ label, shown = true, value, options, names, onPick }: { label: string; shown?: boolean; value: T; options: T[]; names: Record<T, string>; onPick: (v: T) => void }) {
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

/** Whose voice: one list, each option a name and a few words about how it sounds. */
function VoicePick({ value, onPick }: { value: VoiceId; onPick: (v: VoiceId) => void }) {
  const id = useId();
  return (
    <div className="grid gap-1 px-2">
      <label htmlFor={id} className="text-xs font-semibold text-ink-dim">{text.voiceLabel}</label>
      <select id={id} value={value} onChange={(e) => onPick(voiceIdOf(e.target.value))}
        className="h-8 w-full min-w-0 cursor-pointer rounded-md border-[1.5px] border-ink/25 bg-card px-1.5 text-sm text-ink hover:bg-soft">
        {VOICE_IDS.map((v) => <option key={v} value={v}>{text.voices[v]}</option>)}
      </select>
    </div>
  );
}

export function PlaySettings({ value, onChange }: { value: PlayPrefs; onChange: (changes: Partial<PlayPrefs>) => void }) {
  const touch = useTouch();
  return (
    <section aria-label={text.title} className="grid gap-3 text-ink">
      <div className="px-2">
        <h2 className="text-sm font-semibold">{text.title}</h2>
        <p className="text-xs text-ink-dim">{text.about}{!touch && ` ${text.aboutKeys}`}</p>
      </div>
      <Choice label={text.title} shown={false} value={value.play ? "play" : "step"} options={["step", "play"]} names={text.modes} onPick={(mode) => onChange({ play: mode === "play" })} />
      <Choice label={text.pauseLabel} value={value.pause} options={Object.keys(PAUSE_MS) as PlayPrefs["pause"][]} names={text.pauses} onPick={(pause) => onChange({ pause })} />
      <Choice label={text.speedLabel} value={value.speed} options={Object.keys(SPEED) as PlayPrefs["speed"][]} names={text.speeds} onPick={(speed) => onChange({ speed })} />
      <VoicePick value={value.voice} onPick={(voice) => onChange({ voice })} />
    </section>
  );
}
