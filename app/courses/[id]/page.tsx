import { notFound } from "next/navigation";
import { CourseBoard } from "@/components/course/CourseBoard";
import { getCourse } from "@/lib/ingest/courses";

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const detail = getCourse((await params).id);
  if (!detail) notFound();
  return <CourseBoard initial={detail} />;
}
