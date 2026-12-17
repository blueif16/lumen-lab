// What the companion is busy with. One answer for the whole page, so that he and the chat never say different things.
import { useStore, type Exchange, type SessionStore } from "@/lib/client/session-store";
import type { Talk } from "@/lib/client/talk";
import { openAside, standing, trackOf, type LoopState } from "@/lib/lesson/loop";
import type { TreeNode } from "@/lib/types";
import { useTalk } from "./Listening";

export type Doing = "listening" | "thinking" | "answering" | "making" | "done";

interface Now {
  loop: LoopState;
  nodes: TreeNode[];
  talk: Exchange[];
  /** The microphone is on, there are words, and the sentence seems to be over. */
  listens: boolean; hears: boolean; isOver: boolean;
}

/** The first one that's true. Someone who is speaking comes before everything, and an open microphone alone is the least. */
export function doingOf({ loop, nodes, talk, listens, hears, isOver }: Now): Doing | null {
  const c = { nodes, now: 0 };
  const open = talk.filter((x) => x.run && x.run.phase !== "done" && x.run.phase !== "failed");
  const slides = talk.flatMap((x) => (x.promoted ? [...x.cards, x.promoted] : x.cards));
  if (hears && !isOver) return "listening";
  if (hears || loop.asking || standing(loop, c) === "thinking" || open.some((x) => !x.shown && !x.answer && !x.cards.length)) return "thinking";
  if ((loop.nodeId && openAside(loop, loop.nodeId)?.status === "writing") || open.some((x) => x.answer?.status === "streaming")) return "answering";
  if (slides.some((c) => c.status === "pending")) return "making";
  if (listens) return "listening";
  return trackOf(loop, c).aside && talk.findLast((x) => x.run)?.run?.phase === "done" ? "done" : null;
}

export function useDoing(store: SessionStore, nodes: TreeNode[], talk: Exchange[], voice: Talk): Doing | null {
  const loop = useStore(store, (s) => s.loop);
  const [listens, hears, isOver] = [useTalk(voice, (s) => s.on), useTalk(voice, (s) => s.words !== ""), useTalk(voice, (s) => s.over)];
  return doingOf({ loop, nodes, talk, listens, hears, isOver });
}
