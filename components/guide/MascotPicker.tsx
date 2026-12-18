"use client";
// Choosing the companion's shape and colour. He stands large on his own bit of canvas, and the choices under him are keys:
// the one picked is pressed in.
import "@/components/decor/decor.css";
import { copy } from "@/lib/copy";
import { MASCOT_COLORS, MASCOT_SHAPES, type MascotLook } from "@/lib/types";
import { Mascot, MASCOT_COLOR, MascotStyle } from "./Mascot";

const focus = "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink";

export function MascotPicker({ value, onChange }: { value: MascotLook; onChange: (look: MascotLook) => void }) {
  return (
    <MascotStyle look={value}>
      {/* His stage: the canvas he lives on, with him on it the way he'll look on the slide. */}
      <div aria-hidden className="decor-dots relative grid h-28 place-items-center overflow-hidden rounded-[10px] border-[1.5px] border-ink/20">
        <Mascot face="attentive" shape={value.shape} size={76} />
      </div>
      <fieldset className="mt-3 grid grid-cols-3 gap-2">
        <legend className="mb-2 text-xs font-semibold text-ink-dim">{copy.around.shape}</legend>
        {MASCOT_SHAPES.map((shape) => (
          <label key={shape} className={`key grid cursor-pointer justify-items-center gap-1 rounded-[10px] bg-card px-2 pb-2 pt-2.5 text-[13px] hover:bg-soft has-checked:bg-soft has-checked:font-semibold ${focus}`}>
            <input type="radio" name="mascot-shape" className="sr-only" checked={value.shape === shape} onChange={() => onChange({ ...value, shape })} />
            <Mascot face="attentive" shape={shape} size={34} />{copy.around.shapes[shape]}
          </label>
        ))}
      </fieldset>
      <fieldset className="mt-3 flex gap-2.5">
        <legend className="mb-2 text-xs font-semibold text-ink-dim">{copy.around.colour}</legend>
        {MASCOT_COLORS.map((color) => (
          <label key={color} title={copy.around.colours[color]} className={`key grid size-10 cursor-pointer place-items-center rounded-full bg-card hover:bg-soft has-checked:bg-soft ${focus}`}>
            <input type="radio" name="mascot-color" className="sr-only" aria-label={copy.around.colours[color]} checked={value.color === color} onChange={() => onChange({ ...value, color })} />
            <span className={`size-6 rounded-full ${value.color === color ? "border-2 border-ink" : "border-[1.5px] border-ink/30"}`} style={{ background: MASCOT_COLOR[color] }} />
          </label>
        ))}
      </fieldset>
    </MascotStyle>
  );
}
