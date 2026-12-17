"use client";
import { Fragment, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { Mascot } from "@/components/guide/Mascot";
import { ACTION, textButton, wordsFor } from "@/components/guide/words";
import { copy } from "@/lib/copy";
import { combine, useStore, type Exchange, type News, type SessionStore } from "@/lib/client/session-store";
import type { TreeNode } from "@/lib/types";
import { AnswerText, ExchangeFooter, keepScrollKeys } from "./AnswerCard";
import { TextBox } from "@/components/guide/AskBox";
import { followEnd } from "./follow";
import { SlideCards } from "./PlanStatus";
import { aboutWhat, Button, CloseButton, cx, Question } from "./ui";

interface Props {
  store: SessionStore;
  list: Exchange[];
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

export function ChatPanel({ store, list, news, nodes, current, onOpen, onJump, onNews, onSend, home }: Props) {
  const draft = useStore(store, (s) => s.draft.chat);
  const focused = useStore(store, (s) => s.reply);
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

  return (
    <aside ref={panel} aria-label={copy.chat.title}
      className="absolute inset-y-0 right-0 z-30 flex w-[min(380px,100%)] shrink-0 flex-col border-l border-line bg-card text-ink max-lg:shadow-card lg:relative lg:inset-auto">
      <header className="flex items-center justify-between border-b border-line py-2 pl-5 pr-2">
        <h2 className="text-[15px] font-semibold">{copy.chat.title}</h2>
        <CloseButton label={copy.chat.close} onClick={() => store.dispatch({ type: "panel", panel: "chat", open: false })} />
      </header>

      <div ref={log} role="log" tabIndex={0} onKeyDown={keepScrollKeys} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div>
          {!list.length && <p className="px-5 py-6 text-[15px] leading-relaxed text-ink-dim">{copy.chat.empty}</p>}
          {list.map((x) => {
            const on = nodes.find((n) => n.id === x.nodeId);
            const quote = aboutWhat(x.ask.selection);
            return (
              <Fragment key={x.key}>
                <article id={`exchange-${x.key}`} className="border-b border-line px-5 py-4">
                  {on && (
                    <button type="button" onClick={() => onJump(on.id)}
                      className={cx("cursor-pointer text-[13px] text-ink-dim hover:underline", on.id === current.id && "font-semibold")}>
                      {copy.chat.onSlide(on.label)}
                    </button>
                  )}
                  <Question ask={x.ask} className="mt-0.5 font-medium" />
                  {quote && <p className="mt-1.5 line-clamp-2 border-l-2 border-you pl-2.5 text-[13.5px] leading-snug text-ink-dim">{quote}</p>}
                  {x.answer && <div className="mt-3"><AnswerText store={store} answer={x.answer} /></div>}
                  <SlideCards x={x} onOpen={onOpen} className="mt-3" />
                  <div className="mt-3 empty:hidden"><ExchangeFooter store={store} x={x} onOpen={onOpen} /></div>
                </article>
                {news.filter((n) => n.by === "companion" && n.after === x.key).map((n) => (
                  <div key={n.id} data-news={n.kind} className="flex items-center gap-2.5 border-b border-line bg-soft py-2 pl-4 pr-3">
                    <Mascot face="attentive" size={28} />
                    <p className="min-w-0 flex-1 text-sm leading-snug [overflow-wrap:anywhere]">{wordsFor(combine([n])[0], { talk: list, nodes })}</p>
                    <button type="button" onClick={() => onNews(n)} className={textButton}>{ACTION[n.kind]}</button>
                  </div>
                ))}
              </Fragment>
            );
          })}
        </div>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="border-t border-line p-2.5 pl-5">
        <p className="pb-0.5 pt-1 text-[13px] leading-5 text-ink-dim">{copy.chat.onSlide(current.label)}</p>
        <div className="flex items-end gap-2">
          <TextBox ref={input} value={draft} placeholder={copy.ask.placeholderSlide} onEnter={send}
            onChange={(text) => store.dispatch({ type: "draft", where: "chat", text })} />
          <Button type="submit" look="ask" disabled={!canSend}>{copy.chat.send}</Button>
        </div>
      </form>
    </aside>
  );
}
