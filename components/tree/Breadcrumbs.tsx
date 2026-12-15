"use client";

import { copy } from "@/lib/copy";
import { pathTo } from "@/lib/client/tree";
import type { TreeNode } from "@/lib/types";

export function Breadcrumbs({ nodes, currentId, onJump }: { nodes: TreeNode[]; currentId: string; onJump: (nodeId: string) => void }) {
  const path = pathTo(nodes, currentId);
  if (!path.length) return null;
  return (
    <nav aria-label={copy.tree.path}>
      <ol className="flex items-center text-sm">
        {path.map((node, i) => {
          const name = node.kind === "trunk" ? copy.tree.slide(node.label) : node.label;
          const look = `rounded px-1.5 py-1 ${node.kind === "branch" ? "text-[13px]" : "font-medium"}`;
          return (
            <li key={node.id} className="flex items-center">
              {i > 0 && <span aria-hidden className="px-0.5 text-ink-dim">›</span>}
              {node.id === currentId ? (
                <span aria-current="page" title={node.title} className={`${look} ${node.kind === "branch" ? "text-slide-ink" : "text-ink"}`}>{name}</span>
              ) : (
                <button type="button" title={node.title} onClick={() => onJump(node.id)} className={`${look} cursor-pointer text-ink-dim transition-colors hover:bg-soft hover:text-ink`}>
                  {name}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
