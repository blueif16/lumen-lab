"use client";
// What a step does besides saying something. The same in the bubble and in the chat, for every stream.
import { OutputIcon } from "@/components/deck/OutputIcon";
import { SlideRow } from "@/components/deck/PlanStatus";
import { cx, Icon } from "@/components/deck/ui";
import { copy } from "@/lib/copy";
import { kindOf } from "@/lib/client/session-store";
import type { OfferOption, StepAct, TreeNode } from "@/lib/types";
import { words } from "./words";

/** Long words wrap inside the button, and the button never gets wider than what it's in. */
const button = "min-h-9 max-w-full cursor-pointer rounded-md px-3 py-1.5 text-left font-medium leading-snug [overflow-wrap:anywhere]";

const said = "flex flex-wrap items-center gap-x-1.5 text-[0.9em] text-ink-dim";
// COPY: in the chat, a step that opened a board.
const onBoard = (topic: string) => `On a board: ${topic}`;

interface Props {
  act: StepAct;
  nodes: TreeNode[];
  /** What they picked, and whether that was right. */
  picked: number | null;
  /** Missing in the chat, once the student has gone past the question. */
  onChoose?: (option: number) => void;
  onOffer: (option: OfferOption) => void;
  onOpen: (nodeId: string) => void;
  onGo: (nodeId: string) => void;
  onRetry: (nodeId: string) => void;
  /** Opens the settings, where everything it has noted can be read and changed. */
  onNotes: () => void;
  /** Read later, away from the slide: then what was drawn there is told in words. */
  isPast?: boolean;
}

export function Act({ act, nodes, picked, onChoose, onOffer, onOpen, onGo, onRetry, onNotes, isPast = false }: Props) {
  switch (act.type) {
    case "choose": {
      const solved = picked !== null && act.options[picked]?.right;
      return (
        <ul className="grid gap-1.5">
          {act.options.map((o, i) => {
            const mark = i !== picked ? null : o.right ? "right" : "wrong";
            return (
              <li key={i}>
                <button type="button" data-picked={mark} disabled={!onChoose || !!solved} onClick={() => onChoose?.(i)}
                  className={cx(button, "flex w-full items-start gap-2 disabled:cursor-default", mark === "right" ? "bg-slide/35" : mark === "wrong" ? "bg-failed/30" : "bg-soft enabled:hover:bg-line disabled:text-ink-dim")}>
                  <span className="min-w-0 flex-1">{o.label}</span>
                  {mark && <span className="mt-[0.1em]"><Icon name={mark === "right" ? "check" : "close"} size={17} /></span>}
                </button>
              </li>
            );
          })}
        </ul>
      );
    }
    case "offer":
      return (
        <div className="flex flex-wrap gap-1.5">
          {/* Yellow, because picking one is asking it. */}
          {act.options.map((o, i) => (
            <button key={i} type="button" data-offer={o.format ? "slide" : "question"} onClick={() => onOffer(o)} className={cx(button, "flex items-center gap-2 bg-you/30 hover:bg-you/60")}>
              {o.format && <OutputIcon kind={kindOf(o.format)} />}
              <span className="min-w-0">{o.label}</span>
            </button>
          ))}
        </div>
      );
    case "make": {
      const node = nodes.find((n) => n.id === act.nodeId);
      if (!node) return null;
      return (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {/* In a narrow bubble the button goes under it, so that the slide's name isn't squeezed. */}
          <div className="min-w-0 flex-[1_1_15rem]"><SlideRow card={{ title: node.title, label: node.label, nodeId: node.id, status: node.status }} open={copy.companion.open} onOpen={onOpen} /></div>
          {node.status === "failed" && <button type="button" onClick={() => onRetry(node.id)} className={cx(button, "shrink-0 bg-you/30 hover:bg-you/60")}>{copy.ask.retry}</button>}
        </div>
      );
    }
    case "go": {
      const node = nodes.find((n) => n.id === act.nodeId);
      return node ? <button type="button" onClick={() => onGo(node.id)} className={cx(button, "bg-slide/35 hover:bg-slide/60")}>{words.goTo(node.label)}</button> : null;
    }
    case "remember":
      return (
        <p data-noted className={said}>
          <Icon name="check" size={16} />{words.noted}
          <button type="button" onClick={onNotes} className="cursor-pointer rounded font-medium text-ink underline underline-offset-2">{words.seeNotes}</button>
        </p>
      );
    // The marks are on the slide: Marks.tsx.
    case "draw":
      return isPast ? <p className={said}><Icon name="pen" size={16} />{words.drawn(act.marks.flatMap((m) => m.text ?? []))}</p> : null;
    // The box to type in is the same one as always, so it belongs to the bubble.
    case "reply":
      return null;
    // The board itself opens over the lesson (BoardStage). Read later, the chat says what it was for.
    case "board":
      return isPast ? <p className={said}><Icon name="window" size={16} />{onBoard(act.topic)}</p> : null;
  }
}
