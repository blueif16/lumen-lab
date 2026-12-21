"use client";
// The widget fills the window, playable, with its own frame: its title, and what it says while it gets ready or if it fails.
// It is already saved and already alone, so the frame offers neither.
import { WidgetFrame } from "@/components/widget/WidgetFrame";
import type { WidgetSpec } from "@/lib/board/types";
import type { StyleTokens } from "@/lib/types";

export function Alone({ id, spec, tokens }: { id: string; spec: WidgetSpec; tokens: StyleTokens }) {
  return (
    <main className="h-dvh bg-ground p-3 sm:p-6">
      <div className="mx-auto h-full max-w-[1400px]" data-saved-widget={id}>
        <WidgetFrame spec={spec} id={id} tokens={tokens} interactive onEvent={() => {}} />
      </div>
    </main>
  );
}
