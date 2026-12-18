"use client";
// The student's switches: the teaching itself, and every format a question can turn into. The deck keeps the values and
// draws the panel around them, because the companion's look is chosen in the same one.
import { useId, type ReactNode } from "react";
import { FORMAT_INFO, type FormatInfo } from "@/lib/formats";
import { FORMAT_NAMES, GROUP_NAMES, SWITCHES_TITLE } from "@/lib/interactions";
import { FORMATS, type Format, type Prefs } from "@/lib/types";
import { cx } from "./ui";

// COPY:
const text = {
  teaching: "Teach me on each slide",
  about: "What you switch off is never made or offered.",
  always: "Always on",
};

const GROUPS = Object.keys(GROUP_NAMES) as FormatInfo["group"][];
/** Showing something on the slide is how the companion talks, so there's nothing to switch off. */
const SWITCHED = FORMATS.filter((f) => f !== "show");

function Switch({ name, on, onFlip, note }: { name: string; on: boolean; onFlip?: () => void; note?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onFlip} disabled={!onFlip}
      className={cx("flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm", onFlip ? "cursor-pointer hover:bg-soft" : "cursor-default")}>
      <span className="min-w-0 flex-1">{name}</span>
      {note ? <span className="text-xs text-ink-dim">{note}</span> : (
        // Drawn in ink like the keys: filled when on, hollow when off.
        <span aria-hidden className={cx("relative h-[22px] w-10 shrink-0 rounded-full border-[1.5px] border-ink transition-colors", on ? "bg-ink" : "bg-card")}>
          <span className={cx("absolute left-[2px] top-[2px] size-[15px] rounded-full transition-[translate,background-color]", on ? "translate-x-[18px] bg-card" : "bg-ink/35")} />
        </span>
      )}
    </button>
  );
}

function Group({ name, children }: { name: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id}>
      <h3 id={id} className="px-2 pb-0.5 text-xs font-semibold text-ink-dim">{name}</h3>
      {children}
    </div>
  );
}

export function FormatSwitches({ value, onChange }: { value: Prefs; onChange: (p: Prefs) => void }) {
  const flip = (f: Format) =>
    onChange({ ...value, off: value.off.includes(f) ? value.off.filter((x) => x !== f) : [...value.off, f] });
  return (
    <section aria-label={SWITCHES_TITLE} className="space-y-3 text-ink">
      <Switch name={text.teaching} on={value.teaching} onFlip={() => onChange({ ...value, teaching: !value.teaching })} />
      <div className="border-t-[1.5px] border-dashed border-ink/20 px-2 pt-3">
        <h2 className="text-sm font-semibold">{SWITCHES_TITLE}</h2>
        <p className="text-xs text-ink-dim">{text.about}</p>
      </div>
      {GROUPS.map((group) => (
        <Group key={group} name={GROUP_NAMES[group]}>
          {SWITCHED.filter((f) => FORMAT_INFO[f].group === group).map((f) => f === "answer"
            ? <Switch key={f} name={FORMAT_NAMES[f]} on note={text.always} />
            : <Switch key={f} name={FORMAT_NAMES[f]} on={!value.off.includes(f)} onFlip={() => flip(f)} />)}
        </Group>
      ))}
    </section>
  );
}
