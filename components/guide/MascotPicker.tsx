"use client";
// Choosing the companion's shape and colour. It belongs in the same panel as the format switches.
import { MASCOT_COLORS, MASCOT_SHAPES, type MascotLook } from "@/lib/types";
import { Mascot, MASCOT_COLOR, MascotStyle } from "./Mascot";

// COPY: both, for lib/copy.ts
const SHAPE_NAME: Record<MascotLook["shape"], string> = { drop: "Drop", arrow: "Arrow", glance: "Glance" };
const COLOR_NAME: Record<MascotLook["color"], string> = { purple: "Purple", pink: "Pink", slate: "Slate", sand: "Sand" };

const ring = "has-checked:border-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink";

export function MascotPicker({ value, onChange }: { value: MascotLook; onChange: (look: MascotLook) => void }) {
  return (
    <MascotStyle look={value}>
      <fieldset className="flex gap-2">
        <legend className="mb-2 text-sm font-semibold">Shape</legend>
        {MASCOT_SHAPES.map((shape) => (
          <label key={shape} className={`grid w-20 cursor-pointer justify-items-center gap-1.5 rounded-md border-2 border-transparent bg-soft px-2 py-2.5 text-[13px] ${ring}`}>
            <input type="radio" name="mascot-shape" className="sr-only" checked={value.shape === shape} onChange={() => onChange({ ...value, shape })} />
            <Mascot face="attentive" shape={shape} size={40} />{SHAPE_NAME[shape]}
          </label>
        ))}
      </fieldset>
      <fieldset className="mt-4 flex gap-2">
        <legend className="mb-2 text-sm font-semibold">Colour</legend>
        {MASCOT_COLORS.map((color) => (
          <label key={color} title={COLOR_NAME[color]} className={`grid size-11 cursor-pointer place-items-center rounded-full border-2 border-transparent ${ring}`}>
            <input type="radio" name="mascot-color" className="sr-only" aria-label={COLOR_NAME[color]} checked={value.color === color} onChange={() => onChange({ ...value, color })} />
            <span className="size-8 rounded-full" style={{ background: MASCOT_COLOR[color] }} />
          </label>
        ))}
      </fieldset>
    </MascotStyle>
  );
}
