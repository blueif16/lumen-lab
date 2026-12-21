import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AddButton } from "@/components/site/AddButton";
import { EntryTile } from "@/components/site/CourseTile";
import { EntryArt } from "@/components/site/EntryArt";
import { SlideStill } from "@/components/site/Pictures";
import { PlanButton } from "@/components/site/PlanButton";
import { Shell } from "@/components/site/Shell";
import { viewerId } from "@/lib/account";
import { bySubject, findEntry, hasSlides } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { timedPage } from "@/lib/timing";

export async function generateMetadata({ params }: PageProps<"/explore/[slug]">): Promise<Metadata> {
  const entry = findEntry((await params).slug);
  return { title: entry ? `${entry.title} · ${copy.app.name}` : copy.app.name };
}

/** A course in the library: what it covers and who it's for, its slides (or its plan), and a way to make it yours. */
export default async function Entry({ params }: PageProps<"/explore/[slug]">) {
  await connection(); // whether it's already yours is read for each visit
  await timedPage("/explore/:slug"); // where its time goes, in the log (lib/timing.ts)
  const entry = findEntry((await params).slug);
  if (!entry) notFound();
  const added = await addedFromCatalog(await viewerId());
  const mine = added[entry.slug];
  const ready = hasSlides(entry);
  const others = bySubject(entry.subject).filter((e) => e.slug !== entry.slug);
  const subject = copy.explore.subjects[entry.subject];

  return (
    <Shell at="explore">
      <header className="paper-ground grain relative overflow-hidden">
        <div className="relative mx-auto grid max-w-[84rem] items-center gap-10 px-5 pt-32 pb-20 sm:px-10 sm:pt-40 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div>
            <nav aria-label="Breadcrumb" className="flex gap-2 text-[15px] text-navy/70">
              <Link href="/explore" className="corner-link">{copy.explore.back}</Link>
              <span aria-hidden>/</span>
              <Link href={`/explore?subject=${entry.subject}`} className="corner-link">{subject}</Link>
            </nav>
            <h1 className="out-rise mt-6 font-display text-[clamp(2.6rem,5.4vw,4.6rem)] leading-[1.02] font-normal tracking-[-0.01em] text-balance">{entry.title}</h1>
            <p className="mt-5 max-w-xl font-display text-[21px] leading-snug text-navy/80">{entry.about}</p>
            <p className="mt-5 max-w-xl text-[15px] text-navy/65"><span className="text-byrne-blue">{copy.explore.audience}.</span> {entry.audience}</p>
            <div className="mt-9">
              {mine
                ? <Link href={`/courses/${mine}`} className="leaf inline-flex h-12 items-center rounded-full px-7 text-[16px] font-semibold text-navy">{copy.explore.open}</Link>
                : ready
                  ? <AddButton slug={entry.slug} />
                  : <>
                      <p className="max-w-lg text-[16px] leading-relaxed text-navy/70">{copy.explore.notYetBody}</p>
                      <div className="mt-5 flex flex-wrap items-center gap-x-7 gap-y-4">
                        <PlanButton topic={entry.title} />
                        <Link href="/courses#import" className="corner-link text-[16px]">{copy.explore.importOwn}</Link>
                      </div>
                    </>}
            </div>
          </div>
          <div data-alive className="relative aspect-[2/1] w-full max-lg:hidden">
            <EntryArt slug={entry.slug} subject={entry.subject} className="absolute inset-0 h-full w-full" />
          </div>
        </div>
      </header>

      <main className="bg-paper">
        <div className="mx-auto max-w-[84rem] px-5 py-20 sm:px-10">
          <section aria-labelledby="slides">
            <h2 id="slides" className="font-display text-[34px] leading-tight">{ready ? copy.explore.itsSlides : copy.explore.plan}</h2>
            <ol className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-x-6 gap-y-8">
              {entry.topics.map((t, i) => (
                <li key={i}>
                  {ready
                    ? <SlideStill id={null} title={t} n={i + 1} className="rounded-[10px] shadow-[0_24px_50px_-24px_rgb(21_24_58/0.3)]" />
                    : <span className="flex aspect-video flex-col justify-between rounded-[10px] border border-dashed border-navy/20 p-4 font-display text-[17px] leading-snug text-navy/65">
                        <span className="line-clamp-3">{t}</span>
                        <span className="self-end text-[13px] italic text-navy/65">{i + 1}</span>
                      </span>}
                </li>
              ))}
            </ol>
          </section>

          {others.length > 0 && (
            <section aria-labelledby="more" className="mt-28">
              <h2 id="more" className="font-display text-[clamp(2rem,3.4vw,2.8rem)] leading-tight">{copy.explore.more(subject)}</h2>
              <ul className="mt-10 grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-x-10 gap-y-14">
                {others.map((e, i) => <li key={e.slug}><EntryTile entry={e} added={!!added[e.slug]} index={i + 1} /></li>)}
              </ul>
            </section>
          )}
        </div>
      </main>
    </Shell>
  );
}
