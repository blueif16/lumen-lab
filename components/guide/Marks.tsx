// What the companion draws over the slide: a ring, a line under words, a path from one thing to another, or everything else
// made darker. One with a step, or several at once with a word or a number beside each. In the colour of the lesson or of an
// answer, with a white edge so it also shows on a dark slide.
import type { CSSProperties } from "react";
import { fitCanvas, onStage, type Rect, type Size } from "@/components/deck/place";
import { aimOf, findTarget, type Aim } from "@/lib/lesson/loop";
import type { FrameTarget, LessonStep } from "@/lib/types";
import { around, traceOf, underlineOf } from "./place";

export interface Mark extends Aim { text?: string | null }

/** Everything a step with "draw" marks. Whatever isn't on the slide any more is left out. */
export function marksOf(step: LessonStep, targets: FrameTarget[] | undefined, told?: FrameTarget[]): Mark[] {
  if (step.act?.type !== "draw" || !targets) return [];
  return step.act.marks.flatMap(({ move, at, to, text }) => {
    const aim = aimOf({ ...step, move, at, to }, targets, told);
    // A path without its other end says nothing, and neither does the word beside it.
    return !aim.at || (move === "trace" && !findTarget(step, to, targets, told)) ? [] : [{ ...aim, text }];
  });
}

/** What a mark's word stands beside: the thing, or the middle of a path. */
export function placeOf({ at, to, move }: Mark, stage: Size): Rect {
  const slide = fitCanvas(stage);
  const a = onStage(at!.bbox, slide);
  if (move !== "trace" || !to) return a;
  const line = traceOf(a, onStage(to.bbox, slide));
  return { x: (line.from.x + line.to.x) / 2, y: (line.from.y + line.to.y) / 2, w: 0, h: 0 };
}

interface Props {
  marks: Mark[];
  stage: Size;
  /** Where the words go, one for each mark that has some. Missing until they've been measured. */
  labels: Rect[];
  /** Everything on the slide, so that a ring doesn't run through what is beside its thing. */
  others: Rect[];
  fontSize: number;
}

export function Marks({ marks, stage, labels, others, fontSize }: Props) {
  const slide = fitCanvas(stage);
  const w = Math.max(3, Math.min(5, slide.w * 0.003));
  const line = (d: string, className = "guide-line") => (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} pathLength={1} className={className} stroke="#fff" strokeOpacity={0.85} strokeWidth={w + 3} />
      <path d={d} pathLength={1} className={className} stroke="var(--color-track)" strokeWidth={w} />
    </g>
  );
  const straight = ({ from, to }: ReturnType<typeof underlineOf>) => `M${from.x} ${from.y}L${to.x} ${to.y}`;
  const draw = ({ move, at, to, text }: Mark) => {
    const r = onStage(at!.bbox, slide);
    const box = around(r, slide, stage, others);
    const round = Math.min(slide.w * 0.008, box.h / 2, box.w / 2);
    const ring = `M${box.x + box.w / 2} ${box.y}H${box.x + round}a${round} ${round} 0 0 0 ${-round} ${round}V${box.y + box.h - round}a${round} ${round} 0 0 0 ${round} ${round}H${box.x + box.w - round}a${round} ${round} 0 0 0 ${round} ${-round}V${box.y + round}a${round} ${round} 0 0 0 ${-round} ${-round}Z`;
    switch (move) {
      case "ring": return line(ring);
      case "underline": return line(straight(underlineOf(r, slide)));
      case "trace": return to && line(straight(traceOf(r, onStage(to.bbox, slide))), marks.length > 1 ? "guide-line" : "guide-line guide-trace");
      case "spotlight": return <path d={`M${slide.x} ${slide.y}h${slide.w}v${slide.h}h${-slide.w}Z${ring}`} fillRule="evenodd" fill="var(--color-ink)" fillOpacity={0.42} className="guide-dim" />;
      // The cursor does the pointing. Among several marks it can only be at one of them, so a short line does it for the others.
      case "point": return text !== undefined && line(`M${r.x - w * 2} ${r.y}V${r.y + r.h}`);
      case "none": return null;
    }
  };
  const worded = marks.filter((m) => m.text);

  return (
    <>
      <svg aria-hidden data-move={marks[0]?.move} width={stage.w} height={stage.h} className="absolute inset-0">
        {marks.map((m, i) => <g key={i} style={{ "--i": i } as CSSProperties}>{draw(m)}</g>)}
      </svg>
      {worded.map((m, i) => (
        <span key={i} data-label className="guide-label absolute grid max-w-[14em] place-items-center rounded-md border-2 border-(--color-track) bg-card px-1.5 py-0.5 text-center font-semibold leading-tight text-ink shadow-card [overflow-wrap:anywhere]"
          style={{ left: labels[i]?.x ?? 0, top: labels[i]?.y ?? 0, minWidth: "1.7em", width: "max-content", fontSize: fontSize * 0.92, visibility: labels[i] ? undefined : "hidden", "--i": marks.indexOf(m) } as CSSProperties}>
          {m.text}
        </span>
      ))}
    </>
  );
}
