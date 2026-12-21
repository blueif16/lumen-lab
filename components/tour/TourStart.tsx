"use client";
// /tour: a fresh session of the sample course (the heart), found by its library entry or its title, and the tour starts in it.
// Every run is a new session, so nothing of the student's own is touched (docs/design/tour.md, "A real lesson"). This is the
// tour's one way in: a link to /tour starts it from anywhere.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { playInSession } from "@/lib/client/speech";
import { copy } from "@/lib/copy";
import { startTour } from "@/lib/tour/steps";
import { tourStore } from "@/lib/tour/store";
import { plainButton } from "./Card";

/** The sample course: the library's entry, or a course with its title from before the library had it. */
export const SAMPLE_TITLE = "The heart and circulation";
const SAMPLE_ENTRY = "heart";
const words = copy.tour;

/** Theirs already, or added to their courses from the library (made once for everyone, then shared). */
async function sampleCourse(): Promise<string | null> {
  const courses = (await (await fetch("/api/courses")).json()) as { id: string; title: string; catalog: string | null }[];
  const mine = courses.find((c) => c.catalog === SAMPLE_ENTRY) ?? courses.find((c) => c.title === SAMPLE_TITLE);
  if (mine) return mine.id;
  const res = await fetch(`/api/catalog/${SAMPLE_ENTRY}`, { method: "POST" });
  return res.ok ? ((await res.json()) as { id: string }).id : null;
}

/** A course added from the library has its slides read first; a lesson can start once they're done (CourseDetail.ready). */
async function untilReady(id: string, waiting: () => void) {
  for (let tries = 0; tries < 160; tries++) {
    const res = await fetch(`/api/courses/${id}`, { cache: "no-store" });
    if (res.ok && ((await res.json()) as { ready: boolean }).ready) return;
    if (tries === 0) waiting();
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("the sample course never got ready");
}

async function begin(waiting: () => void): Promise<string | "noSample"> {
  const sampleId = await sampleCourse();
  if (!sampleId) return "noSample";
  await untilReady(sampleId, waiting);
  const sample = { id: sampleId };
  const res = await fetch("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId: sample.id }) });
  if (!res.ok) throw new Error(String(res.status));
  const session = (await res.json()) as { id: string };
  // The board the tour opens on slide 2 (lib/tour/board.ts). Without it the tour still runs; that step can be skipped.
  await fetch(`/api/sessions/${session.id}/tour-board`, { method: "POST" }).catch(() => null);
  // He talks the tour through: this session opens in Play, paused until they start him. Their other sessions keep their own.
  playInSession(session.id);
  tourStore.answered("yes");
  tourStore.set(startTour(session.id, sample.id, Date.now()));
  return session.id;
}

export function TourStart() {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const started = useRef(false);
  const go = () => {
    setProblem(null);
    begin(() => setPreparing(true)).then(
      (id) => (id === "noSample" ? setProblem(words.noSample) : router.replace(`/learn/${id}`)),
      () => setProblem(words.startFailed),
    );
  };
  useEffect(() => {
    // In the front page's demo box (?embed=1): marked after React has the page, so it never differs from what was served.
    // The mark stays on through the move to the lesson, which keeps the same document (components/tour/tour.css).
    if (new URLSearchParams(location.search).has("embed")) document.documentElement.setAttribute("data-embed", "");
    // Once, also when React runs the effect twice in development: each run would be a new session.
    if (started.current) return;
    started.current = true;
    go();
  });
  return (
    <main className="grid h-dvh place-content-center justify-items-center gap-5 px-6 text-center">
      <p className="text-lg" role="status">{problem ?? (preparing ? words.preparing : words.starting)}</p>
      {problem && (
        <div className="flex gap-3">
          {problem === words.startFailed && <button type="button" onClick={go} className={plainButton}>{words.tryAgain}</button>}
          <Link href="/courses" className="grid h-9 place-items-center rounded-md px-3.5 text-ink-dim hover:bg-soft hover:text-ink">{words.toCourses}</Link>
        </div>
      )}
    </main>
  );
}
