"use client";
// The box on the front page: the tour's own lesson (/tour), step by step with him. Until somebody presses it, it's a picture of
// that lesson with the tour's first card on it, so looking at the page makes nothing, asks for nothing and books nothing on
// their day. The press makes the lesson, and he starts teaching in the same place. On a phone the deck would be too small to use
// there, so the phone gets the scene of him teaching.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { framesForbidden } from "@/components/frame/navigation";
import { TeachScene } from "@/components/site/Scenes";
import { useWide } from "@/components/site/wide";
import { Card, goButton } from "@/components/tour/Card";
import { isTouch } from "@/lib/client/touch";
import { copy } from "@/lib/copy";
import { beginTour } from "@/lib/tour/begin";
import { TOUR_BOX, TOUR_READY } from "@/lib/tour/box";
import { startTour } from "@/lib/tour/steps";

/** The app in the box is laid out as on a screen this wide and scaled down, so it looks as it does full size and nothing is cut off. */
const W = 1180, H = 708;
/** The picture of it, taken by tools/front-clips/still.mjs. */
const STILL = "/front/lesson.webp";
/** A lesson that never says it's drawn is shown all the same. */
const LONGEST_WAIT_MS = 15_000;
const FIRST = startTour("", "", 0);
const words = copy.tour;

export function LessonBox() {
  const wide = useWide();
  return (
    <div className="deck-stack mr-[18px] mb-[18px]">
      {wide ? <Box /> : <TeachScene className="max-w-none! rounded-[14px] border-[3px]" />}
    </div>
  );
}

type Stage = { at: "still"; problem?: string; again?: boolean } | { at: "opening"; preparing?: boolean; sessionId?: string } | { at: "open"; sessionId: string };

function Box() {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  const [stage, setStage] = useState<Stage>({ at: "still" });
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / W));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  const sessionId = stage.at === "still" ? undefined : stage.sessionId;
  useEffect(() => {
    const el = frame.current;
    if (!el || !sessionId) return;
    // The keys its card names are the lesson's, so the lesson has them from the start.
    const show = () => { setStage({ at: "open", sessionId }); el.focus({ preventScroll: true }); };
    const timer = setTimeout(show, LONGEST_WAIT_MS);
    const ready = () => { clearTimeout(timer); show(); };
    el.addEventListener(TOUR_READY, ready);
    return () => { clearTimeout(timer); el.removeEventListener(TOUR_READY, ready); };
  }, [sessionId]);

  const canStart = stage.at === "still" && (!stage.problem || !!stage.again);
  const start = () => {
    if (!canStart) return;
    // The whole window instead, for a finger, which the deck's buttons are too small for in here, and after a lesson in this
    // tab, when no frame may load by address.
    if (isTouch() || framesForbidden()) { router.push("/tour"); return; }
    setStage({ at: "opening" });
    void beginTour(() => setStage({ at: "opening", preparing: true })).then((begun) => setStage("sessionId" in begun ? { at: "opening", sessionId: begun.sessionId } : { at: "still", ...begun }));
  };
  // Nothing here has the keys yet, so its first line names none.
  const says = stage.at === "still" ? stage.problem ?? words.touch.listen.task : stage.at === "opening" && stage.preparing ? words.preparing : words.starting;
  return (
    <div ref={box} className="relative aspect-[16/9.6] overflow-hidden rounded-[14px] border-[3px] border-ink bg-ground">
      {stage.at !== "open" && (
        <div className={canStart ? "cursor-pointer" : undefined} data-press={canStart || undefined} onClick={start}>
          {/* eslint-disable-next-line @next/next/no-img-element -- made at the size it's shown in */}
          <img src={STILL} alt={words.box} className="absolute inset-0 h-full w-full" />
          {scale !== null && (
            <div className="absolute bottom-0 left-0 origin-bottom-left font-sans" style={{ width: W, transform: `scale(${scale})` }}>
              <Card tour={FIRST} taskKey={says} className="absolute bottom-[102px] left-9"
                actions={canStart && <button type="button" className={goButton}>{stage.problem ? words.tryAgain : words.listen.start}</button>}>
                {says}
              </Card>
            </div>
          )}
        </div>
      )}
      {sessionId && scale !== null && (
        <iframe ref={frame} {...{ [TOUR_BOX]: "" }} src={`/learn/${sessionId}`} title={words.box} className={`absolute top-0 left-0 origin-top-left transition-opacity duration-300 ${stage.at === "open" ? "" : "pointer-events-none opacity-0"}`}
          style={{ width: W, height: H, transform: `scale(${scale})` }} />
      )}
    </div>
  );
}
