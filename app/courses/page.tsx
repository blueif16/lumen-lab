import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { NewCourse } from "@/components/course/NewCourse";
import { CourseTile, EntryTile } from "@/components/site/CourseTile";
import { Search } from "@/components/site/Search";
import { Shell } from "@/components/site/Shell";
import { starters } from "@/lib/catalog";
import { collection } from "@/lib/collection";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { viewerId } from "@/lib/account";
import { timedPage } from "@/lib/timing";

export const metadata: Metadata = { title: `${copy.collection.title} · ${copy.app.name}` };

const words = copy.collection;

/** Their own collection: the course they studied last, big, then every other one, then ways to add more. */
export default async function MyCourses() {
  await connection(); // read the database for each visit, not once at build time
  await timedPage("/courses"); // where its time goes, in the log (lib/timing.ts)
  const who = await viewerId();
  const items = await collection(who);
  const added = await addedFromCatalog(who);
  const [first, ...rest] = items;
  const feature = first?.progress.at ? first : null;
  const grid = feature ? rest : items;
  return (
    <Shell at="library">
      <main className="paper-ground grain relative">
        <div className="mx-auto max-w-[84rem] px-5 pt-32 pb-24 sm:px-10 sm:pt-40">
          <h1 className="out-rise font-display text-[clamp(3rem,7vw,6rem)] leading-[0.98] font-normal tracking-[-0.015em]">{words.heading}</h1>
          <p className="out-rise mt-5 max-w-xl font-display text-[21px] leading-snug text-navy/75" style={{ animationDelay: "120ms" }}>
            {items.length ? words.lede : words.empty}
          </p>

          {feature && <section className="mt-16 sm:mt-20"><CourseTile item={feature} wide /></section>}

          {grid.length > 0 && (
            <ul className="mt-20 grid grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] gap-x-10 gap-y-16">
              {grid.map((item, i) => <li key={item.id}><CourseTile item={item} index={i} /></li>)}
            </ul>
          )}

          <div className="mt-28 grid gap-10 lg:grid-cols-2 lg:gap-14">
            <section aria-labelledby="find-h" className="flex flex-col">
              <h2 id="find-h" className="font-display text-[34px] leading-tight">{words.search}</h2>
              <p className="mt-2 max-w-md text-[16px] leading-relaxed text-navy/70">{copy.search.offer}</p>
              <Search size="small" className="mt-6" />
            </section>
            <NewCourse id="import" />
          </div>
        </div>

        <section aria-labelledby="starters" className="bg-paper">
          <div className="mx-auto max-w-[84rem] px-5 py-24 sm:px-10">
            <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
              <div>
                <h2 id="starters" className="font-display text-[clamp(2.2rem,4vw,3.2rem)] leading-tight">{copy.library.starters}</h2>
                <p className="mt-3 text-[17px] leading-relaxed text-navy/70">{copy.library.startersBody}</p>
                <Link href="/explore" className="corner-link mt-6 inline-block text-[16px]">{copy.library.exploreAll}</Link>
              </div>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-x-10 gap-y-14">
                {starters().map((e, i) => <li key={e.slug}><EntryTile entry={e} added={!!added[e.slug]} index={i} /></li>)}
              </ul>
            </div>
          </div>
        </section>
      </main>
    </Shell>
  );
}
