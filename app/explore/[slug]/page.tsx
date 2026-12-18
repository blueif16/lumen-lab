import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AddButton } from "@/components/site/AddButton";
import { EntryCard } from "@/components/site/Cards";
import { SUBJECT_BG, SubjectMark } from "@/components/site/Decor";
import { Shell } from "@/components/site/Shell";
import { viewerId } from "@/lib/account";
import { bySubject, findEntry, hasSlides } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";

export async function generateMetadata({ params }: PageProps<"/explore/[slug]">): Promise<Metadata> {
  const entry = findEntry((await params).slug);
  return { title: entry ? `${entry.title} · ${copy.app.name}` : copy.app.name };
}

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export default async function Entry({ params }: PageProps<"/explore/[slug]">) {
  await connection(); // whether it's already yours is read for each visit
  const entry = findEntry((await params).slug);
  if (!entry) notFound();
  const added = addedFromCatalog(await viewerId());
  const mine = added[entry.slug];
  const ready = hasSlides(entry);
  const others = bySubject(entry.subject).filter((e) => e.slug !== entry.slug);
  const subject = copy.explore.subjects[entry.subject];

  return (
    <Shell at="explore">
      <div className={cx("relative overflow-hidden border-b-2 border-ink", SUBJECT_BG[entry.subject])}>
        <div aria-hidden className="paper-on-colour absolute inset-0" />
        <div aria-hidden className="absolute -right-6 -bottom-10 text-ink opacity-90 max-sm:hidden"><SubjectMark subject={entry.subject} size={260} /></div>
        <div className="relative mx-auto max-w-[76rem] px-5 pt-8 pb-12 sm:px-8 sm:pb-16">
          <nav aria-label="Breadcrumb" className="flex gap-2 text-[15px] font-medium">
            <Link href="/explore" className="underline-offset-4 hover:underline">{copy.explore.back}</Link>
            <span aria-hidden>/</span>
            <span>{subject}</span>
          </nav>
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">{entry.title}</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed">{entry.about}</p>
          <p className="mt-5 inline-flex flex-wrap gap-x-2 rounded-md bg-card/85 px-3 py-1.5 text-[15px]"><span className="font-semibold">{copy.explore.audience}</span>{entry.audience}</p>
        </div>
      </div>

      <main className="mx-auto max-w-[76rem] px-5 pt-10 pb-24 sm:px-8">
        <div className="flex flex-wrap items-center gap-4">
          {mine
            ? <Link href={`/courses/${mine}`} className="grid h-12 place-items-center rounded-md bg-slide px-6 font-semibold hover:bg-slide/75">{copy.explore.open}</Link>
            : ready
              ? <AddButton slug={entry.slug} />
              : <>
                  <p className="max-w-xl text-[17px] text-ink-dim">{copy.explore.noSlides}</p>
                  <Link href="/courses#import" className="grid h-11 place-items-center rounded-md border-[1.5px] border-ink bg-card px-5 text-[15px] font-semibold hover:bg-ink hover:text-card">{copy.explore.importOwn}</Link>
                </>}
        </div>

        <section aria-labelledby="slides" className="mt-12">
          <h2 id="slides" className="text-2xl font-semibold tracking-tight">{ready ? copy.explore.itsSlides : copy.explore.plan}</h2>
          <ol className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(min(100%,13.5rem),1fr))] gap-4">
            {entry.topics.map((t, i) => (
              <li key={i} className={cx("relative flex aspect-video flex-col justify-between overflow-hidden rounded-md p-4",
                ready ? "border-[1.5px] border-ink/20 bg-card" : "hatch border-2 border-dashed border-ink/30 text-ink-dim")}>
                <span className={cx("line-clamp-3 text-[15px] leading-snug", ready && "font-medium")}>{t}</span>
                <span className="text-right text-[13px] text-ink-dim">{i + 1}</span>
              </li>
            ))}
          </ol>
        </section>

        {others.length > 0 && (
          <section aria-labelledby="more" className="mt-16">
            <h2 id="more" className="text-2xl font-semibold tracking-tight">{copy.explore.more(subject)}</h2>
            <ul className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(min(100%,16.5rem),1fr))] gap-5">
              {others.map((e) => <li key={e.slug}><EntryCard entry={e} added={!!added[e.slug]} /></li>)}
            </ul>
          </section>
        )}
      </main>
    </Shell>
  );
}
