import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { waitingIn } from "@/components/course/keep-up";
import { KeepUp } from "@/components/course/KeepUp";
import { newsIn } from "@/components/course/news";
import { CourseTile, EntryTile } from "@/components/site/CourseTile";
import { Home } from "@/components/site/Home";
import { RoomNote } from "@/components/site/RoomNote";
import { Shell } from "@/components/site/Shell";
import { TourInvite } from "@/components/tour/TourOnPages";
import { CATALOG } from "@/lib/catalog";
import { collection } from "@/lib/collection";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { viewerId } from "@/lib/account";
import { timedPage } from "@/lib/timing";

export const metadata: Metadata = { title: copy.search.title };

const words = copy.collection;

/** The main page: the box over the art; under it, their own courses, and a few from the library. */
export default async function Main() {
  await connection(); // your courses are read for each visit
  await timedPage("/search"); // where its time goes, in the log (lib/timing.ts)
  const who = await viewerId();
  const items = await collection(who);
  const added = await addedFromCatalog(who);
  const feature = items[0]?.progress.at ? items[0] : null;
  const hasStudied = items.some((item) => item.progress.at);
  const recent = (feature ? items.slice(1) : items).slice(0, 3);
  const shown = feature ? [feature, ...recent] : recent;
  const cards = await newsIn(shown, who, { known: Object.fromEntries(shown.map((item) => [item.id, item.progress])) });
  // One from each of three subjects, so the first look at the library is varied.
  const picks = ["tides", "fractions", "characters"].map((slug) => CATALOG.find((e) => e.slug === slug)).filter((e) => !!e);
  return (
    <><RoomNote who={who} /><Shell at="home">
      <main>
        <Home>
          <div className="bg-paper">
            {items.length > 0 && (
              <section aria-labelledby="yours" className="mx-auto max-w-[84rem] px-5 pt-24 pb-8 sm:px-10">
                <div className="flex flex-wrap items-baseline justify-between gap-4">
                  <h2 id="yours" className="font-display text-[clamp(2.2rem,4vw,3.2rem)] leading-tight">{copy.home.heading}</h2>
                  <Link href="/courses" className="corner-link text-[16px]">{words.all}</Link>
                </div>
                {feature && <div className="mt-12"><CourseTile item={feature} card={cards[feature.id]} wide /></div>}
                {recent.length > 0 && (
                  <ul className="mt-16 grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-x-10 gap-y-14">
                    {recent.map((item, i) => <li key={item.id}><CourseTile item={item} card={cards[item.id]} index={i} /></li>)}
                  </ul>
                )}
              </section>
            )}
            <section aria-labelledby="library" className="mx-auto max-w-[84rem] px-5 pt-24 pb-28 sm:px-10">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 id="library" className="font-display text-[clamp(2.2rem,4vw,3.2rem)] leading-tight">{words.library}</h2>
                  <p className="mt-2 max-w-xl text-[17px] leading-relaxed text-navy/70">{words.libraryBody}</p>
                </div>
                <Link href="/explore" className="corner-link text-[16px]">{copy.library.exploreAll}</Link>
              </div>
              <ul className="mt-12 grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-x-10 gap-y-14">
                {picks.map((e, i) => <li key={e.slug}><EntryTile entry={e} added={!!added[e.slug]} index={i} /></li>)}
              </ul>
            </section>
          </div>
        </Home>
      </main>
    </Shell><KeepUp {...waitingIn(cards)} />{!hasStudied && <TourInvite />}</>
  );
}
