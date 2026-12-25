"use client";
// The end of a course says how they really stand: the slides they finished, what stayed on a later day, what isn't sure yet,
// and the missed questions once more if they like. No score.
import Link from "next/link";
import { useEffect, useState } from "react";
import type { CourseStanding } from "@/lib/recall/types";
import type { LessonPlace, TreeNode } from "@/lib/types";
import { words } from "./words";

const NAMED = 2;

interface Props {
  sessionId: string;
  nodeId: string;
  nodes: TreeNode[];
  places: Record<string, LessonPlace>;
  /** The server has every answer they gave, so what it says about them is up to date. */
  isSent: boolean;
  /** Asks the missed ones once more. Missing: that's happening already. */
  onAgain?: () => void;
}

export function CourseEnd({ sessionId, nodeId, nodes, places, isSent, onAgain }: Props) {
  const [standing, setStanding] = useState<CourseStanding | null>(null);
  // They pressed the button and are still here: once it can be pressed again, nothing came of it.
  const [hasAsked, setAsked] = useState(false);
  useEffect(() => {
    if (!isSent) return;
    const abort = new AbortController();
    // Without it the end is simply shorter.
    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/recall?nodeId=${encodeURIComponent(nodeId)}`, { signal: abort.signal })
      .then(async (res) => { if (res.ok) setStanding((await res.json()) as CourseStanding); }).catch(() => {});
    return () => abort.abort();
  }, [sessionId, nodeId, isSent]);

  const slides = nodes.filter((n) => n.kind === "trunk");
  const of = (what: string) => standing?.items.filter((i) => i.standing === what) ?? [];
  const solid = of("solid"), shaky = of("shaky"), fresh = of("new"), w = words.courseEnd;
  return (
    <div data-course-end className="grid gap-1.5">
      <p>{w.finished(slides.filter((n) => places[n.id]?.done).length, slides.length)}</p>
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
      {hasAsked && onAgain && <p role="alert">{w.noAnswer}</p>}
      {!!standing?.items.length && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {standing.again > 0 && <button type="button" data-again disabled={!onAgain} onClick={() => { setAsked(true); onAgain?.(); }} className="h-9 cursor-pointer rounded-md bg-slide px-3.5 font-semibold hover:bg-slide/70 disabled:opacity-60">{w.askMissed}</button>}
          <Link href="/recall" target="_blank" className="underline decoration-ink/30 underline-offset-4 hover:decoration-ink">{w.see}</Link>
        </div>
      )}
    </div>
  );
}
