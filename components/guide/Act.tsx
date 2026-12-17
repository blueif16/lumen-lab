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
}

export function Act({ act, nodes, picked, onChoose, onOffer, onOpen, onGo, onRetry }: Props) {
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
            <button key={i} type="button" data-offer onClick={() => onOffer(o)} className={cx(button, "flex items-center gap-2 bg-you/30 hover:bg-you/60")}>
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
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1"><SlideRow card={{ title: node.title, label: node.label, nodeId: node.id, status: node.status }} open={copy.companion.open} onOpen={onOpen} /></div>
          {node.status === "failed" && <button type="button" onClick={() => onRetry(node.id)} className={cx(button, "shrink-0 bg-you/30 hover:bg-you/60")}>{copy.ask.retry}</button>}
        </div>
      );
    }
    case "go": {
      const node = nodes.find((n) => n.id === act.nodeId);
      return node ? <button type="button" onClick={() => onGo(node.id)} className={cx(button, "bg-slide/35 hover:bg-slide/60")}>{words.goTo(node.label)}</button> : null;
    }
  }
}
