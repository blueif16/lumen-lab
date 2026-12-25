"use client";
// A card laid next to what the student pointed at, with a short marker line joining the two. It's a tile on the canvas: an
// ink edge and a flat thickness under it.
import "@/components/decor/decor.css";
import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import type { BBox } from "@/lib/types";
import { usePanelFocus } from "./panel";
import { fitCanvas, onStage, placeCard, type Placement, type Size } from "./place";
import { cx } from "./ui";

const MARGIN = 12;
const GAP = 24;
/** How far SlideFrame draws its marker outside the selection. */
const MARK = { x: 8, y: 6 };

interface BesideProps extends ComponentProps<"div"> {
  /** An answer's card, so that the companion can keep off it. */
  "data-card"?: boolean;
  stage: Size;
  /** null: about the whole slide, so it sits in the corner above the Ask button. */
  bbox: BBox | null;
  width: number;
  /** Height to look for when choosing a side, for cards that are going to grow. */
  reserve?: number;
}

export function Beside({ stage, bbox, width, reserve, className, children, ...props }: BesideProps) {
  const ref = useRef<HTMLDivElement>(null);
  usePanelFocus(ref);
  const [place, setPlace] = useState<Placement | null>(null);
  const w = Math.min(width, stage.w - MARGIN * 2);
  const [x0, y0, x1, y1] = bbox ?? [0, 0, 0, 0];
  const whole = bbox === null;

  useLayoutEffect(() => {
    const card = ref.current!;
    const update = () => setPlace((now) => {
      const size = { w, h: card.offsetHeight };
      if (whole) {
        return {
          x: stage.w - MARGIN - w, y: Math.max(MARGIN, stage.h - MARGIN - size.h), side: "above",
          maxHeight: stage.h - MARGIN * 2, clear: false,
        };
      }
      const anchor = onStage([x0, y0, x1, y1], fitCanvas(stage));
      return placeCard({ anchor, size, stage, reserve, keep: now?.side, gap: GAP, margin: MARGIN });
    });
    // Runs once straight away, then whenever the card grows, always before the page is painted.
    const observer = new ResizeObserver(update);
    observer.observe(card);
    return () => observer.disconnect();
  }, [stage, whole, x0, y0, x1, y1, w, reserve]);

  return (
    <>
      {place?.clear && bbox && <Tether stage={stage} bbox={bbox} place={place} width={w} />}
      <div {...props} ref={ref} tabIndex={-1}
        className={cx("quiet-focus tile absolute z-20 flex flex-col overflow-hidden text-ink", className)}
        // Not visibility: a hidden text box can't take the focus.
        style={{ width: w, left: place?.x ?? 0, top: place?.y ?? 0, maxHeight: place?.maxHeight, opacity: place ? undefined : 0 }}>
        {children}
      </div>
    </>
  );
}

function Tether({ stage, bbox, place, width }: { stage: Size; bbox: BBox; place: Placement; width: number }) {
  const a = onStage(bbox, fitCanvas(stage));
  const beside = place.side === "right" || place.side === "left";
  const length = GAP - (beside ? MARK.x : MARK.y);
  // Level with the selection's middle, but never past the card's rounded corner.
  const along = beside
    ? Math.max(place.y + 20, Math.min(a.y + a.h / 2, place.y + 60))
    : Math.max(place.x + 20, Math.min(a.x + a.w / 2, place.x + width - 20));
  const from = place.side === "right" ? a.x + a.w + MARK.x : place.side === "left" ? a.x - GAP
    : place.side === "below" ? a.y + a.h + MARK.y : a.y - GAP;
  // When the card had to slide along the edge, the two no longer line up, and a line would point at nothing.
  const meets = beside ? along <= a.y + a.h + MARK.y && along >= a.y - MARK.y : along <= a.x + a.w + MARK.x && along >= a.x - MARK.x;
  if (!meets) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute z-20 bg-you"
      style={beside ? { left: from, top: along - 1.5, width: length, height: 3 } : { left: along - 1.5, top: from, width: 3, height: length }} />
  );
}
