"use client";
// /tour: a fresh session of the sample course, found by its title, and the tour starts in it. Every run is a new session, so
// nothing of the student's own is touched (docs/design/tour.md, "A real lesson").
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { copy } from "@/lib/copy";
import { startTour } from "@/lib/tour/steps";
import { tourStore } from "@/lib/tour/store";
import { plainButton } from "./Card";

/** The sample course is the one with this title. */
export const SAMPLE_TITLE = "VLAs in one sitting";
const words = copy.tour;

async function begin(): Promise<string | "noSample"> {
  const courses = (await (await fetch("/api/courses")).json()) as { id: string; title: string }[];
  const sample = courses.find((c) => c.title === SAMPLE_TITLE);
  if (!sample) return "noSample";
  const res = await fetch("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId: sample.id }) });
  if (!res.ok) throw new Error(String(res.status));
  const session = (await res.json()) as { id: string };
  tourStore.answered("yes");
  tourStore.set(startTour(session.id, sample.id, Date.now()));
  return session.id;
}

export function TourStart() {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const started = useRef(false);
  const go = () => {
    setProblem(null);
    begin().then(
      (id) => (id === "noSample" ? setProblem(words.noSample) : router.replace(`/learn/${id}`)),
      () => setProblem(words.startFailed),
    );
  };
  useEffect(() => {
    // Once, also when React runs the effect twice in development: each run would be a new session.
    if (started.current) return;
    started.current = true;
    go();
  });
  return (
    <main className="grid h-dvh place-content-center justify-items-center gap-5 px-6 text-center">
      <p className="text-lg" role="status">{problem ?? words.starting}</p>
      {problem && (
        <div className="flex gap-3">
          {problem === words.startFailed && <button type="button" onClick={go} className={plainButton}>{words.tryAgain}</button>}
          <Link href="/courses" className="grid h-9 place-items-center rounded-md px-3.5 text-ink-dim hover:bg-soft hover:text-ink">{words.toCourses}</Link>
        </div>
      )}
    </main>
  );
}
