import Link from "next/link";
import { connection } from "next/server";
import { NewCourse } from "@/components/course/NewCourse";
import { copy } from "@/lib/copy";
import { listCourses } from "@/lib/ingest/courses";

/** Slides drawn beside a course. Past this many the strip just looks full. */
const MAX_DRAWN = 24;

export default async function Home() {
  await connection(); // read the database for each visit, not once at build time
  const courses = listCourses();
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 sm:py-24">
      <h1 className="text-5xl font-semibold tracking-tight">{copy.home.heading}</h1>
      {courses.length === 0 && <p className="mt-6 text-lg text-chalk-dim">{copy.home.empty}</p>}
      {courses.length > 0 && (
        <ul className="mt-10 border-t border-board-line">
          {courses.map((c) => (
            <li key={c.id} className="border-b border-board-line">
              <Link href={`/courses/${c.id}`} className="group block py-5">
                <span className="flex items-baseline justify-between gap-6">
                  <span className="min-w-0 text-2xl font-medium [overflow-wrap:anywhere] group-hover:text-marker">{c.title}</span>
                  <span className="shrink-0 text-[15px] text-chalk-dim">{copy.home.slideCount(c.slideCount)}</span>
                </span>
                {c.slideCount > 0 && (
                  <span aria-hidden className="mt-3 flex flex-wrap gap-1">
                    {Array.from({ length: Math.min(c.slideCount, MAX_DRAWN) }, (_, i) => (
                      <span key={i} className={`aspect-video w-5 rounded-[2px] ${c.ready ? "bg-paper" : "border border-chalk-dim"}`} />
                    ))}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-12"><NewCourse /></div>
    </main>
  );
}
