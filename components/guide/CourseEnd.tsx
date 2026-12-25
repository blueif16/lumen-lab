"use client";
// The end of a course, or of a unit in it: the slides they haven't finished, what comes next and when, what stayed on a later
// day, what isn't sure yet, and the missed questions once more if they like. No score.
import Link from "next/link";
import { useEffect, useState } from "react";
import { copy } from "@/lib/copy";
import type { CourseStanding } from "@/lib/recall/types";
import { wayOn, type EndOf } from "./end";
import { words } from "./words";

const NAMED = 2;

interface Props {
  sessionId: string;
  courseId: string;
  nodeId: string;
  end: EndOf;
  /** The server has every answer they gave, so what it says about them is up to date. */
  isSent: boolean;
  /** To a slide they haven't finished. Its lesson begins at once. */
  onOpen: (nodeId: string) => void;
  /** To the first slide of a unit that isn't in this lesson yet. */
  onUnit: (n: number) => Promise<boolean>;
  /** Asks the missed ones once more. Missing: that's happening already. */
  onAgain?: () => void;
}

const link = "underline decoration-ink/30 underline-offset-4 hover:decoration-ink";
const main = "flex h-9 cursor-pointer items-center rounded-md bg-slide px-3.5 font-semibold hover:bg-slide/70 disabled:opacity-60";

export function CourseEnd({ sessionId, courseId, nodeId, end, isSent, onOpen, onUnit, onAgain }: Props) {
  const [standing, setStanding] = useState<CourseStanding | null>(null);
  // They pressed the button and are still here: once it can be pressed again, nothing came of it.
  const [hasAsked, setAsked] = useState(false);
  const [opening, setOpening] = useState<"busy" | "failed" | null>(null);
  const [showsAll, setShowsAll] = useState(false);
  const [now] = useState(() => Date.now());
  useEffect(() => {
    if (!isSent) return;
    const abort = new AbortController();
    // Without it the end is simply shorter.
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/recall?nodeId=${encodeURIComponent(nodeId)}`, { signal: abort.signal })
      .then(async (res) => { if (res.ok) setStanding((await res.json()) as CourseStanding); }).catch(() => {});
    return () => abort.abort();
  }, [sessionId, nodeId, isSent]);

  const { unit, next, slides, open } = end;
  const of = (what: string) => standing?.items.filter((i) => i.standing === what) ?? [];
  const solid = of("solid"), shaky = of("shaky"), fresh = of("new"), w = words.courseEnd;
  const named = showsAll ? open : open.slice(0, NAMED);
  const way = next && wayOn(next, now);
  const study = async (n: number) => {
    setOpening("busy");
    if (!(await onUnit(n))) setOpening("failed");
  };
  return (
    <div data-course-end className="grid grid-cols-1 gap-1.5">
      {open.length === 0 ? unit === null && <p>{w.finished(slides, slides)}</p> : (
        <div data-open-slides>
          <p>{w.finished(slides - open.length, slides)}</p>
          <ul className="mt-0.5 grid grid-cols-1 justify-items-start gap-0.5 pl-3 text-[0.92em]">
            {named.map((n) => <li key={n.id} className="max-w-full"><button type="button" onClick={() => onOpen(n.id)} className={`${link} block max-w-full cursor-pointer truncate`}>{n.title}</button></li>)}
            {named.length < open.length && <li><button type="button" onClick={() => setShowsAll(true)} className="cursor-pointer text-ink-dim hover:text-ink">{w.more(open.length - named.length)}</button></li>}
          </ul>
        </div>
      )}
      {next && <p data-next-unit>{w.next(next, way === "course", next.opensAt === null ? "" : copy.maps.wait(next.opensAt - now))}</p>}
      {solid.length > 0 && <p data-solid>{w.solid(solid.length)}</p>}
      {shaky.length > 0 && (
        <div data-shaky>
          <p>{w.shaky(shaky.length)}</p>
          <ul className="mt-0.5 grid gap-0.5 pl-3 text-[0.92em] text-ink-dim">
            {shaky.slice(0, NAMED).map((i) => <li key={i.id} className="line-clamp-1">{i.question}</li>)}
            {shaky.length > NAMED && <li>{w.more(shaky.length - NAMED)}</li>}
          </ul>
        </div>
      )}
      {fresh.length > 0 && <p data-fresh>{w.fresh(fresh.length)}</p>}
      {((hasAsked && onAgain) || opening === "failed") && <p role="alert">{w.noAnswer}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {way === "study" && <button type="button" disabled={opening === "busy"} onClick={() => void study(next!.n)} className={main}>{copy.course.study(next!.n)}</button>}
        {!!standing?.again && <button type="button" data-again disabled={!onAgain} onClick={() => { setAsked(true); onAgain?.(); }} className={main}>{w.askMissed}</button>}
        {way !== "study" && <Link href={`/courses/${courseId}`} className={way ? main : link}>{w.toCourse}</Link>}
        {!!standing?.items.length && <Link href="/recall" target="_blank" className={link}>{w.see}</Link>}
      </div>
    </div>
  );
}
