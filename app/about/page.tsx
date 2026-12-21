import { connection } from "next/server";
import Link from "next/link";
import { Search } from "@/components/site/Search";
import { AboutSections, wrap } from "@/components/site/AboutSections";
import { LiveFrame } from "@/components/site/LiveFrame";
import { Shell } from "@/components/site/Shell";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { viewerId } from "@/lib/account";

const l = copy.landing;

export default async function Landing() {
  await connection(); // your courses, and which catalog courses are already yours, are read for each visit
  const added = await addedFromCatalog(await viewerId());
  return (
    <Shell at="about">
      <main>
        {/* The hero: what it is, then the thing itself. */}
        <section data-ground="light" className="relative pt-28 pb-20 sm:pt-36 sm:pb-28">
          <div className={wrap}>
            <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end">
              <h1 className="text-[2.5rem] font-semibold leading-[1.05] tracking-tight text-balance sm:text-6xl">{l.heading}</h1>
              <div>
                <p className="max-w-xl text-lg leading-relaxed text-ink-dim">{l.lede}</p>
                {/* The same box as the main page: what do you want to learn? */}
                <Search size="small" className="relative z-30 mt-6 max-w-xl" />
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[16px] font-semibold">
                  <Link href="/courses#import" className="underline-offset-4 hover:underline">{l.importSlides}</Link>
                  <Link href="/explore" className="underline-offset-4 hover:underline">{l.explore}</Link>
                </div>
              </div>
            </div>
            <div className="mt-12 sm:mt-16"><LiveFrame /></div>
          </div>
        </section>

        <AboutSections added={added} />
      </main>
    </Shell>
  );
}
