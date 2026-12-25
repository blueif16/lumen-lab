"use client";
// The thing fills the window. A widget is playable, with its own frame: its title, and what it says while it gets ready or if
// it fails; what they answer in it counts as on the board. It is already saved and already alone, so the frame offers neither. What he wrote or drew sits on a sheet of the board's.
import Link from "next/link";
import { useState } from "react";
import { ThingAlone } from "@/components/board/ThingAlone";
import { createTries, postTries } from "@/lib/client/tries";
import type { StyleTokens } from "@/lib/types";
import type { SavedThing } from "@/lib/widgets/saved";
import { WORDS } from "../words";

export function Alone({ id, thing, tokens }: { id: string; thing: SavedThing; tokens: StyleTokens }) {
  const [tried] = useState(() => createTries(postTries(`/api/library/${encodeURIComponent(id)}/answers`, (tries) => ({ tries }))));
  const alone = <ThingAlone thing={thing} id={id} tokens={tokens} onTry={(answer) => tried({ at: Date.now(), answer })} />;
  return (
    <main className="flex h-dvh flex-col bg-ground p-3 sm:p-6">
      <Link href="/library" className="mb-3 self-start rounded-md px-1 text-sm text-ink-dim hover:text-ink">{WORDS.back}</Link>
      <div className="mx-auto min-h-0 w-full max-w-[1400px] flex-1" data-saved-widget={id}>
        {thing.type === "widget" ? alone : (
          <div className="h-full overflow-hidden rounded-card bg-card shadow-[0_0_0_1px_var(--color-line)]">
            {alone}
          </div>
        )}
      </div>
    </main>
  );
}
