import type { Metadata } from "next";
import { connection } from "next/server";
import { ExploreBrowser } from "@/components/site/ExploreBrowser";
import { Shell } from "@/components/site/Shell";
import { SUBJECTS } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { viewerId } from "@/lib/account";
import { timedPage } from "@/lib/timing";

export const metadata: Metadata = { title: `${copy.explore.heading} · ${copy.app.name}` };

export default async function Explore({ searchParams }: PageProps<"/explore">) {
  await connection(); // which courses are already yours is read for each visit
  await timedPage("/explore"); // where its time goes, in the log (lib/timing.ts)
  const { subject } = await searchParams;
  const start = SUBJECTS.find((s) => s === subject) ?? null;
  return (
    <Shell at="explore">
      <main className="paper-ground grain relative">
        <div className="mx-auto max-w-[84rem] px-5 pt-32 pb-28 sm:px-10 sm:pt-40">
          <h1 className="out-rise font-display text-[clamp(3rem,7vw,6rem)] leading-[0.98] font-normal tracking-[-0.015em]">{copy.explore.heading}</h1>
          <p className="out-rise mt-5 max-w-2xl font-display text-[21px] leading-snug text-navy/75" style={{ animationDelay: "120ms" }}>{copy.explore.lede}</p>
          <ExploreBrowser added={await addedFromCatalog(await viewerId())} start={start} />
        </div>
      </main>
    </Shell>
  );
}
