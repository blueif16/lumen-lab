import type { Metadata } from "next";
import { after, connection } from "next/server";
import { linesOf } from "@/components/course/news";
import { words as course } from "@/components/course/words";
import { CourseCard } from "@/components/front/CourseCard";
import { courseFill } from "@/components/front/fills";
import { front } from "@/components/front/font";
import { ImportBox } from "@/components/front/ImportBox";
import { SidePiles } from "@/components/front/SidePiles";
import { Top } from "@/components/front/Top";
import { PageSlide } from "@/components/site/PageSlide";
import { RoomNote } from "@/components/site/RoomNote";
import { Shell } from "@/components/site/Shell";
import { currentUser } from "@/lib/account";
import { demoCourses, ownCourses } from "@/lib/collection";
import { copy } from "@/lib/copy";
import { dueIn } from "@/lib/recall/store";
import { resumeMaps } from "@/lib/roadmap/pipeline";
import { timedPage } from "@/lib/timing";

const words = copy.courses;
export const metadata: Metadata = { title: `${words.title} · ${copy.app.name}` };

/** One of ours. The line of a course they made comes from components/course/news.ts. */
const note = (c: { done: number; slides: number }, due: number) => {
  const line = c.done ? copy.collection.progress(c.done, c.slides) : copy.explore.slides(c.slides);
  return due ? course.card.also(line, course.card.due(due)) : line;
};

/** In the front page's look: the name between the way back and who they are, one big box for their own slides, our own courses, and the ones they made. No bar at
 *  the top and no footer (docs/design/courses.md). */
export default async function Courses() {
  await connection(); // read the database for each visit, not once at build time
  await timedPage("/courses"); // where its time goes, in the log (lib/timing.ts)
  const me = await currentUser(), who = me?.id ?? null;
  const [{ demos, due }, own, lines] = await Promise.all([
    demoCourses(who).then(async (demos) => ({ demos, due: who ? await dueIn(demos.flatMap((c) => c.id ?? []), who) : {} as Record<string, number> })),
    ownCourses(who), linesOf(who),
  ]);
  // A course whose plan was cut off is taken up again, or says that it failed, without anybody opening it (lib/roadmap/pipeline.ts).
  after(() => resumeMaps().catch((e: unknown) => console.error("[maps] looking for work that was cut off:", e)));
  const ours = (
    <section key="ours" aria-labelledby="ours">
      <h2 id="ours" className="c-ours">{words.ours}</h2>
      <ul className="c-cards">
        {demos.map((c) => <li key={c.slug}><CourseCard id={c.id} slug={c.slug} title={c.title} note={note(c, due[c.id ?? ""] ?? 0)} cover={c.cover} fill={courseFill(c.slug)} /></li>)}
      </ul>
    </section>
  );
  const yours = (
    <section key="yours" aria-labelledby="yours">
      <h2 id="yours" className="c-ours">{words.yours}</h2>
      {own.length
        ? <ul className="c-cards">{own.map((c) => <li key={c.id}><CourseCard id={c.id} title={c.title} note={lines[c.id] ?? words.preparing} cover={c.cover} fill={courseFill(null)} /></li>)}</ul>
        // Their place, before there are any.
        : <div className="c-cards"><p className="c-slot">{words.yoursEmpty}</p><span aria-hidden className="c-slot" /></div>}
    </section>
  );
  return (
    <PageSlide><Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main className="c-page">
        <Top back={{ href: "/", word: words.back, label: words.backLabel }} me={me} />
        <ImportBox id="import" />
        {/* Once they've made courses, those come first. */}
        {own.length ? [yours, ours] : [ours, yours]}
      </main>
      <SidePiles />
      <RoomNote who={who} />
    </Shell></PageSlide>
  );
}
