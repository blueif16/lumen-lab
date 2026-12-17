import type { Metadata } from "next";
import { listCourses } from "@/lib/ingest/courses";
import { connection } from "next/server";
import { VoiceTest } from "./VoiceTest";

export const metadata: Metadata = { title: "Talk to the companion" };

/** Only for trying whether speech works here. It isn't connected to the companion in the deck yet. */
export default async function VoicePage() {
  await connection();
  const courses = listCourses();
  return <VoiceTest course={courses[0] ? { id: courses[0].id, title: courses[0].title } : null} />;
}
