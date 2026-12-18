import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { NewCourse } from "@/components/course/NewCourse";
import { viewerId } from "@/lib/account";
import { Mascot } from "@/components/guide/Mascot";
import { EntryCard, lookOf } from "@/components/site/Cards";
import { Keycap, Segments, SUBJECT_BG, SubjectMark } from "@/components/site/Decor";
import { LiveFrame } from "@/components/site/LiveFrame";
import { AskScene, ImportScene, MakeScene, TeachScene, WishScene } from "@/components/site/Scenes";
import { Shell } from "@/components/site/Shell";
import { CATALOG, hasSlides, starters, SUBJECTS } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { listCourses } from "@/lib/ingest/courses";

const l = copy.landing;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
/** The page is read like a deck: the thin line at the top of each part says which part of five this is. */
const PARTS = 5;
const wrap = "mx-auto max-w-[76rem] px-5 sm:px-8";

/** Courses on the landing page: the ones with slides first, then one plan from each subject that isn't shown yet. */
function shelf() {
  const ready = starters();
  const shown = new Set(ready.map((e) => e.subject));
  const plans = SUBJECTS.filter((s) => !shown.has(s)).map((s) => CATALOG.find((e) => e.subject === s && !hasSlides(e))).filter((e) => !!e);
  return [...ready, ...plans].slice(0, 5);
}

const SCENES = [<TeachScene key="teach" />, <AskScene key="ask" />, <MakeScene key="make" />, <WishScene key="wish" />];
/** What to press for a row, when there is a key for it. */
const KEYS: (string[] | null)[] = [["→"], ["/", "V"], null, null];

function Part({ at, className, children, id }: { at: number; className?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={cx("py-20 sm:py-28", className)}>
      <div className={wrap}>
        <Segments total={PARTS} at={at} className="mb-10 max-w-xs" />
        {children}
      </div>
    </section>
  );
}

export default async function Landing() {
  await connection(); // your courses, and which catalog courses are already yours, are read for each visit
  const who = await viewerId();
  const added = addedFromCatalog(who);
  const courses = listCourses(who);
  const mine = courses.slice(0, 3);
  return (
    <Shell at="home">
      <main>
        {/* Someone who has courses already gets straight back to them. */}
        {mine.length > 0 && (
          <nav aria-label={copy.site.keepStudying} className="border-b border-ink/10 bg-card">
            <div className={cx(wrap, "flex items-center gap-x-4 gap-y-2 overflow-x-auto py-2.5 text-[15px] whitespace-nowrap")}>
              <span className="font-semibold">{copy.site.keepStudying}</span>
              {mine.map((c) => {
                const { bg } = lookOf(courses, c.id);
                return (
                  <Link key={c.id} href={`/courses/${c.id}`} className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-ink/6">
                    <span aria-hidden className={cx("h-3.5 w-6 rounded-[3px] border-[1.5px] border-ink", bg)} />{c.title}
                  </Link>
                );
              })}
              <Link href="/courses" className="ml-auto font-medium text-ink-dim underline-offset-4 hover:text-ink hover:underline">{copy.site.allYours}</Link>
            </div>
          </nav>
        )}
        {/* The hero: what it is, then the thing itself. */}
        <section className="relative overflow-hidden pt-12 pb-20 sm:pt-20 sm:pb-28">
          <div className={wrap}>
            <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end">
              <h1 className="text-[2.5rem] font-semibold leading-[1.05] tracking-tight text-balance sm:text-6xl">{l.heading}</h1>
              <div>
                <p className="max-w-xl text-lg leading-relaxed text-ink-dim">{l.lede}</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Link href="/courses#import" className="inline-flex h-12 items-center rounded-md bg-slide px-5 text-[16px] font-semibold hover:bg-slide/75">{l.importSlides}</Link>
                  <Link href="/explore" className="inline-flex h-12 items-center rounded-md border-2 border-ink bg-card px-5 text-[16px] font-semibold hover:bg-ink hover:text-card">{l.explore}</Link>
                </div>
              </div>
            </div>
            <div className="mt-12 sm:mt-16"><LiveFrame /></div>
          </div>
        </section>

        {/* Meet him: four things he does, each beside a small scene of him doing it. */}
        <Part at={1} className="ruled border-y-2 border-ink">
          <div className="max-w-2xl">
            <h2 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              <span className="relative">{l.meet.heading}<span aria-hidden className="absolute left-full top-[-0.35em] ml-1 hidden sm:block"><Mascot face="curious" size={52} /></span></span>
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-ink-dim">{l.meet.lede}</p>
          </div>
          <div className="mt-14 grid gap-20 sm:mt-20 sm:gap-28">
            {l.rows.map((row, i) => (
              <div key={row.title} className="grid items-center gap-8 md:grid-cols-2 md:gap-14">
                <div className={cx("max-w-lg", i % 2 === 1 && "md:order-2")}>
                  <h3 className="text-2xl font-semibold leading-tight tracking-tight sm:text-[2rem]">{row.title}</h3>
                  <p className="mt-4 text-[17px] leading-relaxed text-ink-dim">{row.body}</p>
                  {KEYS[i] && <p aria-hidden className="mt-5 flex gap-2">{KEYS[i].map((k) => <Keycap key={k}>{k}</Keycap>)}</p>}
                </div>
                <div className={cx("flex", i % 2 === 1 ? "md:justify-start" : "md:justify-end")}>{SCENES[i]}</div>
              </div>
            ))}
          </div>
        </Part>

        {/* Your own slides. */}
        <Part at={2}>
          <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-16">
            <div className="max-w-lg">
              <h2 className="text-3xl font-semibold tracking-tight sm:text-[2.6rem] sm:leading-[1.1]">{l.import.heading}</h2>
              <p className="mt-4 text-[17px] leading-relaxed text-ink-dim">{l.import.body}</p>
              <Link href="/courses#import" className="mt-7 inline-flex h-12 items-center rounded-md bg-slide px-5 text-[16px] font-semibold hover:bg-slide/75">{l.importSlides}</Link>
            </div>
            <ImportScene />
          </div>
        </Part>

        {/* Courses to start with, by subject. */}
        <Part at={3} className="border-y-2 border-ink bg-card">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-xl">
              <h2 className="text-3xl font-semibold tracking-tight sm:text-[2.6rem] sm:leading-[1.1]">{l.catalog.heading}</h2>
              <p className="mt-4 text-[17px] leading-relaxed text-ink-dim">{l.catalog.body}</p>
            </div>
            <Link href="/explore" className="inline-flex h-11 items-center rounded-md border-2 border-ink px-4 text-[15px] font-semibold hover:bg-ink hover:text-card">{l.catalog.all}</Link>
          </div>
          <ul className="mt-10 flex gap-3 overflow-x-auto pb-2">
            {SUBJECTS.map((s) => (
              <li key={s} className="shrink-0">
                <Link href={`/explore?subject=${s}`} className="flex items-center gap-2.5 rounded-full border-2 border-ink/15 bg-card py-1.5 pr-4 pl-1.5 text-[15px] font-semibold hover:border-ink">
                  <span className={cx("grid size-9 place-items-center rounded-full text-ink", SUBJECT_BG[s])}><SubjectMark subject={s} size={26} /></span>
                  {copy.explore.subjects[s]}
                </Link>
              </li>
            ))}
          </ul>
          <ul className="-mx-5 mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-3 sm:mx-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] sm:gap-5 sm:overflow-visible sm:px-0 sm:pb-0">
            {shelf().map((e) => <li key={e.slug} className="w-[15.5rem] shrink-0 snap-start sm:w-auto"><EntryCard entry={e} added={!!added[e.slug]} /></li>)}
          </ul>
        </Part>

        {/* Start. */}
        <Part at={4} id="start">
          <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-16">
            <div className="max-w-lg">
              <h2 className="text-3xl font-semibold tracking-tight sm:text-[2.6rem] sm:leading-[1.1]">{l.close.heading}</h2>
              <p className="mt-4 text-[17px] leading-relaxed text-ink-dim">{l.close.body}</p>
            </div>
            <div className="relative">
              <span aria-hidden className="absolute -top-9 right-10 z-10"><Mascot face="pleased" side="left" size={44} /></span>
              <div className="deck-stack mr-[18px] mb-[18px]"><NewCourse /></div>
            </div>
          </div>
        </Part>
      </main>
    </Shell>
  );
}
