"use client";
// The thing fills the window under the top of the courses' pages, with deleting it in the place of the account. A widget is
// playable, with its own frame: its title, and what it says while it gets ready or if it fails; what they answer in it counts
// as on the board. It is already saved and already alone, so the frame offers neither. What he wrote or drew sits on a sheet of the board's.
import { useState } from "react";
import { front } from "@/components/front/font";
import { Top } from "@/components/front/Top";
import { ThingAlone } from "@/components/board/ThingAlone";
import { PageSlide } from "@/components/site/PageSlide";
import { Shell } from "@/components/site/Shell";
import { createTries, postTries } from "@/lib/client/tries";
import type { SavedThing } from "@/lib/widgets/saved";
import { Remove } from "../Remove";
import { WORDS } from "../words";

export function Alone({ id, name, thing }: { id: string; name: string; thing: SavedThing }) {
  const [tried] = useState(() => createTries(postTries(`/api/library/${encodeURIComponent(id)}/answers`, (tries) => ({ tries }))));
  const alone = <ThingAlone thing={thing} id={id} onTry={(answer) => tried({ at: Date.now(), answer })} />;
  return (
    <PageSlide><Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main className="c-page c-alone">
        <h1 id="saved-name" className="sr-only">{name}</h1>
        <Top back={{ href: "/library", word: WORDS.title, label: WORDS.back }} end={<Remove id={id} about="saved-name" alone />} />
        <div className="c-thing" data-saved-widget={id}>
          {thing.type === "widget" ? alone : <div className="h-full overflow-hidden rounded-card bg-card shadow-[0_0_0_1px_var(--color-line)]">{alone}</div>}
        </div>
      </main>
    </Shell></PageSlide>
  );
}
