import type { Metadata } from "next";
import { connection } from "next/server";
import { Banner } from "@/components/site/Banner";
import { ExploreBrowser } from "@/components/site/ExploreBrowser";
import { Shell } from "@/components/site/Shell";
import { viewerId } from "@/lib/account";
import { SUBJECTS } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";

export const metadata: Metadata = { title: `${copy.explore.heading} · ${copy.app.name}` };

export default async function Explore({ searchParams }: PageProps<"/explore">) {
  await connection(); // which courses are already yours is read for each visit
  const { subject } = await searchParams;
  const start = SUBJECTS.find((s) => s === subject) ?? null;
  return (
    <Shell at="explore">
      <main className="mx-auto max-w-[76rem] px-5 pt-10 pb-24 sm:px-8 sm:pt-14">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_26rem]">
          <div>
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{copy.explore.heading}</h1>
            <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-dim">{copy.explore.lede}</p>
          </div>
          <Banner />
        </div>
        <ExploreBrowser added={addedFromCatalog(await viewerId())} start={start} />
      </main>
    </Shell>
  );
}
