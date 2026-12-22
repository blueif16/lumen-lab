"use client";
// One of our own courses on /courses. The whole card is one button: it goes straight into the lesson, a new one or the one
// they left (docs/design/courses.md). The cards' colours only tell the courses apart, as course covers may (docs/UI.md).
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SlideStill } from "@/components/site/Pictures";
import { startFromLibrary } from "@/lib/client/start-course";
import type { DemoCourse } from "@/lib/collection";
import { copy } from "@/lib/copy";

const words = copy.courses;
const FILLS = ["var(--color-answer)", "var(--color-companion)", "var(--color-slide)"];

export function CourseCard({ course, index }: { course: DemoCourse; index: number }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "opening" | "preparing" | "failed">("idle");
  const busy = state === "opening" || state === "preparing";
  const open = async () => {
    if (busy) return;
    setState("opening");
    try {
      router.push(`/learn/${course.sessionId ?? await startFromLibrary(course.slug, () => setState("preparing"))}`);
    } catch {
      setState("failed");
    }
  };
  const label = state === "opening" ? copy.course.starting : state === "preparing" ? words.preparing : course.sessionId ? words.keepGoing : words.start;
  return (
    <button type="button" onClick={open} aria-busy={busy} className="c-card" style={{ background: FILLS[index % FILLS.length] }}>
      <SlideStill id={course.cover} title={course.title} className="c-cover" />
      <span className="c-card-foot">
        <span className="min-w-0">
          <span className="c-card-title">{course.title}</span>
          <span className="c-card-note">{course.done ? copy.collection.progress(course.done, course.slides) : copy.explore.slides(course.slides)}</span>
        </span>
        <span className="c-go">{label}</span>
      </span>
      {state === "failed" && <span role="alert" className="c-card-note block">{copy.course.startFailed}</span>}
    </button>
  );
}
