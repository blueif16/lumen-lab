import type { Metadata } from "next";
import { connection } from "next/server";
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
import { timedPage } from "@/lib/timing";

const words = copy.courses;
export const metadata: Metadata = { title: `${words.title} · ${copy.app.name}` };

const note = (c: { done: number; slides: number }) => (c.done ? copy.collection.progress(c.done, c.slides) : copy.explore.slides(c.slides));

/** In the front page's look: the name between the way back and who they are, one big box for their own slides, our own courses, and the ones they made. No bar at
 *  the top and no footer (docs/design/courses.md). */
export default async function Courses() {
  await connection(); // read the database for each visit, not once at build time
  await timedPage("/courses"); // where its time goes, in the log (lib/timing.ts)
  const me = await currentUser(), who = me?.id ?? null;
  const [demos, own] = await Promise.all([demoCourses(who), ownCourses(who)]);
  const ours = (
    <section key="ours" aria-labelledby="ours">
      <h2 id="ours" className="c-ours">{words.ours}</h2>
      <ul className="c-cards">
        {demos.map((c) => <li key={c.slug}><CourseCard id={c.id} slug={c.slug} title={c.title} note={note(c)} cover={c.cover} fill={courseFill(c.slug)} /></li>)}
      </ul>
    </section>
  );
  const yours = (
    <section key="yours" aria-labelledby="yours">
      <h2 id="yours" className="c-ours">{words.yours}</h2>
      {own.length
        ? <ul className="c-cards">{own.map((c) => <li key={c.id}><CourseCard id={c.id} title={c.title} note={c.cover ? note(c) : words.preparing} cover={c.cover} fill={courseFill(null)} /></li>)}</ul>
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
