"use client";
// Stands in for a slide that isn't there yet, or didn't work out. Same place and size as the slide will have, on the same
// sheet with its crop marks, hatched like everything that isn't made yet. Green draws its outline while it's being made;
// coral edges it when it didn't work.
import "@/components/decor/decor.css";
import { copy } from "@/lib/copy";
import type { TreeNode } from "@/lib/types";
import { fitCanvas, type Size } from "./place";

export function NodeState({ node, stage, onRetry }: { node: TreeNode; stage: Size; onRetry: () => void }) {
  const box = fitCanvas(stage);
  const pending = node.status === "pending";
  return (
    <div className="decor-hatch absolute z-10 flex flex-col justify-center rounded-[2px] bg-card text-ink"
      style={{ left: box.x, top: box.y, width: box.w, height: box.h, padding: `0 ${box.w * 0.09}px` }}>
      <svg aria-hidden fill="none" className={`pointer-events-none absolute inset-3 h-[calc(100%-24px)] w-[calc(100%-24px)] ${pending ? "text-slide" : "text-failed"}`}>
        {pending && <rect x="1" y="1" width="calc(100% - 2px)" height="calc(100% - 2px)" rx="6" className="text-line" stroke="currentColor" strokeWidth={2} />}
        <rect x="1" y="1" width="calc(100% - 2px)" height="calc(100% - 2px)" rx="6" pathLength={1} stroke="currentColor" strokeWidth={2}
          className={pending ? "slide-drawing" : undefined} />
      </svg>
      <p className="text-slide-ink" style={{ fontSize: Math.max(15, box.w * 0.014) }}>{node.label}</p>
      <h1 className="mt-2 max-w-[24ch] font-semibold leading-[1.12] tracking-[-0.015em] text-balance" style={{ fontSize: Math.max(26, box.w * 0.04) }}>
        {node.title}
      </h1>
      <div role="status" className="mt-5 flex min-h-10 items-center gap-4 text-ink-dim" style={{ fontSize: Math.max(16, box.w * 0.014) }}>
        {pending ? copy.deck.building : copy.deck.failed}
        {!pending && (
          <button type="button" onClick={onRetry}
            className="key h-10 cursor-pointer rounded-[10px] bg-you px-4 text-[15px] font-semibold text-ink hover:brightness-[1.04]">
            {copy.deck.retry}
          </button>
        )}
      </div>
    </div>
  );
}
