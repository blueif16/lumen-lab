import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CourseView } from "@/components/course/CourseView";
import { Shell } from "@/components/site/Shell";
import { findEntry } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { addedFromCatalog } from "@/lib/ingest/catalog";
import { getCourse } from "@/lib/ingest/courses";
import { progressOf } from "@/lib/progress";
import { viewerId } from "@/lib/account";
import { timedPage } from "@/lib/timing";

export async function generateMetadata({ params }: PageProps<"/courses/[id]">): Promise<Metadata> {
  const detail = await getCourse((await params).id, await viewerId());
  return { title: detail ? `${detail.course.title} · ${copy.app.name}` : copy.app.name };
}

export default async function CoursePage({ params }: PageProps<"/courses/[id]">) {
  await connection(); // progress changes with every lesson
  await timedPage("/courses/:id"); // where its time goes, in the log (lib/timing.ts)
  const { id } = await params;
  const who = await viewerId();
  const detail = await getCourse(id, who); // someone else's course is a 404
  if (!detail) notFound();
  const slug = Object.entries(await addedFromCatalog(who)).find(([, courseId]) => courseId === id)?.[0];
  return (
    <Shell at="library">
      <CourseView initial={detail} progress={await progressOf(id, who)} subject={slug ? findEntry(slug)?.subject ?? null : null} catalog={slug ?? null} />
    </Shell>
  );
}
