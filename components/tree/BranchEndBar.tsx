"use client";

import { branchExit } from "@/lib/client/tree";
import { copy } from "@/lib/copy";
import type { TreeNode } from "@/lib/types";

const button = "max-w-full cursor-pointer rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors";

/** The way out, on the last slide of a branch. Renders nothing anywhere else. */
export function BranchEndBar({ nodes, currentId, onJump }: { nodes: TreeNode[]; currentId: string; onJump: (nodeId: string) => void }) {
  const exit = branchExit(nodes, currentId);
  if (!exit) return null;
  const { back, next } = exit;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" title={back.title} onClick={() => onJump(back.id)} className={`${button} text-chalk ring-1 ring-inset ring-chalk-dim/50 hover:bg-board-2 hover:ring-chalk-dim`}>
        {copy.deck.backTo(back.label)}
      </button>
      {next ? (
        <button type="button" title={next.title} onClick={() => onJump(next.id)} className={`${button} bg-branch text-board hover:bg-chalk`}>
          {copy.deck.continueTo(next.label)}
        </button>
      ) : (
        <p className="px-1 text-sm text-chalk-dim">{copy.deck.endOfCourse}</p>
      )}
    </div>
  );
}
