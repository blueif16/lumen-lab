// What the companion draws over the slide: a ring, a line under words, a path from one thing to another, or everything else
// made darker. In the colour of the lesson or of an answer, with a white edge so it also shows on a dark slide.
import { fitCanvas, onStage, type Size } from "@/components/deck/place";
import type { Aim } from "@/lib/lesson/loop";
import { around, traceOf, underlineOf } from "./place";

export function Marks({ aim: { move, at, to }, stage }: { aim: Aim; stage: Size }) {
  if (!at || move === "point" || move === "none") return null;
  const slide = fitCanvas(stage);
  const r = onStage(at.bbox, slide);
  const w = Math.max(3, Math.min(5, slide.w * 0.003));
  const line = (d: string, className: string) => (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} pathLength={1} className={className} stroke="#fff" strokeOpacity={0.85} strokeWidth={w + 3} />
      <path d={d} pathLength={1} className={className} stroke="var(--color-track)" strokeWidth={w} />
    </g>
  );
  const box = around(r, slide, stage);
  const round = Math.min(slide.w * 0.008, box.h / 2, box.w / 2);
  const ring = `M${box.x + box.w / 2} ${box.y}H${box.x + round}a${round} ${round} 0 0 0 ${-round} ${round}V${box.y + box.h - round}a${round} ${round} 0 0 0 ${round} ${round}H${box.x + box.w - round}a${round} ${round} 0 0 0 ${round} ${-round}V${box.y + round}a${round} ${round} 0 0 0 ${-round} ${-round}Z`;
  const straight = ({ from, to }: ReturnType<typeof underlineOf>) => `M${from.x} ${from.y}L${to.x} ${to.y}`;

  return (
    <svg aria-hidden data-move={move} width={stage.w} height={stage.h} className="absolute inset-0">
      {move === "ring" && line(ring, "guide-line")}
      {move === "underline" && line(straight(underlineOf(r, slide)), "guide-line")}
      {move === "trace" && to && line(straight(traceOf(r, onStage(to.bbox, slide))), "guide-line guide-trace")}
      {move === "spotlight" && <path d={`M${slide.x} ${slide.y}h${slide.w}v${slide.h}h${-slide.w}Z${ring}`} fillRule="evenodd" fill="var(--color-ink)" fillOpacity={0.42} className="guide-dim" />}
    </svg>
  );
}
