"use client";
// How far along the course the student is: a thin line of segments, one for each of the teacher's slides, and the count
// beside it. Colour says the rest: yellow where they are, green where something grew, ink where they've been.
import { useMemo } from "react";
import { pathTo } from "@/lib/client/tree";
import { copy } from "@/lib/copy";
import type { TreeNode } from "@/lib/types";
import { cx } from "./ui";

export function Progress({ nodes, currentId, onJump, className }: { nodes: TreeNode[]; currentId: string; onJump: (nodeId: string) => void; className?: string }) {
  const { slides, at } = useMemo(() => {
    const grown = new Map<string, number>();
    for (const n of nodes) {
      if (n.kind !== "branch") continue;
      const root = pathTo(nodes, n.id)[0]?.id;
      if (root) grown.set(root, (grown.get(root) ?? 0) + 1);
    }
    const trunk = nodes.filter((n) => n.kind === "trunk").map((n) => ({ ...n, grown: grown.get(n.id) ?? 0 }));
    const root = pathTo(nodes, currentId)[0]?.id;
    return { slides: trunk, at: trunk.findIndex((n) => n.id === root) };
  }, [nodes, currentId]);

  return (
    <nav aria-label={copy.tree.slides} className={cx("flex min-w-0 items-center gap-3", className)}>
      <ol className="flex min-w-0 flex-1 items-center gap-[3px]">
        {slides.map((n, i) => {
          const name = [`${n.label}. ${n.title}`, n.grown > 0 && copy.tree.grown(n.grown)].filter(Boolean).join(", ");
          const here = i === at;
          return (
            <li key={n.id} className="min-w-[5px] flex-1">
              {/* The line is thin, the place to click is not. */}
              <button type="button" tabIndex={-1} title={name} aria-label={name} aria-current={here ? "step" : undefined} onClick={() => onJump(n.id)}
                className="group flex h-6 w-full cursor-pointer items-center">
                <span className={cx("block w-full rounded-[3px] group-hover:brightness-90",
                  here ? "h-[9px] border-[1.5px] border-ink bg-you" : "h-[5px]",
                  !here && (n.grown ? "bg-slide" : i < at ? "bg-ink/40" : "bg-card shadow-[inset_0_0_0_1px_rgb(29_35_80/0.22)]"))} />
              </button>
            </li>
          );
        })}
      </ol>
      {at >= 0 && (
        <p aria-label={copy.around.positionLong(at + 1, slides.length)} className="shrink-0 whitespace-nowrap text-[13px] tabular-nums text-ink-dim">
          <span aria-hidden><span className="font-semibold text-ink">{at + 1}</span> {copy.around.of(slides.length)}</span>
        </p>
      )}
    </nav>
  );
}
