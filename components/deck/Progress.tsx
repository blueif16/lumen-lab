"use client";
// How far along the course the student is: a thin line of segments, one for each of the teacher's slides. Colour says it all.
import { useMemo } from "react";
import { pathTo } from "@/lib/client/tree";
import { copy } from "@/lib/copy";
import type { TreeNode } from "@/lib/types";
import { cx } from "./ui";

export function Progress({ nodes, currentId, onJump }: { nodes: TreeNode[]; currentId: string; onJump: (nodeId: string) => void }) {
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
    <nav aria-label={copy.tree.slides} className="relative z-20 bg-card px-3 pt-1">
      <ol className="flex gap-[3px]">
        {slides.map((n, i) => {
          const name = [`${n.label}. ${n.title}`, n.grown > 0 && copy.tree.grown(n.grown)].filter(Boolean).join(", ");
          return (
            <li key={n.id} className="min-w-0 flex-1">
              {/* The line is thin, the place to click is not. */}
              <button type="button" tabIndex={-1} title={name} aria-label={name} aria-current={i === at ? "step" : undefined} onClick={() => onJump(n.id)}
                className="group block w-full cursor-pointer py-1.5">
                <span className={cx("block h-[5px] rounded-[2px] group-hover:brightness-90",
                  i === at ? "bg-you" : n.grown ? "bg-slide" : i < at ? "bg-ink-dim/45" : "bg-line")} />
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
