import type { Metadata } from "next";
import { viewerId } from "@/lib/account";
import { listCourses } from "@/lib/ingest/courses";
import { connection } from "next/server";
import { VoiceTest } from "./VoiceTest";

export const metadata: Metadata = { title: "Talk to the companion" };

/** For trying speech on its own, without the deck: every sentence that would be asked becomes a line in a list. */
export default async function VoicePage() {
  await connection();
  const courses = await listCourses(await viewerId());
  return <VoiceTest course={courses[0] ? { id: courses[0].id, title: courses[0].title } : null} />;
}
