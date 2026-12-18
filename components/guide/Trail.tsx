"use client";
// What stays on the slide while he answers a question: a yellow ring where the student asked, and the number of every step
// of the answer so far on the thing it was about. The bubble goes with him, so this is what shows the answer as one.
import { fitCanvas, onStage, type Size } from "@/components/deck/place";
import { cx } from "@/components/deck/ui";
import type { BBox } from "@/lib/types";
import { around } from "./place";

/** One thing the answer has been about, with the numbers of its steps there. */
export interface TrailMark { bbox: BBox; numbers: number[]; isNow: boolean }

export function Trail({ marks, asked, stage }: { marks: TrailMark[]; asked: BBox | null; stage: Size }) {
  const slide = fitCanvas(stage);
  const ring = asked && around(onStage(asked, slide), slide, stage);
  return (
    <div aria-hidden data-trail className="pointer-events-none absolute inset-0">
      {ring && <div data-asked-here className="absolute rounded-md border-2 border-you shadow-[0_0_0_2px_rgb(255_255_255/0.8)]" style={{ left: ring.x, top: ring.y, width: ring.w, height: ring.h }} />}
      {marks.map(({ bbox, numbers, isNow }) => {
        const r = around(onStage(bbox, slide), slide, stage);
        return (
          <span key={String(bbox)} data-trail-mark={numbers.join(" ")}
            className={cx("guide-trail absolute grid h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-(--color-track) px-1.5 text-[13px] font-bold leading-none text-ink shadow-card", !isNow && "opacity-55")}
            style={{ left: r.x, top: r.y }}>
            {numbers.join(" ")}
          </span>
        );
      })}
    </div>
  );
}
