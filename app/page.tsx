import Link from "next/link";
import { connection } from "next/server";
import { NewCourse } from "@/components/course/NewCourse";
import { copy } from "@/lib/copy";
import { listCourses } from "@/lib/ingest/courses";

/** Slides drawn on a course's cover. Past this many the cover just looks full. */
const MAX_DRAWN = 24;
const COVERS = ["bg-answer", "bg-companion", "bg-failed", "bg-you"];
/** Counted from the oldest, so a course keeps its colour when another one is added. */
const cover = (age: number) => COVERS[age % COVERS.length];

export default async function Home() {
  await connection(); // read the database for each visit, not once at build time
  const courses = listCourses();
  return (
    <main className="mx-auto max-w-5xl px-6 py-14">
      <h1 className="text-4xl font-semibold tracking-tight">{copy.home.heading}</h1>
      {courses.length === 0 && <p className="mt-4 text-lg text-ink-dim">{copy.home.empty}</p>}
      {courses.length > 0 && (
        <ul className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-5">
          {courses.map((c, i) => (
            <li key={c.id}>
              <Link href={`/courses/${c.id}`} className="block h-full overflow-hidden rounded-card border border-line bg-card hover:border-ink-dim">
                <span aria-hidden className={`flex h-32 flex-wrap content-end gap-1.5 p-4 ${cover(courses.length - 1 - i)}`}>
                  {Array.from({ length: Math.min(c.slideCount, MAX_DRAWN) }, (_, n) => (
                    <span key={n} className={`aspect-video w-7 rounded-[2px] ${c.ready ? "bg-card" : "border-[1.5px] border-card"}`} />
                  ))}
                </span>
                <span className="block px-4 py-3.5">
                  <span className="block text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{c.title}</span>
                  <span className="mt-0.5 block text-[15px] text-ink-dim">{copy.home.slideCount(c.slideCount)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-12 max-w-xl"><NewCourse /></div>
    </main>
  );
}
