// Their library: everything they saved from their boards, newest first, each opening alone at /library/<id>. An outside page,
// in Construction's colourway like the others (docs/UI.md); what he wrote or drew is shown as it was, and a widget by its kind
// and title (a picture by the picture itself).
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Shell } from "@/components/site/Shell";
import { viewerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { isMade } from "@/lib/images/schema";
import { listSavedThings } from "@/lib/widgets/library";
import type { SavedThing } from "@/lib/widgets/saved";
import { Preview } from "./Preview";
import { WORDS } from "./words";
import { timedPage } from "@/lib/timing";

export const metadata: Metadata = { title: `${WORDS.title} · ${copy.app.name}` };

const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** A picture's own image, if it has been made: the list shows it rather than its name alone. */
const pictureOf = (thing: SavedThing) => (thing.type === "widget" && thing.widget.kind === "image" && isMade(thing.widget.data) ? thing.widget.data : null);

export default async function Library() {
  await connection(); // a person's own library, read on every visit
  await timedPage("/library"); // where its time goes, in the log (lib/timing.ts)
  const saved = await listSavedThings(await viewerId());
  return (
    <Shell at={null}>
      <main className="paper-ground grain relative">
        <div className="mx-auto max-w-[84rem] px-5 pt-32 pb-24 sm:px-10 sm:pt-40">
          <h1 className="out-rise font-display text-[clamp(3rem,7vw,6rem)] leading-[0.98] font-normal tracking-[-0.015em]">{WORDS.title}</h1>
          <p className="out-rise mt-5 max-w-xl font-display text-[21px] leading-snug text-navy/75" style={{ animationDelay: "120ms" }}>
            {saved.length ? WORDS.lede : WORDS.empty}
          </p>
          {saved.length > 0 && (
            <ul className="mt-16 grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-x-8 gap-y-10" data-library>
              {saved.map((s) => {
                const picture = pictureOf(s.thing);
                return (
                  <li key={s.id} data-saved={s.id} data-kind={s.kind}>
                    <Link href={`/library/${s.id}`} className="group block">
                      <span className="plate relative block aspect-[16/10] overflow-hidden rounded-[18px] ring-1 ring-navy/10 transition-[box-shadow,transform] duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:-translate-y-0.5 group-hover:shadow-[0_30px_60px_-30px_rgb(21_24_58/0.3)] group-hover:ring-navy/25">
                        {picture ? (
                          // A generated picture from our own route; a web picture from its own address, as on the board.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={picture.source === "generated" ? `/api/images/${picture.asset}` : picture.url} alt={picture.alt} referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />
                        ) : s.thing.type !== "widget" ? (
                          <span className="absolute inset-0 overflow-hidden bg-paper-raised px-6 py-5"><Preview thing={s.thing} /></span>
                        ) : (
                          <span className="absolute inset-0 flex flex-col justify-end bg-paper-raised px-6 py-5">
                            <span className="font-display text-[26px] leading-[1.1] text-navy [overflow-wrap:anywhere]">{s.title}</span>
                          </span>
                        )}
                      </span>
                      <span className="mt-3 flex items-baseline justify-between gap-3 px-1 text-[14px]">
                        <span className="text-byrne-blue">{WORDS.kind[s.kind]}{picture && <span className="text-navy"> · {s.title}</span>}</span>
                        <span className="shrink-0 text-navy-soft">{WORDS.savedOn(day(s.createdAt))}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </main>
    </Shell>
  );
}
