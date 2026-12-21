"use client";
// How they like to learn: how fast he goes, whether pictures help them most, and what they like to learn with. He leans
// towards it and still does anything they ask for. lib/learning.ts has the list and writes what he reads about it.
import { useId } from "react";
import { cx, Icon } from "@/components/deck/ui";
import { FORMAT_NAMES, GROUP_NAMES, SWITCHES_TITLE } from "@/lib/interactions";
import { groupOf, isTicked, KIND_GROUPS, KINDS, PACES, WIDGET_NAMES, withTick, type Kind, type Learning } from "@/lib/learning";
import type { Format } from "@/lib/types";
import { Choice } from "./PlaySettings";
import { words } from "./words";

const nameOf = (k: Kind) => (k.from === "format" ? FORMAT_NAMES[k.id] : WIDGET_NAMES[k.id]);
const groupName = (g: (typeof KIND_GROUPS)[number]) => (g === "board" ? words.onBoard : GROUP_NAMES[g]);

/** A kind can't be made when its format is off, and a widget only appears on a board. */
const isOff = (k: Kind, off: Format[]) => off.includes(k.from === "format" ? k.id : "board");

function Kinds({ value, off, onChange }: { value: Learning; off: Format[]; onChange: (l: Learning) => void }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="grid gap-2 px-2">
      <div>
        <h3 id={id} className="text-xs font-semibold text-ink-dim">{words.kindsLabel}</h3>
        <p className="text-xs text-ink-dim">{words.kindsAbout}</p>
      </div>
      {KIND_GROUPS.map((g) => (
        <div key={g}>
          <h4 className="pb-1 text-xs text-ink-dim">{groupName(g)}</h4>
          <div className="flex flex-wrap gap-1.5">
            {KINDS.filter((k) => groupOf(k) === g).map((k) => {
              const on = isTicked(value, k), shut = isOff(k, off);
              return (
                // Ticked in the student's colour, as the persona buttons above are when chosen.
                <button key={`${k.from}:${k.id}`} type="button" role="checkbox" aria-checked={on} disabled={shut} title={shut ? words.kindOff(SWITCHES_TITLE) : undefined}
                  onClick={() => onChange(withTick(value, k, !on))}
                  className={cx("inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 text-sm font-medium",
                    shut ? "cursor-default bg-soft text-ink-dim line-through" : on ? "cursor-pointer bg-you" : "cursor-pointer bg-soft text-ink-dim hover:bg-line")}>
                  {on && !shut && <Icon name="check" size={14} />}
                  {nameOf(k)}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function LearningChoices({ value, off, onChange }: { value: Learning; off: Format[]; onChange: (l: Learning) => void }) {
  return (
    <section aria-label={words.learning} className="grid gap-3 text-ink">
      <div className="px-2">
        <h2 className="text-sm font-semibold">{words.learning}</h2>
        <p className="text-xs text-ink-dim">{words.learningAbout}</p>
      </div>
      <div className="grid gap-1">
        <Choice label={words.paceLabel} value={value.pace} options={[...PACES]} names={words.paces} onPick={(pace) => onChange({ ...value, pace })} />
        {words.paceAbout[value.pace] && <p className="px-2 text-xs text-ink-dim">{words.paceAbout[value.pace]}</p>}
      </div>
      <div className="grid gap-1">
        <Choice label={words.visualLabel} value={value.visual ? "yes" : "no"} options={["yes", "no"]} names={words.visual} onPick={(v) => onChange({ ...value, visual: v === "yes" })} />
        {value.visual && <p className="px-2 text-xs text-ink-dim">{words.visualAbout}</p>}
      </div>
      <Kinds value={value} off={off} onChange={onChange} />
    </section>
  );
}
