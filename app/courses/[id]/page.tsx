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

export async function generateMetadata({ params }: PageProps<"/courses/[id]">): Promise<Metadata> {
  const detail = getCourse((await params).id);
  return { title: detail ? `${detail.course.title} · ${copy.app.name}` : copy.app.name };
}

export default async function CoursePage({ params }: PageProps<"/courses/[id]">) {
  await connection(); // progress changes with every lesson
  const { id } = await params;
  const detail = getCourse(id);
  if (!detail) notFound();
  const slug = Object.entries(addedFromCatalog()).find(([, courseId]) => courseId === id)?.[0];
  return (
    <Shell at="library">
      <CourseView initial={detail} progress={progressOf(id)} subject={slug ? findEntry(slug)?.subject ?? null : null} catalog={slug ?? null} />
    </Shell>
  );
}
