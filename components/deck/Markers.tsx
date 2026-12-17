"use client";
// Every spot the student asked about stays marked: a line under the words, and a tab beside it in the slide's margin that
// shows how the question stands. Either one opens what came of it.
import { Fragment, useMemo } from "react";
import { words as own } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import { outcome, outputKinds, slidesOf, type Exchange, type News, type OutputKind, type Outcome } from "@/lib/client/session-store";
import { inkPath } from "@/lib/ink";
import { CANVAS, type BBox, type TreeNode } from "@/lib/types";
import { OutputIcon, TONE } from "./OutputIcon";
import { fitCanvas, onStage, placeTabs, type Size } from "./place";
import { cx, Icon } from "./ui";

const ICON = 16;
const PAD = 6;
const GAP = 5;
const COUNT = 11;

/** What it says to a screen reader and on hover. An answer that's ready counts while the slides are still coming. */
export function markerWords({ state, slides, answered }: Outcome): string {
  const { marker } = copy;
  const words = {
    working: marker.working, answerReady: marker.answerReady, shown: own.markerShown, building: marker.building(slides),
    slidesReady: marker.slidesReady(slides), failed: marker.failed,
  }[state];
  return answered && (state === "building" || state === "slidesReady") ? `${marker.answerReady}. ${words}` : words;
}

const question = ({ ask }: Exchange) => [ask.preset && copy.presets[ask.preset], ask.question].filter(Boolean).join(" ");

function iconState(x: Exchange, kind: OutputKind, failed: boolean): TreeNode["status"] {
  if (failed) return "failed";
  if (kind === "show") return x.shown ? "ready" : "pending";
  if (kind === "text") return x.answer?.status === "ready" ? "ready" : x.answer?.status === "failed" ? "failed" : "pending";
  const all = slidesOf(x).map((c) => c.status);
  return all.includes("pending") ? "pending" : all.includes("ready") ? "ready" : "failed";
}

interface Props {
  /** Everything asked on this slide, oldest first. */
  list: Exchange[];
  stage: Size;
  /** The course's slide margin, in canvas pixels. */
  margin: number;
  /** The one whose results are open. */
  openKey: string | null;
  onPick: (key: string) => void;
}

export function Markers({ list, stage, margin, openKey, onPick }: Props) {
  const tabs = useMemo(() => {
    const slide = fitCanvas(stage);
    const room = slide.x + (margin * slide.w) / CANVAS.width - 4;
    const marked = list.filter((x) => x.ask.selection.bbox).map((x) => {
      const now = outcome(x);
      const all = outputKinds(x);
      const width = (icons: number, count: boolean) => PAD * 2 + Math.max(icons, 1) * (ICON + GAP) - GAP + (count ? COUNT : 0);
      // A small window has a small margin: first the number goes, then all but the last icon. Its label always says everything.
      const count = now.slides > 1 && width(all.length, true) <= room ? now.slides : null;
      const kinds = width(all.length, false) <= room ? all : all.slice(-1);
      return { x, now, kinds, count, w: width(kinds.length, !!count), anchor: onStage(x.ask.selection.bbox as BBox, slide) };
    });
    const places = placeTabs(marked, stage);
    return marked.map((m, i) => ({ ...m, place: places[i] }));
  }, [list, stage, margin]);

  const slide = fitCanvas(stage);
  return (
    // Only the tabs and the lines take the pointer. The slide under the rest of this layer can be selected as always.
    <div className="pointer-events-none absolute inset-0 z-10">
      {tabs.map(({ x, now, kinds, count, anchor, place }) => {
        const failed = now.state === "failed";
        const result = ({ answerReady: "text", shown: "show", slidesReady: "slide", working: null, building: null, failed: null } as const)[now.state];
        const words = markerWords(now);
        return (
          <Fragment key={x.key}>
            <button type="button" data-marker={now.state} aria-expanded={openKey === x.key} aria-label={`${words}: ${question(x)}`} title={words}
              onClick={() => onPick(x.key)}
              style={{ left: place.x, top: place.y, width: place.w, height: place.h }}
              className={cx("on-tab card-in pointer-events-auto absolute flex cursor-pointer overflow-hidden rounded-[5px] text-ink shadow-[0_1px_4px_rgb(29_35_80/0.35)] ring-1 ring-card hover:brightness-95",
                failed ? "bg-failed" : "bg-you")}>
              {!kinds.length && <span className="grid h-full flex-1 place-items-center">{failed ? <Icon name="close" size={14} /> : <span className="size-2 rounded-full bg-current motion-safe:animate-pulse" />}</span>}
              {kinds.map((k) => {
                const state = iconState(x, k, failed);
                // Yellow while it's the student's question, then the colour of what came back.
                return (
                  <span key={k} className={cx("flex h-full flex-1 items-center justify-center gap-1", state === "ready" && TONE[k].fill, state === "failed" && "bg-failed")}>
                    <OutputIcon kind={k} state={state} size={ICON} className={k === "text" && state === "pending" ? "motion-safe:animate-pulse" : undefined} />
                    {k === "slide" && count && <span className="text-[12px] font-semibold leading-none">{count}</span>}
                  </span>
                );
              })}
            </button>
            {/* In the space under the line of text, where only the tails of letters reach. */}
            {x.ask.selection.strokes ? (
              // A drawing stays where it was made, fainter than when its card is open.
              <svg aria-hidden data-spot viewBox={`0 0 ${CANVAS.width} ${CANVAS.height}`} fill="none" strokeLinecap="round" strokeLinejoin="round"
                style={{ left: slide.x, top: slide.y, width: slide.w, height: slide.h }} className="spot-ink absolute">
                <path d={inkPath(x.ask.selection.strokes)} vectorEffect="non-scaling-stroke" strokeWidth={3} pointerEvents="stroke" onClick={() => onPick(x.key)}
                  className={cx("cursor-pointer", result ? TONE[result].line : failed ? "stroke-failed" : "stroke-you motion-safe:animate-pulse")} />
              </svg>
            ) : <><span aria-hidden data-spot onClick={() => onPick(x.key)} style={{ left: anchor.x, top: anchor.y + anchor.h - 2, width: anchor.w }}
              className="spot pointer-events-auto absolute h-[7px] cursor-pointer">
              <span className={cx("block h-[2.5px] rounded-full", result ? TONE[result].fill : failed ? "bg-failed" : "bg-you motion-safe:animate-pulse")} />
            </span>
            <span aria-hidden className="spot-box" style={{ left: anchor.x - 4, top: anchor.y - 3, width: anchor.w + 8, height: anchor.h + 6 }} /></>}
          </Fragment>
        );
      })}
    </div>
  );
}

/** Says out loud what a marker in view has just started to show. Stays mounted, and moving between slides doesn't repeat it. */
export function MarkerVoice({ news }: { news: News[] }) {
  const last = news.at(-1);
  const { marker } = copy;
  const words = last?.by === "marker"
    ? { answer: marker.answerReady, shown: own.markerShown, slides: marker.slidesReady(last.slides.length), failed: marker.failed }[last.kind] : null;
  return <div role="status" className="sr-only">{words && <span key={last!.id}>{words}</span>}</div>;
}
