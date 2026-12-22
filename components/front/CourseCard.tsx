"use client";
// A course on /courses: one of ours, or one they made. The whole card opens the course's own page, where its slides are and
// where they start (docs/design/courses.md).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SlideStill } from "@/components/site/Pictures";
import { FORWARD } from "@/components/site/PageSlide";
import { addFromLibrary } from "@/lib/client/start-course";
import { copy } from "@/lib/copy";

const words = copy.courses;

export function CourseCard({ id, slug, title, note, cover, fill }: {
  /** null: one of ours that nobody has opened yet, so its slides still have to be read. */
  id: string | null; slug?: string; title: string; note: string; cover: string | null; fill: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");
  const add = async () => {
    if (!slug || state === "opening") return;
    setState("opening");
    try {
      router.push(`/courses/${await addFromLibrary(slug)}`, { transitionTypes: FORWARD });
    } catch {
      setState("failed");
    }
  };
  const inside = (
    <>
      <SlideStill id={cover} title={title} className="c-cover" />
      <span className="c-card-foot">
        <span className="min-w-0">
          <span className="c-card-title">{title}</span>
          <span className="c-card-note">{note}</span>
        </span>
        <span className="c-go">{state === "opening" ? copy.course.starting : words.open}</span>
      </span>
      {state === "failed" && <span role="alert" className="c-card-note">{words.openFailed}</span>}
    </>
  );
  return id
    ? <Link href={`/courses/${id}`} transitionTypes={FORWARD} className="c-card" style={{ background: fill }}>{inside}</Link>
    : <button type="button" onClick={add} aria-busy={state === "opening"} className="c-card" style={{ background: fill }}>{inside}</button>;
}
