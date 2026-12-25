"use client";
// What he wrote or what was drawn, as a preview in the library's list: the same as on the board, smaller.
import "@/components/board/board.css";
import { Drawing } from "@/components/board/Drawing";
import { Written } from "@/components/board/Written";
import { layoutSketch } from "@/lib/board/sketch";
import { sketchOf, type SavedThing } from "@/lib/widgets/saved";

type Shown = Exclude<SavedThing, { type: "widget" }>;
const STYLE: Record<Extract<Shown, { type: "write" }>["kind"], string> = {
  heading: "font-display text-[30px] leading-[1.1]",
  text: "text-[17px] leading-relaxed",
  formula: "text-[22px] [&_.katex-display]:m-0 [&_.katex-display]:text-left",
  note: "border-l-2 border-navy/20 pl-3 text-[16px] leading-relaxed text-navy/75",
};

export function Preview({ thing }: { thing: Shown }) {
  if (thing.type === "sketch") {
    const sketch = sketchOf(thing), { box, fit } = layoutSketch(sketch);
    // The whole of it, as big as it fits: a drawing takes its height from its width.
    return (
      <span className="grid h-full place-items-center [container-type:size]">
        <span className="block" style={{ width: `min(100cqw, ${((fit / box.h) * 100).toFixed(2)}cqh)` }}><Drawing sketch={sketch} /></span>
      </span>
    );
  }
  return (
    <span className={`block max-h-full overflow-hidden text-navy ${STYLE[thing.kind]}`}>
      <Written item={{ type: "write", id: "preview", kind: thing.kind, text: thing.text, place: { where: "next", of: null, col: null, row: null, w: 12, h: null } }} />
    </span>
  );
}
