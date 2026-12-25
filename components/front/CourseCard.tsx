"use client";
// A course on /courses: one of ours, or one they made. The whole card opens the course's own page, where its slides are and
// where they start (docs/design/courses.md).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { whyNot } from "@/components/course/ui";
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
  const [state, setState] = useState<{ opening: boolean; why?: string }>({ opening: false });
  const add = async () => {
    if (!slug || state.opening) return;
    setState({ opening: true });
    try {
      router.push(`/courses/${await addFromLibrary(slug)}`, { transitionTypes: FORWARD });
    } catch (e) {
      setState({ opening: false, why: whyNot(e, words.openFailed) });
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
        <span className="c-go">{state.opening ? copy.course.starting : words.open}</span>
      </span>
      {state.why && <span role="alert" className="c-card-note">{state.why}</span>}
    </>
  );
  return id
    ? <Link href={`/courses/${id}`} transitionTypes={FORWARD} className="c-card" style={{ background: fill }}>{inside}</Link>
    : <button type="button" onClick={add} aria-busy={state.opening} className="c-card" style={{ background: fill }}>{inside}</button>;
}
