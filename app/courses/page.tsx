import type { Metadata } from "next";
import { after, connection } from "next/server";
import { waitingIn } from "@/components/course/keep-up";
import { KeepUp } from "@/components/course/KeepUp";
import { newsIn } from "@/components/course/news";
import { CourseCard } from "@/components/front/CourseCard";
import { courseFill } from "@/components/front/fills";
import { front } from "@/components/front/font";
import { ImportBox } from "@/components/front/ImportBox";
import { SidePiles } from "@/components/front/SidePiles";
import { Top } from "@/components/front/Top";
import { Ways } from "@/components/front/Ways";
import { PageSlide } from "@/components/site/PageSlide";
import { RoomNote } from "@/components/site/RoomNote";
import { Shell } from "@/components/site/Shell";
import { THEIRS } from "@/components/site/theirs";
import { currentUser } from "@/lib/account";
import { hasKept } from "@/lib/account/kept";
import { demoCourses, ownCourses } from "@/lib/collection";
import { copy } from "@/lib/copy";
import { resumeMaps } from "@/lib/roadmap/pipeline";
import { timedPage } from "@/lib/timing";

const words = copy.courses;
export const metadata: Metadata = { title: `${words.title} · ${copy.app.name}` };

/** In the front page's look: the name between the way back and who they are, one big box for their own slides, our own courses, and the ones they made. No bar at
 *  the top and no footer (docs/design/courses.md). */
export default async function Courses() {
  await connection(); // read the database for each visit, not once at build time
  await timedPage("/courses"); // where its time goes, in the log (lib/timing.ts)
  const me = await currentUser(), who = me?.id ?? null;
  const [demos, own, kept] = await Promise.all([demoCourses(), ownCourses(who), hasKept(who)]);
  const cards = await newsIn([...own, ...demos.flatMap(({ id, catalog }) => (id ? [{ id, catalog }] : []))], who);
  // A course whose plan was cut off is taken up again, or says that it failed, without anybody opening it (lib/roadmap/pipeline.ts).
  after(() => resumeMaps().catch((e: unknown) => console.error("[maps] looking for work that was cut off:", e)));
  const ours = (
    <section key="ours" aria-labelledby="ours">
      <h2 id="ours" className="c-ours">{words.ours}</h2>
      <ul className="c-cards">
        {demos.map((c) => {
          const card = c.id ? cards[c.id] : null;
          return <li key={c.catalog}><CourseCard id={c.id} slug={c.catalog} title={c.title} lang="en" note={card?.line ?? copy.explore.slides(c.slides)} cover={card?.cover ?? null} fill={courseFill(c.catalog)} /></li>;
        })}
      </ul>
    </section>
  );
  const yours = (
    <section key="yours" aria-labelledby="yours">
      <h2 id="yours" className="c-ours">{words.yours}</h2>
      {own.length
        ? <ul className="c-cards">{own.map((c) => <li key={c.id}><CourseCard id={c.id} title={c.title} lang={cards[c.id].language} note={cards[c.id].line} cover={cards[c.id].cover} fill={courseFill(null)} /></li>)}</ul>
        // Their place, before there are any.
        : <div className="c-cards"><p className="c-slot">{words.yoursEmpty}</p><span aria-hidden className="c-slot" /></div>}
    </section>
  );
  return (
    <><RoomNote who={who} /><PageSlide><Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main className="c-page">
        <Top back={{ href: "/", word: words.back, label: words.backLabel }} me={me} />
        <ImportBox id="import" />
        {/* Once they've made courses, those come first. */}
        {own.length ? [yours, ours] : [ours, yours]}
        {/* What they know and what they saved, once there is something there. */}
        {(kept.asked || kept.saved) && <Ways to={THEIRS.filter(({ href }) => (href === "/recall" && kept.asked) || (href === "/library" && kept.saved))} />}
      </main>
      <SidePiles />
      <KeepUp {...waitingIn(cards)} />
    </Shell></PageSlide></>
  );
}
