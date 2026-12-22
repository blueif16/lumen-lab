import type { Metadata } from "next";
import { connection } from "next/server";
import { CourseCard } from "@/components/front/CourseCard";
import { front } from "@/components/front/font";
import { ImportBox } from "@/components/front/ImportBox";
import { Name } from "@/components/front/Name";
import { Shell } from "@/components/site/Shell";
import { viewerId } from "@/lib/account";
import { demoCourses } from "@/lib/collection";
import { copy } from "@/lib/copy";
import { timedPage } from "@/lib/timing";

const words = copy.courses;
export const metadata: Metadata = { title: `${words.title} · ${copy.app.name}` };

/** In the front page's look: the name, one big box for their own slides, and our own courses under it. No bar at the top and
 *  no footer (docs/design/courses.md). */
export default async function Courses() {
  await connection(); // read the database for each visit, not once at build time
  await timedPage("/courses"); // where its time goes, in the log (lib/timing.ts)
  const demos = await demoCourses(await viewerId());
  return (
    <Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <main className="c-page">
        <Name />
        <ImportBox id="import" />
        <section aria-labelledby="ours">
          <h2 id="ours" className="c-ours">{words.ours}</h2>
          <ul className="c-cards">
            {demos.map((c, i) => <li key={c.slug}><CourseCard course={c} index={i} /></li>)}
          </ul>
        </section>
      </main>
    </Shell>
  );
}
