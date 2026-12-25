import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CourseView } from "@/components/course/CourseView";
import { planAtFirst } from "@/components/course/failed";
import { courseFill } from "@/components/front/fills";
import { front } from "@/components/front/font";
import { SidePiles } from "@/components/front/SidePiles";
import { PageSlide } from "@/components/site/PageSlide";
import { RoomNote } from "@/components/site/RoomNote";
import { Shell } from "@/components/site/Shell";
import { findEntry } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { courseOpenTo, getCourse, isTheirs } from "@/lib/ingest/courses";
import { progressOf, whoseIn } from "@/lib/progress";
import { currentUser, viewerId } from "@/lib/account";
import { timedPage } from "@/lib/timing";

export async function generateMetadata({ params }: PageProps<"/courses/[id]">): Promise<Metadata> {
  const detail = await getCourse((await params).id, await viewerId());
  if (!detail) notFound(); // the tab says so too (app/not-found.tsx)
  return { title: `${detail.course.title} · ${copy.app.name}` };
}

/** The step between /courses and a lesson: all the course's slides, how far they are, and where they start. In the front
 *  page's look, under the name (docs/design/courses.md). */
export default async function CoursePage({ params }: PageProps<"/courses/[id]">) {
  await connection(); // progress changes with every lesson
  await timedPage("/courses/:id"); // where its time goes, in the log (lib/timing.ts)
  const { id } = await params;
  const me = await currentUser(), who = me?.id ?? null;
  const [detail, row] = await Promise.all([getCourse(id, who), courseOpenTo(id, who)]); // someone else's course is a 404
  if (!detail || !row) notFound();
  const [progress, { asOf, ...plan }] = await Promise.all([progressOf(id, who, whoseIn(row)), planAtFirst(id)]);
  const slug = row.catalog, entry = slug ? findEntry(slug) : null;
  return (
    <><RoomNote who={who} /><PageSlide><Shell at={null} corners={false} footer={false} className={`front ${front.variable}`}>
      <CourseView me={me} initial={detail} progress={progress} plan={plan} asOf={asOf} subject={entry?.subject ?? null} about={entry?.about} catalog={slug} mine={isTheirs(row, who)} fill={courseFill(slug)} />
      <SidePiles />
    </Shell></PageSlide></>
  );
}
