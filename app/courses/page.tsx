import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { NewCourse } from "@/components/course/NewCourse";
import { CourseCard, EntryCard } from "@/components/site/Cards";
import { SUBJECT_BG, SubjectMark } from "@/components/site/Decor";
import { Shell } from "@/components/site/Shell";
import { findEntry, starters, SUBJECTS } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { listCourses } from "@/lib/ingest/courses";

export const metadata: Metadata = { title: `${copy.library.heading} · ${copy.app.name}` };

const COVERS = ["bg-answer", "bg-companion", "bg-failed", "bg-you"];
/** Counted from the oldest, so a course keeps its colour when another one is added. */
const cover = (age: number) => COVERS[age % COVERS.length];

export default async function Library() {
  await connection(); // read the database for each visit, not once at build time
  const courses = listCourses();
  const added = addedFromCatalog();
  return (
    <Shell at="library">
      <main className="mx-auto max-w-[76rem] px-5 pt-10 pb-20 sm:px-8 sm:pt-14">
        <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="min-w-0">
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{copy.library.heading}</h1>
            {courses.length === 0 && <p className="mt-6 max-w-xl text-lg text-ink-dim">{copy.library.empty}</p>}
            {courses.length > 0 && (
              <ul className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-5">
                {courses.map((c, i) => {
                  const entry = c.catalog ? findEntry(c.catalog) : null;
                  return (
                    <li key={c.id}>
                      <CourseCard id={c.id} title={c.title} slideCount={c.slideCount} ready={c.ready}
                        bg={entry ? SUBJECT_BG[entry.subject] : cover(courses.length - 1 - i)} subject={entry?.subject ?? null} />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="lg:sticky lg:top-24 lg:self-start"><NewCourse id="import" /></div>
        </div>

        <section aria-labelledby="starters" className="mt-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 id="starters" className="text-2xl font-semibold tracking-tight sm:text-3xl">{copy.library.starters}</h2>
              <p className="mt-2 max-w-xl text-[17px] text-ink-dim">{copy.library.startersBody}</p>
            </div>
            <Link href="/explore" className="rounded-md border-[1.5px] border-ink px-4 py-2 text-[15px] font-semibold hover:bg-ink hover:text-card">{copy.library.exploreAll}</Link>
          </div>
          <ul className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-5">
            {starters().map((e) => <li key={e.slug}><EntryCard entry={e} added={!!added[e.slug]} /></li>)}
            <li>
              <Link href="/explore" className="hatch flex h-full min-h-64 flex-col justify-between rounded-card border-2 border-dashed border-ink/35 p-5 hover:border-ink">
                <span aria-hidden className="flex flex-wrap gap-1 text-ink">{SUBJECTS.map((s) => <SubjectMark key={s} subject={s} size={40} />)}</span>
                <span className="text-lg font-semibold">{copy.library.exploreAll}</span>
              </Link>
            </li>
          </ul>
        </section>
      </main>
    </Shell>
  );
}
