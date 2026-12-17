// The chat as a transcript: what the companion has said in the lesson and what the student has asked, in the order it happened.
// The steps and the questions come from the store. Only when a step first came up, and what was picked there, is noted here.
import { useEffect, useState } from "react";
import type { Exchange, SessionStore } from "@/lib/client/session-store";
import { flatten } from "@/lib/client/tree";
import { currentStep, type LoopState } from "@/lib/lesson/loop";
import type { LessonStep, TreeNode } from "@/lib/types";

export interface Noted {
  /** When each step first came up on this visit. */
  at: Record<string, number>;
  /** What they picked last, on a step with something to choose. */
  picked: Record<string, number>;
}
const EMPTY: Noted = { at: {}, picked: {} };

/** Notes it for as long as the page is open, also while the chat is closed. */
export function useNoted(store: SessionStore): Noted {
  const [noted, setNoted] = useState(EMPTY);
  useEffect(() => {
    const look = () => {
      const { loop } = store.getState();
      const step = currentStep(loop);
      if (!step) return;
      setNoted((was) => {
        const isNew = !(step.id in was.at), hasPicked = loop.picked !== null && was.picked[step.id] !== loop.picked;
        if (!isNew && !hasPicked) return was;
        return { at: isNew ? { ...was.at, [step.id]: Date.now() } : was.at, picked: hasPicked ? { ...was.picked, [step.id]: loop.picked! } : was.picked };
      });
    };
    look();
    return store.subscribe(look);
  }, [store]);
  return noted;
}

export type Item =
  /** Steps of a slide's lesson, one after the other. */
  | { type: "said"; nodeId: string; steps: LessonStep[] }
  /** `steps`: the answer, when it's one in steps. */
  | { type: "asked"; x: Exchange; steps: LessonStep[] };

/** The answer to this question as steps. Every one that has been written is in there, also while more are coming. */
const answerSteps = (loop: LoopState, x: Exchange): LessonStep[] =>
  loop.asides[x.nodeId]?.find((l) => l.aside?.eventId === (x.run?.eventId ?? x.key))?.steps ?? [];

export function transcriptOf(loop: LoopState, nodes: TreeNode[], talk: Exchange[], { at }: Noted): Item[] {
  const asked = talk.map((x) => ({ time: x.at, item: { type: "asked" as const, x, steps: answerSteps(loop, x) } }));
  const said = flatten(nodes).flatMap(({ node }) => {
    const seen = loop.seen[node.id] ?? [];
    return (loop.lessons[node.id]?.steps ?? []).filter((s) => seen.includes(s.id)).sort((a, b) => seen.indexOf(a.id) - seen.indexOf(b.id)).map((step) => {
      // Seen on an earlier visit, so nobody knows when. But the steps of an answer are in the same list, and that has a time.
      const answers = asked.filter(({ item }) => item.steps.some((s) => seen.includes(s.id)));
      const next = answers.find(({ item }) => item.steps.some((s) => seen.indexOf(s.id) > seen.indexOf(step.id)));
      return { time: at[step.id] ?? (next ? next.time - 1 : (answers.at(-1)?.time ?? -1) + 1), item: { type: "said" as const, nodeId: node.id, steps: [step] } };
    });
  });
  const items: Item[] = [];
  for (const { item } of [...said, ...asked].sort((a, b) => a.time - b.time)) {
    const last = items.at(-1);
    if (item.type === "said" && last?.type === "said" && last.nodeId === item.nodeId) last.steps.push(...item.steps);
    else items.push(item);
  }
  return items;
}
