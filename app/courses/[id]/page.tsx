import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CourseBoard } from "@/components/course/CourseBoard";
import { lookOf } from "@/components/site/Cards";
import { Shell } from "@/components/site/Shell";
import { viewerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { getCourse, listCourses } from "@/lib/ingest/courses";

export async function generateMetadata({ params }: PageProps<"/courses/[id]">): Promise<Metadata> {
  const detail = getCourse((await params).id, await viewerId());
  return { title: detail ? `${detail.course.title} · ${copy.app.name}` : copy.app.name };
}

export default async function CoursePage({ params }: PageProps<"/courses/[id]">) {
  const who = await viewerId();
  const detail = getCourse((await params).id, who); // someone else's course is a 404
  if (!detail) notFound();
  return (
    <Shell at="library">
      <CourseBoard initial={detail} look={lookOf(listCourses(who), detail.course.id)} />
    </Shell>
  );
}
