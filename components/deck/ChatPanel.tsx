"use client";
// Everything that was said and asked, in order, with everything that can be done with it. The companion says it on the slide
// first; here it stays.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { PathToRing, StepNumber } from "@/components/decor/Doodles";
import "@/components/decor/decor.css";
import { Act } from "@/components/guide/Act";
import { useDoing } from "@/components/guide/doing";
import { Dots, useTalk, You } from "@/components/guide/Listening";
import { Mascot } from "@/components/guide/Mascot";
import { ACTION, textButton, words, wordsFor } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import { combine, useStore, WHOLE_SLIDE, type Exchange, type News, type SessionStore } from "@/lib/client/session-store";
import type { Talk } from "@/lib/client/talk";
import { currentStep } from "@/lib/lesson/loop";
import type { LessonStep, OfferOption, TreeNode } from "@/lib/types";
import { AnswerText, ExchangeFooter, keepScrollKeys } from "./AnswerCard";
import { TextBox } from "@/components/guide/AskBox";
import { followEnd } from "./follow";
import { Markdown } from "./Markdown";
import { SlideCards } from "./PlanStatus";
import { stepKey, transcriptOf, type Noted } from "./transcript";
import { aboutWhat, Button, CloseButton, cx, Question } from "./ui";

interface Props {
  store: SessionStore;
  list: Exchange[];
  noted: Noted;
  voice: Talk;
  news: News[];
  nodes: TreeNode[];
  current: TreeNode;
  /** A slide that was made for them. */
  onOpen: (nodeId: string) => void;
  /** The slide a question was asked on. */
  onJump: (nodeId: string) => void;
  onNews: (news: News) => void;
  onSend: (question: string) => void;
  home: RefObject<HTMLElement | null>;
}

export function ChatPanel({ store, list, noted, voice, news, nodes, current, onOpen, onJump, onNews, onSend, home }: Props) {
  const draft = useStore(store, (s) => s.draft.chat);
  const focused = useStore(store, (s) => s.reply);
  const loop = useStore(store, (s) => s.loop);
  const doing = useDoing(store, nodes, list, voice);
  const hears = useTalk(voice, (s) => s.words !== "");
  const items = useMemo(() => transcriptOf(loop, nodes, list, noted), [loop, nodes, list, noted]);
  const panel = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const canSend = current.status === "ready" && !!draft.trim();
  const send = () => { if (canSend) onSend(draft.trim()); };

  useLayoutEffect(() => {
    const box = panel.current!;
    const back = home.current;
    input.current!.focus({ preventScroll: true });
    return () => { if (box.contains(document.activeElement)) back?.focus({ preventScroll: true }); };
  }, [home]);

  // Stay at the newest words while the student is at the bottom; leave them alone once they scroll up.
  useEffect(() => followEnd(log.current!), []);

  // A new question, or an earlier answer opened from its slide.
  useEffect(() => {
    if (focused) document.getElementById(`exchange-${focused}`)?.scrollIntoView({ block: "nearest" });
  }, [focused]);

  const now = currentStep(loop);
  /** Its number: in the lesson, or in the answer, which is the number he left on the slide. */
  const numberOf = (step: LessonStep, nodeId: string, x?: Exchange) =>
    (x ? (items.find((i) => i.type === "asked" && i.x.key === x.key)?.steps ?? []) : (loop.lessons[nodeId]?.steps ?? [])).indexOf(step) + 1;
  /** The same words and buttons as in the bubble. `x`: the question it's the answer to. */
  const said = (step: LessonStep, nodeId: string, x?: Exchange) => {
    const isNow = nodeId === loop.nodeId && step.id === now?.id;
    const picked = isNow && loop.picked !== null ? loop.picked : noted.picked[stepKey(loop, nodeId, step.id)] ?? null;
    const { act } = step;
    const reply = act?.type === "choose" && picked !== null ? act.options[picked]?.reply : null;
    const isListed = act?.type === "make" && x?.cards.some((c) => c.nodeId === act.nodeId);
    // Picking one is asking it, about the thing the companion was asked about.
    const onOffer = (o: OfferOption) => store.ask({
      nodeId, selection: x?.ask.selection ?? WHOLE_SLIDE, preset: null, question: o.question ?? o.label, source: "option", ...(o.format && { format: o.format }),
    });
    const n = numberOf(step, nodeId, x);
    return (
      // What he's saying right now has its number filled in his colour, or in an answer's blue, as on the slide.
      <div key={step.id} data-said={step.id} data-now={isNow || undefined} className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5">
        {n > 0 ? <StepNumber n={n} className={cx("mt-[3px]", isNow ? cx("border-ink text-ink", x ? "bg-answer" : "bg-companion") : "text-ink/40")} /> : <span />}
        <div className="min-w-0">
        <Markdown text={step.say} streaming={false} />
        {step.added && <p className="mt-0.5 text-[13px] leading-snug text-ink-dim">{words.notInSlides(step.added)}</p>}
        {act && !isListed && (
          <div className="mt-2 text-[14.5px] empty:hidden">
            <Act act={act} nodes={nodes} picked={picked} isPast onChoose={isNow ? (option) => store.teach({ type: "choose", option }) : undefined}
              onOffer={onOffer} onOpen={onOpen} onGo={onJump} onRetry={store.retry} onNotes={() => store.dispatch({ type: "panel", panel: "settings", open: true })} />
          </div>
        )}
        {reply && <div className="mt-2 text-ink-dim"><Markdown text={reply} streaming={false} /></div>}
        </div>
      </div>
    );
  };
  const where = (nodeId: string, how?: ReactNode) => {
    const on = nodes.find((n) => n.id === nodeId);
    return on && (
      <p className="flex items-center text-[13px] text-ink-dim">
        {/* A small sheet with its label, the way the slide sits on the canvas. */}
        <button type="button" onClick={() => onJump(on.id)} className={cx("flex cursor-pointer items-center gap-1.5 rounded-[5px] hover:text-ink hover:underline", on.id === current.id && "font-semibold text-ink")}>
          <span aria-hidden className="h-[11px] w-[18px] rounded-[2px] border-[1.5px] border-current opacity-60" />
          {copy.chat.onSlide(on.label)}
        </button>
        {how && <span data-how>&nbsp;· {how}</span>}
      </p>
    );
  };

  return (
    <aside ref={panel} aria-label={copy.chat.title}
      className="tile absolute inset-y-1 right-3.5 z-30 flex w-[min(390px,calc(100%-28px))] shrink-0 flex-col overflow-hidden text-ink lg:relative lg:inset-auto lg:my-1 lg:ml-1 lg:mr-3.5">
      <header className="decor-dots-light flex items-center justify-between border-b-[1.5px] border-ink/15 py-2 pl-4 pr-2">
        <h2 className="text-[15px] font-semibold">{copy.chat.title}</h2>
        {/* The same as on the slide. It's read out there, so not here as well. */}
        <p data-doing={doing ?? "nothing"} className={cx("ml-auto mr-1.5 flex items-center gap-2 rounded-full py-0.5 pl-3 pr-1.5 text-sm", doing === "listening" ? "bg-you" : "text-ink-dim")}>
          {doing && <span>{words.doing[doing]}{doing === "thinking" && <Dots />}</span>}
          <Mascot face={doing === "thinking" ? "thinking" : doing === "listening" ? "curious" : doing === "done" ? "pleased" : "attentive"} size={26} />
        </p>
        <CloseButton label={copy.chat.close} onClick={() => store.dispatch({ type: "panel", panel: "chat", open: false })} />
      </header>

      <div ref={log} role="log" tabIndex={0} onKeyDown={keepScrollKeys} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div>
          {!items.length && (
            <div className="grid justify-items-center gap-4 px-8 pb-6 pt-10 text-center">
              <PathToRing />
              <p className="text-[15px] leading-relaxed text-ink-dim">{copy.chat.empty}</p>
            </div>
          )}
          {items.map((item, i) => {
            if (item.type === "said") {
              return (
                <div key={`${item.nodeId} ${item.steps[0].id}`} className={cx("space-y-2.5 px-4 py-4", i < items.length - 1 && "border-b border-dashed border-ink/20")}>
                  {where(item.nodeId)}
                  {item.steps.map((step) => said(step, item.nodeId))}
                </div>
              );
            }
            const { x, steps } = item;
            const quote = aboutWhat(x.ask.selection);
            const isSilent = !x.ask.question && !x.ask.preset;
            return (
              <Fragment key={x.key}>
                <article id={`exchange-${x.key}`} className="border-b border-dashed border-ink/20 px-4 py-4">
                  {where(x.nodeId, x.ask.source in words.asked && words.asked[x.ask.source as keyof typeof words.asked])}
                  {/* Their question, with the yellow edge of asking. */}
                  <div className="mt-1.5 rounded-r-[8px] border-l-[3px] border-you bg-you/12 py-2 pl-3 pr-2.5">
                    {isSilent ? <p className="text-[15px] font-medium leading-snug">{words.droppedOn}</p> : <Question ask={x.ask} className="font-medium" />}
                    {quote && <p className="mt-1 line-clamp-2 text-[13.5px] leading-snug text-ink-dim">{quote}</p>}
                  </div>
                  {steps.length > 0 ? (
                    <div className="mt-3 space-y-2.5">
                      {steps.map((step) => said(step, x.nodeId, x))}
                    </div>
                  ) : x.answer && <div className="mt-3"><AnswerText store={store} answer={x.answer} /></div>}
                  <SlideCards x={x} onOpen={onOpen} className="mt-3" />
                  <div className="mt-3 empty:hidden"><ExchangeFooter store={store} x={x} onOpen={onOpen} /></div>
                </article>
                {/* A question that got no answer says so itself, with its own button. */}
                {news.filter((n) => n.by === "companion" && n.after === x.key && n.kind !== "failed").map((n) => (
                  <div key={n.id} data-news={n.kind} className="flex items-center gap-2.5 border-b border-dashed border-ink/20 bg-soft py-2 pl-3.5 pr-3">
                    <Mascot face="attentive" size={28} />
                    <p className="min-w-0 flex-1 text-sm leading-snug [overflow-wrap:anywhere]">{wordsFor(combine([n])[0], { talk: list, nodes })}</p>
                    <button type="button" onClick={() => onNews(n)} className={textButton}>{ACTION[n.kind]}</button>
                  </div>
                ))}
              </Fragment>
            );
          })}
          {hears && <You talk={voice} asked={null} isThinking={false} onProblemRead={null} under={false} />}
        </div>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="border-t-[1.5px] border-ink/15 p-2.5 pl-4">
        <p className="pb-0.5 pt-1 text-[13px] leading-5 text-ink-dim">{copy.chat.onSlide(current.label)}</p>
        <div className="flex items-end gap-2">
          <TextBox ref={input} value={draft} placeholder={copy.ask.placeholderSlide} onEnter={send}
            onChange={(text) => store.dispatch({ type: "draft", where: "chat", text })} />
          <Button type="submit" look="ask" disabled={!canSend} className="key rounded-[9px] disabled:border-ink/25 disabled:shadow-none">{copy.chat.send}</Button>
        </div>
      </form>
    </aside>
  );
}
