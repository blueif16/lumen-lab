"use client";
// /tour: a fresh session of the sample course (the heart), and the tour starts in it. A link to /tour starts it from anywhere;
// the front page's box starts it by itself (components/front/LessonBox.tsx). What beginning means is in lib/tour/begin.ts.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { copy } from "@/lib/copy";
import { beginTour } from "@/lib/tour/begin";
import { plainButton } from "./Card";

const words = copy.tour;

export function TourStart() {
  const router = useRouter();
  const [problem, setProblem] = useState<{ problem: string; again: boolean } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const started = useRef(false);
  const go = () => {
    setProblem(null);
    void beginTour(() => setPreparing(true)).then((begun) => ("sessionId" in begun ? router.replace(`/learn/${begun.sessionId}`) : setProblem(begun)));
  };
  useEffect(() => {
    // Once, also when React runs the effect twice in development: each run would be a new session.
    if (started.current) return;
    started.current = true;
    go();
  });
  return (
    <main className="grid h-dvh place-content-center justify-items-center gap-5 px-6 text-center">
      <p className="max-w-xl text-lg text-balance" role="status">{problem?.problem ?? (preparing ? words.preparing : words.starting)}</p>
      {problem && (
        <div className="flex gap-3">
          {problem.again && <button type="button" onClick={go} className={plainButton}>{words.tryAgain}</button>}
          <Link href="/courses" className="grid h-9 place-items-center rounded-md px-3.5 text-ink-dim hover:bg-soft hover:text-ink">{words.toCourses}</Link>
        </div>
      )}
    </main>
  );
}
