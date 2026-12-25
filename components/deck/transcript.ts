// The chat as a transcript: what the companion has said in the lesson and what the student has asked, in the order it happened.
// The steps and the questions come from the store. Only when a step first came up, and what was picked there, is noted here.
import { useEffect, useState } from "react";
import type { Exchange, SessionStore } from "@/lib/client/session-store";
import { flatten } from "@/lib/client/tree";
import { currentStep, streamOf, type LoopState } from "@/lib/lesson/loop";
import type { LessonStep, TreeNode } from "@/lib/types";

/** The steps of every lesson are called s1, s2 and so on, so a step is known by its lesson too. */
export const stepKey = (loop: LoopState, nodeId: string, stepId: string) => `${streamOf(loop, nodeId, stepId)?.id} ${stepId}`;

export interface Noted {
  /** When each step first came up (stepKey). null: on another day, and nobody knows when. */
  at: Record<string, number | null>;
  /** What they picked last, on a step with something to choose. */
  picked: Record<string, number>;
}

/** What is known as the page opens. The loop remembers the last hours, also over a reload. */
export function notedBefore(loop: LoopState): Noted {
  const at: Noted["at"] = {};
  for (const [nodeId, steps] of Object.entries(loop.seen)) for (const id of steps) {
    at[stepKey(loop, nodeId, id)] = loop.cameUp[nodeId]?.find((x) => x.stepId === id && x.lessonId === streamOf(loop, nodeId, id)?.id)?.at ?? null;
  }
  return { at, picked: {} };
}
export function noteNow(was: Noted, loop: LoopState, now: number): Noted {
  const step = currentStep(loop);
  if (!step) return was;
  const key = stepKey(loop, loop.nodeId!, step.id);
  const isNew = !(key in was.at), hasPicked = loop.picked !== null && was.picked[key] !== loop.picked;
  if (!isNew && !hasPicked) return was;
  return { at: isNew ? { ...was.at, [key]: now } : was.at, picked: hasPicked ? { ...was.picked, [key]: loop.picked! } : was.picked };
}

/** Notes it for as long as the page is open, also while the chat is closed. */
export function useNoted(store: SessionStore): Noted {
  const [noted, setNoted] = useState(() => notedBefore(store.getState().loop));
  useEffect(() => {
    const look = () => setNoted((was) => noteNow(was, store.getState().loop, Date.now()));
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
  // A step nobody knows the time of was there before all the ones with a time: after the one before it, going down the slides,
  // and between the questions it was between.
  const first = Math.min(...Object.values(at).filter((t) => t !== null));
  let before = 0;
  const said = flatten(nodes).flatMap(({ node }) => {
    const seen = loop.seen[node.id] ?? [];
    // The steps of an answer are in the same list, and an answer has a time.
    const answers = asked.map(({ time, item }) => ({ time, from: seen.findIndex((id) => item.steps.some((s) => s.id === id)) })).filter((x) => x.from >= 0);
    return (loop.lessons[node.id]?.steps ?? []).filter((s) => seen.includes(s.id)).sort((a, b) => seen.indexOf(a.id) - seen.indexOf(b.id)).map((step) => {
      const i = seen.indexOf(step.id);
      const guess = () => (before = Math.min(first - 1, ...answers.filter((x) => x.from > i).map((x) => x.time - 1), Math.max(before, ...answers.filter((x) => x.from < i).map((x) => x.time + 1))));
      return { time: at[stepKey(loop, node.id, step.id)] ?? guess(), item: { type: "said" as const, nodeId: node.id, steps: [step] } };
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
