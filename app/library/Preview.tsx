"use client";
// What he wrote, as a preview in the library's list: the same text and maths as on the board, smaller.
import { Written } from "@/components/board/Written";
import type { SavedThing } from "@/lib/widgets/saved";

type Write = Extract<SavedThing, { type: "write" }>;
const STYLE: Record<Write["kind"], string> = {
  heading: "font-display text-[30px] leading-[1.1]",
  text: "text-[17px] leading-relaxed",
  formula: "text-[22px] [&_.katex-display]:m-0 [&_.katex-display]:text-left",
  note: "border-l-2 border-navy/20 pl-3 text-[16px] leading-relaxed text-navy/75",
};

export function Preview({ thing }: { thing: Write }) {
  return (
    <span className={`block max-h-full overflow-hidden text-navy ${STYLE[thing.kind]}`}>
      <Written item={{ type: "write", id: "preview", kind: thing.kind, text: thing.text, place: { where: "next", of: null, col: null, row: null, w: 12, h: null } }} />
    </span>
  );
}
