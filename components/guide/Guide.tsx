"use client";
// The companion on the stage: a cursor that moves over the slide, its marks, and a bubble with what it says and what there
// is to choose. Where it stands comes from lib/lesson/loop.ts, where it fits from place.ts.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Markdown } from "@/components/deck/Markdown";
import { fitCanvas, onStage, type Rect, type Size } from "@/components/deck/place";
import { isWorking, StatusLine } from "@/components/deck/PlanStatus";
import { cx, Icon } from "@/components/deck/ui";
import { copy } from "@/lib/copy";
import { isGame } from "@/lib/formats";
import type { Talk } from "@/lib/client/talk";
import { openOffer, useStore, type Exchange, type News, type NewsLine, type SessionStore } from "@/lib/client/session-store";
import { aimOf, currentStep, findTarget, isAsking, replyTo, standing, trackOf, upcoming, type Aim, type LoopState } from "@/lib/lesson/loop";
import type { Face, TreeNode } from "@/lib/types";
import { AnotherWay, FormatButton } from "./AnotherWay";
import "./guide.css";
import { Marks } from "./Marks";
import { Mascot, tipOf } from "./Mascot";
import { mascotSize, placeGuide, traceOf, type GuidePlace, type Point } from "./place";
import { formatOfSlide } from "./ways";
import { ACT_LOOK, ACTION, textButton, words, wordsFor } from "./words";

/** Long enough to read and decide. After that only the dot on the chat button stays, and the same words are in the chat. */
const newsMs = (items: number) => 8000 + 4000 * items;
const MOVE_MS = 400;
const TRACE_MS = { there: 350, along: 650 };
const NOWHERE: Aim = { move: "none", at: null, to: null };

interface Props {
  store: SessionStore;
  stage: Size;
  node: TreeNode;
  nodes: TreeNode[];
  talk: Exchange[];
  voice: Talk;
  /** What has happened that the student should hear about. */
  lines: NewsLine[];
  /** A question is being worked on. */
  working: boolean;
  /** A box or a card of the student's lies over the slide. The companion stays where it is and says nothing. */
  covered: boolean;
  /** The question whose card is open. */
  cardKey: string | null;
  onNews: (news: News) => void;
  onAsk: () => void;
}

/** What it points at, and how. On a right tap that is the thing they found. */
function aimNow(loop: LoopState, isAside: boolean): Aim {
  const step = currentStep(loop);
  if (!step || isAside) return NOWHERE;
  const targets = loop.targets[loop.nodeId!];
  const told = loop.told[loop.nodeId!];
  const found = loop.reply === "right" && step.check && targets && findTarget(step, step.check.n, targets, told);
  return found ? { move: "ring", at: found, to: null } : aimOf(step, targets, told);
}

export function Guide({ store, stage, node, nodes, talk, lines, working, covered, cardKey, onNews, onAsk }: Props) {
  const loop = useStore(store, (s) => s.loop);
  const declined = useStore(store, (s) => s.declined);
  const now = standing(loop, { nodes, now: 0 });
  const step = now === "noSlide" ? null : currentStep(loop);
  // Once they play, the cards need the room. It comes back when the game is over, or with the next step.
  const isToPlay = isGame(node.template) && !loop.finished.includes(node.id);
  const isAside = now === "noSlide" || (isToPlay && loop.handsOn);
  const targets = loop.targets[node.id];
  const print = useStore(store, (s) => s.prints[node.id]);
  const aim = useMemo(() => aimNow(loop, isAside), [loop, isAside]);

  /* what it says */

  const says = covered || isAside ? null : loop.ended ? copy.deck.endOfCourse : step ? step.say : loop.resumes ? words.resume : null;
  const reply = says ? replyTo(loop) : null;
  const track = trackOf(loop, { nodes, now: 0 });
  const open = openOffer(talk, declined);
  const offer = open && open.x.nodeId === node.id && (!covered || cardKey === open.x.key) ? open : null;
  const isLast = !!says && !!step && !upcoming(loop) && loop.lessons[node.id]?.status !== "writing" && !loop.reply;
  const made = isLast && !isToPlay && node.kind === "branch" ? talk.find((x) => x.cards.some((c) => c.nodeId === node.id)) : undefined;
  const instead = made && talk.findLast((x) => x.run?.event.insteadOf === node.id && isWorking(x));
  const news = lines.flatMap((l) => l.items.map((n) => n.id)).join();
  const isSpeaking = !!says || !!offer || lines.length > 0;

  const face: Face = now === "thinking" || (working && !says) ? "thinking"
    : loop.reply && says ? (loop.reply === "right" ? "pleased" : "puzzled") : (says && step?.face) || "attentive";

  const hold = useQuiet(news, lines.reduce((n, l) => n + l.items.length, 0), () => store.dispatch({ type: "hush" }));

  /* where it goes */

  const bubble = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ about: string; at: GuidePlace } | null>(null);
  const about = `${node.id} ${step?.id} ${loop.reply}`;
  const sentence = `${about} ${says !== null}`;
  useLayoutEffect(() => {
    const el = bubble.current;
    // Only an offer is made while a card is open.
    const card = cardKey !== null && el?.parentElement?.parentElement?.querySelector<HTMLElement>("[data-card]");
    const put = () => setPlace((was) => {
      const over: Rect | null = card ? { x: card.offsetLeft, y: card.offsetTop, w: card.offsetWidth, h: card.offsetHeight } : null;
      const size = el && { w: Math.ceil(el.offsetWidth), h: Math.ceil(el.offsetHeight) };
      const keep = was?.about === about && !over ? was.at : null;
      const at = placeGuide({ stage, ...aim, targets: targets ?? [], print, bubble: size, card: over, was: keep });
      return was && keep && JSON.stringify(at) === JSON.stringify(was.at) ? was : { about, at };
    });
    // Straight away, and again when something is added to the bubble. Always before the page is painted.
    put();
    if (!el) return;
    const observer = new ResizeObserver(put);
    observer.observe(el);
    if (card) observer.observe(card);
    return () => observer.disconnect();
  }, [stage, about, aim, targets, print, isSpeaking, cardKey]);

  const size = mascotSize(stage);
  const cursor = useCursor(place, aim, stage, size);
  const slide = fitCanvas(stage);

  const goOn = () => (loop.resumes ? store.dispatch({ type: "goto", nodeId: node.id, teach: true }) : store.teach({ type: "next" }));
  const onBubble = (e: MouseEvent<HTMLElement>) => {
    // A click on the words goes on. One on a button has its own meaning, and words being selected aren't a click.
    if ((e.target as Element).closest("button, a, [role=group] [role=group]") || !getSelection()?.isCollapsed) return;
    if (says) goOn();
  };
  const isWaiting = !!says && !loop.ended && !isAsking(loop);

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {says && <Marks key={sentence} aim={aim} stage={stage} />}
      {place && (
        <div ref={cursor} className="absolute left-0 top-0" style={{ transform: `translate(${place.at.body.x}px, ${place.at.body.y}px)` }}>
          <button type="button" data-guide={now} onClick={onAsk} aria-label={words.ask} title={words.ask} className="pointer-events-auto block cursor-pointer rounded-full">
            <Mascot face={face} speaking={!!says} sentence={sentence} side={place.at.side} size={size} />
          </button>
        </div>
      )}
      <div role="status" className="sr-only">
        {says && <div key={sentence}><Markdown text={reply ?? says} streaming={false} /></div>}
        {lines.map((l) => <p key={l.items.map((n) => n.id).join()}>{wordsFor(l, { talk, nodes })}</p>)}
      </div>
      {isSpeaking && (
        <div ref={bubble} role="group" aria-label={copy.companion.name} data-bubble onClick={onBubble} {...hold}
          className={cx("pointer-events-auto absolute w-max overflow-y-auto overscroll-contain rounded-card border-2 border-companion bg-card text-ink shadow-card", says && "cursor-pointer")}
          style={{
            left: place?.at.bubble?.x ?? 0, top: place?.at.bubble?.y ?? 0, opacity: place?.at.bubble ? undefined : 0,
            maxWidth: Math.min(stage.w - 16, Math.max(260, Math.min(460, slide.w * 0.27))), maxHeight: stage.h - 16,
            fontSize: Math.max(15, Math.min(20, slide.w * 0.0132)),
          }}>
          {says && (
            <div key={sentence} className="guide-words flex items-end gap-1 py-2 pl-3.5 pr-1.5">
              <div className="min-w-0 flex-1 py-0.5 pr-1">
                {reply && <Markdown text={reply} streaming={false} />}
                {loop.reply !== "right" && <div className={cx(reply && "mt-2 text-ink-dim")}><Markdown text={says} streaming={false} /></div>}
                {step?.added && !loop.reply && !loop.ended && <p data-added className="mt-1.5 text-[0.82em] leading-snug text-ink-dim">{words.notInSlides(step.added)}</p>}
              </div>
              {isWaiting && !loop.resumes && (
                <button type="button" onClick={goOn} aria-label={words.next} title={words.next} aria-keyshortcuts="ArrowRight"
                  className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-soft"><Icon name="next" /></button>
              )}
            </div>
          )}
          {says && loop.resumes && (
            <Row><button type="button" onClick={goOn} className="h-8 cursor-pointer rounded-md bg-slide px-3 text-sm font-semibold hover:bg-slide/70">{words.goOn}</button></Row>
          )}
          {/* A first version of what a step can do, and of the way back. How it looks is up to this file's owner. */}
          {says && step?.act && step.act.type !== "go" && (
            <Row>
              <div className="flex flex-wrap gap-1.5">
                {step.act.type === "choose" && step.act.options.map((o, i) => <button key={o.label} type="button" onClick={() => store.teach({ type: "choose", option: i })} className={textButton}>{o.label}</button>)}
                {step.act.type === "offer" && step.act.options.map((o) => <button key={o.label} type="button" onClick={() => store.pick(o)} className={textButton}>{o.label}</button>)}
                {step.act.type === "make" && <button type="button" onClick={() => store.dispatch({ type: "goto", nodeId: (step.act as { nodeId: string }).nodeId, teach: true })} className={textButton}>{copy.companion.open}</button>}
              </div>
            </Row>
          )}
          {says && track.canResume && <Row><button type="button" onClick={() => store.teach({ type: "resume" })} className={textButton}>{words.goOn}</button></Row>}
          {made && (
            <Row under={!!says}>
              {instead ? <StatusLine x={instead} />
                : <AnotherWay key={node.id} store={store} x={made} result={{ format: formatOfSlide(node.template), id: node.id }} className="-ml-2" />}
            </Row>
          )}
          {offer && (
            <div className={cx("px-3.5 py-2.5", says && "border-t border-line")}>
              <p className="pb-2 leading-snug">{offer.offer.question}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                {offer.offer.options.map((o) => (
                  <FormatButton key={o.format} format={o.format} label={o.label} onClick={() => {
                    store.dispatch({ type: "decline", key: offer.x.key });
                    store.ask({ ...offer.x.ask, format: o.format });
                  }} />
                ))}
                <button type="button" onClick={() => store.dispatch({ type: "decline", key: offer.x.key })} className={cx(textButton, "font-medium text-ink-dim")}>{words.noThanks}</button>
              </div>
            </div>
          )}
          {lines.length > 0 && (
            <div className={cx("text-[14.5px]", (says || offer) && "border-t border-line")}>
              {lines.map((l) => (
                <div key={l.kind} data-news={l.kind} className="flex items-center justify-between gap-2 py-1.5 pl-3.5 pr-1.5">
                  <p className="min-w-0 leading-snug [overflow-wrap:anywhere]">{wordsFor(l, { talk, nodes })}</p>
                  <button type="button" onClick={() => onNews(l.items[0])} className={cx("h-8 shrink-0 cursor-pointer rounded-md px-3 text-sm font-semibold text-ink", ACT_LOOK[l.kind])}>{ACTION[l.kind]}</button>
                </div>
              ))}
              <div className="flex justify-end pb-1.5 pr-1.5">
                <button type="button" onClick={() => store.dispatch({ type: "notNow" })} className={cx(textButton, "font-medium text-ink-dim")}>{copy.companion.stay}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const Row = ({ under = false, children }: { under?: boolean; children: ReactNode }) => (
  <div className={cx("flex px-3.5 pb-2 empty:hidden", under && "border-t border-line pt-2")}>{children}</div>
);

/** News goes away by itself, but not while someone is reading it, and time only counts while the page is in front of them. */
function useQuiet(said: string, items: number, onQuiet: () => void) {
  const [held, setHeld] = useState(false);
  const quiet = useRef(onQuiet);
  useEffect(() => { quiet.current = onQuiet; });
  useEffect(() => {
    if (!said || held) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(() => quiet.current(), newsMs(items));
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", run); };
  }, [said, items, held]);
  // A pointer that was resting there when the bubble came up isn't reading it. One that moves over it is.
  return { onPointerMove: () => setHeld(true), onPointerLeave: () => setHeld(false), onFocus: () => setHeld(true), onBlur: () => setHeld(false) };
}

/** Moves the cursor from where its tip is now to its new place, along the line when it traces one. Never when the window changes size. */
function useCursor(now: { about: string; at: GuidePlace } | null, aim: Aim, stage: Size, size: number) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<{ stage: Size; about: string; at: GuidePlace } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !now) return;
    const was = last.current;
    const { about, at: place } = now;
    last.current = { stage, about, at: place };
    const running = el.getAnimations()[0];
    if (was?.stage !== stage || matchMedia("(prefers-reduced-motion: reduce)").matches) return running?.cancel();
    const traces = aim.move === "trace" && was.about !== about;
    let from = was.at.tip;
    if (from.x === place.tip.x && from.y === place.tip.y && !traces) return;
    if (running) {
      // Cut short: it goes on from where it is at this moment.
      const at = new DOMMatrix(getComputedStyle(el).transform);
      const tip = tipOf(was.at.side);
      from = { x: at.e + tip.x * size, y: at.f + tip.y * size };
      running.cancel();
    }
    const tip = tipOf(place.side);
    const to = (p: Point) => `translate(${p.x - tip.x * size}px, ${p.y - tip.y * size}px)`;
    if (traces && aim.at && aim.to) {
      const slide = fitCanvas(stage);
      const line = traceOf(onStage(aim.at.bbox, slide), onStage(aim.to.bbox, slide));
      const whole = TRACE_MS.there + TRACE_MS.along + 150;
      el.animate([
        { transform: to(from), easing: "ease-in-out" }, { transform: to(line.from), offset: TRACE_MS.there / whole, easing: "ease-in-out" },
        { transform: to(line.to), offset: (TRACE_MS.there + TRACE_MS.along) / whole, easing: "ease-out" }, { transform: to(place.tip) },
      ], whole);
    } else el.animate([{ transform: to(from) }, { transform: to(place.tip) }], { duration: MOVE_MS, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
  }, [now, aim, stage, size]);
  return ref;
}
