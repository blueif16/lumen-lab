"use client";
// The tour outside the deck: the invitation on a first visit to the main page, and the last step, which happens on the real
// My courses page and course page, where students add their own slides (docs/design/tour.md, "Start, replay, skip, end").
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { MascotStyle } from "@/components/guide/Mascot";
import { copy } from "@/lib/copy";
import { gateMs, IMPORT_PAGE, type TourState } from "@/lib/tour/steps";
import { tourStore, useTour } from "@/lib/tour/store";
import type { MascotLook } from "@/lib/types";
import { Card, Said, textButton } from "./Card";
import { Ring } from "./Ring";

const words = copy.tour;
const NEW_COURSE = '[data-tour="import"]';
const DROP_ZONE = 'label:has(> input[type="file"])';
/** Pages that have their own tour, or none. */
const ELSEWHERE = /^\/(learn|tour|design|dev)(\/|$)/;

const neverAsked = () => true;
/** The outside pages' buttons: the yellow leaf for going on, a hairline for the other answer. */
const goButton = "leaf h-10 cursor-pointer rounded-full px-5 font-semibold text-navy";
const plainButton = "h-10 cursor-pointer rounded-full border border-navy/30 px-5 text-navy hover:border-byrne-blue hover:text-byrne-blue";

export function TourOnPages() {
  const path = usePathname();
  const tour = useTour();
  const asked = useSyncExternalStore(tourStore.subscribe, tourStore.wasAsked, neverAsked);
  const [closing, setClosing] = useState<string | null>(null);
  const [look, setLook] = useState<MascotLook | undefined>();
  useEffect(() => {
    fetch("/api/prefs").then((r) => (r.ok ? r.json() : null)).then((p) => p?.look && setLook(p.look), () => {});
  }, []);
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setClosing(null), gateMs(closing) + 1500);
    return () => clearTimeout(timer);
  }, [closing]);

  if (!path || ELSEWHERE.test(path)) return null;
  let content: React.ReactNode = null;
  if (tour?.status === "on" && tour.step === "import") content = <Coach tour={tour} path={path} onClosed={setClosing} />;
  else if (closing) content = <Card tour={null} taskKey="closing" onLeave={() => setClosing(null)}><Said text={closing} /></Card>;
  else if (path === "/search" && !asked && tour?.status !== "on") content = <Invite />;
  if (!content) return null;
  return (
    <MascotStyle look={look}>
      <div className="tour-outside pointer-events-none fixed bottom-5 right-5 z-50">{content}</div>
    </MascotStyle>
  );
}

function Invite() {
  return (
    <Card tour={null} taskKey="invite" onLeave={() => tourStore.answered("no")}
      actions={(
        <>
          <Link href="/tour" onClick={() => tourStore.answered("yes")} className={`${goButton} inline-grid place-items-center`}>{words.invite.start}</Link>
          <button type="button" onClick={() => tourStore.answered("no")} className={plainButton}>{words.invite.later}</button>
        </>
      )}>
      <span className="block font-display text-[22px] leading-snug">{words.invite.title}</span>
      <span className="mt-1.5 block text-[15px] text-ink-dim">{words.invite.body}</span>
    </Card>
  );
}

/** The course on this page, if it's one: its id. */
const courseOn = (path: string) => /^\/courses\/([^/]+)$/.exec(path)?.[1] ?? null;

async function slidesOf(id: string): Promise<number | null> {
  const res = await fetch(`/api/courses/${encodeURIComponent(id)}`);
  if (!res.ok) return null;
  return ((await res.json()) as { slides: unknown[] }).slides.length;
}

function Coach({ tour, path, onClosed }: { tour: TourState; path: string; onClosed: (line: string) => void }) {
  const courseId = courseOn(path);
  const isSample = courseId === tour.courseId;

  // The courses that exist as they set off, so the one they make can be told apart from one they already had.
  const known = !!tour.known;
  useEffect(() => {
    if (known) return;
    fetch("/api/courses").then((r) => (r.ok ? r.json() : null)).then((list: { id: string }[] | null) => {
      if (list) tourStore.apply({ type: "known", ids: list.map((c) => c.id) });
    }, () => {});
  }, [known]);

  // A course page: say which course, and how many slides it has now, until there are more than when they came.
  useEffect(() => {
    if (!courseId || isSample) return;
    let stopped = false;
    const look = async () => {
      const n = await slidesOf(courseId).catch(() => null);
      if (stopped || n === null) return;
      const t = tourStore.get();
      if (t?.step !== "import" || t.phase === "done") return;
      tourStore.apply(t.course?.id === courseId ? { type: "slides", id: courseId, slides: n } : { type: "course", id: courseId, slides: n });
    };
    void look();
    const timer = setInterval(look, 2000);
    return () => { stopped = true; clearInterval(timer); };
  }, [courseId, isSample]);

  // The green line, then the end.
  const isDone = tour.phase === "done";
  useEffect(() => {
    if (!isDone) return;
    const timer = setTimeout(() => {
      const after = tourStore.apply({ type: "continue" });
      if (after?.status === "finished") onClosed(words.finished);
    }, Math.max(0, gateMs(words.import.done) - (Date.now() - tour.since)) + 1000);
    return () => clearTimeout(timer);
  }, [isDone, tour.since, onClosed]);

  const leave = () => { tourStore.apply({ type: "leave" }); onClosed(words.left); };
  const finish = (
    <button type="button" onClick={() => { tourStore.apply({ type: "finish" }); onClosed(words.finished); }} className={textButton}>{words.import.finishHere}</button>
  );
  if (isDone) return <Card tour={tour} done taskKey="import-done" onLeave={leave}><Said text={words.import.done} /></Card>;
  if (path === "/courses") {
    return (
      <>
        <Card tour={tour} taskKey="import-home" onLeave={leave} footer={finish}><Said text={words.import.home} /></Card>
        <Ring selector={NEW_COURSE} />
        <ScrollTo selector={NEW_COURSE} />
      </>
    );
  }
  if (courseId && !isSample && tour.course?.id === courseId) {
    return (
      <>
        <Card tour={tour} taskKey="import-course" onLeave={leave} footer={finish}><Said text={words.import.course} /></Card>
        <Ring selector={DROP_ZONE} />
      </>
    );
  }
  // Their course is being looked up.
  if (courseId && !isSample) return null;
  return (
    <Card tour={tour} taskKey="import-elsewhere" onLeave={leave}
      actions={<Link href={IMPORT_PAGE} className={`${goButton} inline-grid place-items-center`}>{words.import.goHome}</Link>} footer={finish}>
      <Said text={words.import.elsewhere} />
    </Card>
  );
}

/** The import box sits low on My courses: bring it into view once, so the ring around it is seen. */
function ScrollTo({ selector }: { selector: string }) {
  useEffect(() => {
    const timer = setTimeout(() => document.querySelector(selector)?.scrollIntoView({ behavior: "smooth", block: "center" }), 300);
    return () => clearTimeout(timer);
  }, [selector]);
  return null;
}
