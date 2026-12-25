"use client";
// What came back for one question. The same parts are used beside the selection and in the chat.
import { useEffect, useRef, type KeyboardEvent } from "react";
import { AnotherWay } from "@/components/guide/AnotherWay";
import { resultOf } from "@/components/guide/ways";
import { smallButton, words } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import { outcome, useStore, type Exchange, type Outcome, type SessionStore } from "@/lib/client/session-store";
import { boardStep } from "@/lib/lesson/loop";
import type { Answer } from "@/lib/types";
import { Beside } from "./Beside";
import { followEnd } from "./follow";
import { Markdown } from "./Markdown";
import { isWorking, SlideCards, StatusLine } from "./PlanStatus";
import { OutputIcon, TONE } from "./OutputIcon";
import type { Size } from "./place";
import { Button, CloseButton, cx, IconButton, Question } from "./ui";

export function AnswerText({ store, answer }: { store: SessionStore; answer: Answer }) {
  // Only this component is drawn again while words come in.
  const text = useStore(store, (s) => s.live[answer.id] ?? answer.text);
  const streaming = answer.status === "streaming";
  return (
    <div aria-busy={streaming}>
      {/* On the first line, where a list would have its bullet. The words start there and flow on under it. */}
      <OutputIcon kind="text" className={cx("float-left mr-2.5 mt-[6px] text-answer-ink", streaming && !text && "animate-pulse")} />
      <Markdown text={text} streaming={streaming} />
    </div>
  );
}

/** The same question once more. A failed one is replaced; an old one is left where it is. */
export function askAgain(store: SessionStore, x: Exchange) {
  store.ask(x.ask, x.run?.key);
}

/** Whatever didn't work, once more: the slides that failed, or the whole question when there's nothing to keep. */
export function tryAgain(store: SessionStore, x: Exchange) {
  const slides = x.run?.phase === "failed" ? [] : x.cards.flatMap((c) => (c.status === "failed" && c.nodeId ? [c.nodeId] : []));
  if (slides.length) for (const id of slides) store.retry(id);
  else askAgain(store, x);
}

/** The last line of an exchange: what's happening now, then what can be done with the result. */
export function ExchangeFooter({ store, x, onOpen }: { store: SessionStore; x: Exchange; onOpen: (nodeId: string) => void }) {
  const { run, answer } = x;
  const promoteFailed = useStore(store, (s) => !!answer && s.promoteFailed.includes(answer.id));
  const nodes = useStore(store, (s) => s.nodes);
  const board = useStore(store, (s) => answer && boardStep(s.loop, x.nodeId, answer.eventId));
  const isHelp = useStore(store, (s) => !!s.loop.asides[x.nodeId]?.some((l) => l.aside?.help && l.aside.eventId === run?.eventId));

  if (isWorking(x)) return <StatusLine x={x} />;
  // The help words stand alone: nothing to try again, and nothing to turn them into.
  if (isHelp) return null;
  // Also a question from an earlier visit with nothing to show for it.
  const failed = outcome(x).state === "failed" && answer?.status !== "failed";
  const problem = failed ? (run?.error === "tooMany" ? copy.ask.tooMany : copy.ask.failed)
    : answer?.status === "failed" ? copy.answer.failed : null;
  if (problem) {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 text-sm">
        <p className="text-failed-ink">{problem}</p>
        <Button onClick={() => tryAgain(store, x)}>{copy.ask.retry}</Button>
      </div>
    );
  }
  const result = resultOf(x, (id) => nodes.find((n) => n.id === id)?.template ?? null, !!board);
  const another = result && <AnotherWay store={store} x={x} result={result} />;
  if (answer?.status === "ready") {
    const slide = x.promoted;
    if (slide?.status === "pending") {
      return (
        <p role="status" className="flex min-h-9 items-center gap-2.5 text-sm text-ink-dim">
          <OutputIcon kind="slide" state="pending" className="text-slide-ink" />
          {copy.answer.makingSlide}
        </p>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
        {slide?.nodeId && slide.label
          ? <Button look="slide" onClick={() => onOpen(slide.nodeId!)} icon={<OutputIcon kind="slide" state={slide.status} className="ml-1.5 text-slide-ink" />}>{copy.marker.openSlide(slide.label)}</Button>
          : board ? <Button look="show" onClick={() => store.teach({ type: "openBoard", nodeId: x.nodeId, stepId: board.id })}>{copy.answer.openBoard}</Button>
          : !x.cards.length && <button type="button" onClick={() => store.promote(answer.id)} className={smallButton}>{copy.answer.makeSlide}</button>}
        {promoteFailed && <p role="alert" className="text-sm text-failed-ink">{copy.deck.failed}</p>}
        {another}
      </div>
    );
  }
  const built = x.cards.filter((c) => c.status === "ready").length;
  const came = built ? copy.chat.builtSlides(built) : x.shown ? words.shownOnSlide : null;
  return came && (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <p className="text-sm text-ink-dim">{came}</p>
      {another}
    </div>
  );
}

interface CardProps {
  store: SessionStore;
  stage: Size;
  x: Exchange;
  onOpen: (nodeId: string) => void;
  onClose: () => void;
}

const EDGE: Record<Outcome["state"], string> = {
  working: "bg-you", building: "bg-you", answerReady: TONE.text.fill, shown: TONE.show.fill, slidesReady: TONE.slide.fill, failed: "bg-failed",
};

/** Beside the selection. The question, the slides and the last line stay put; only the answer scrolls. */
export function AnswerCard({ store, stage, x, onOpen, onClose }: CardProps) {
  const spot = x.ask.selection;
  const scroller = useRef<HTMLDivElement>(null);

  // Follow the words as they arrive, until the student scrolls up to read.
  useEffect(() => {
    const el = scroller.current;
    if (el && x.answer?.status === "streaming") return followEnd(el);
  }, [x.answer?.status]);

  return (
    <Beside data-card stage={stage} bbox={x.ask.selection.bbox} width={412} reserve={300} role="region"
      aria-label={[x.ask.preset && copy.presets[x.ask.preset], x.ask.question].filter(Boolean).join(" ")}>
      {/* Its top edge has the colour of what came back, like the tab in the margin: yellow while it's still their question. */}
      <span aria-hidden className={cx("h-[5px] shrink-0 border-b-[1.5px] border-ink transition-colors", EDGE[outcome(x).state])} />
      <div className="flex items-start gap-2 py-2 pl-4 pr-2">
        <Question ask={x.ask} className="flex-1 py-1.5 text-ink-dim" />
        {spot.bbox && (
          <IconButton icon="ask" label={copy.marker.askAgain} className="-mr-2" onClick={() => store.dispatch({ type: "select", selection: spot })} />
        )}
        <CloseButton label={copy.answer.dismiss} onClick={onClose} />
      </div>
      {x.answer && (
        <div ref={scroller} tabIndex={0} onKeyDown={keepScrollKeys} className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-3">
          <AnswerText store={store} answer={x.answer} />
        </div>
      )}
      <SlideCards x={x} onOpen={onOpen} className="px-4 pb-3" />
      <div className="border-t-[1.5px] border-dashed border-ink/20 px-4 py-2 empty:hidden">
        <ExchangeFooter store={store} x={x} onOpen={onOpen} />
      </div>
    </Beside>
  );
}

/** These scroll a long text that has the focus. Without this they would also leave the slide. */
export function keepScrollKeys(e: KeyboardEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (["ArrowUp", "ArrowDown", " "].includes(e.key) && el.scrollHeight > el.clientHeight) e.stopPropagation();
}
