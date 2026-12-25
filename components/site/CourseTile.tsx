"use client";
// A course in their collection: a big picture of it that comes alive when pointed at, what's in it, and how far they
// are. Clicking it opens the course page with its study map (docs/design/explore.md, "My courses").
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Constellation, Fan, Line } from "@/components/course/Figures";
import type { Card } from "@/components/course/news";
import { LINE, type Main } from "@/components/course/next";
import { unlessOffline, whyNot } from "@/components/course/ui";
import { words as course } from "@/components/course/words";
import { hasSlides, type CatalogEntry } from "@/lib/catalog";
import type { CollectionItem } from "@/lib/collection";
import { copy } from "@/lib/copy";
import { makeUnit } from "./api";
import { Star } from "./Marks";
import { EntryArt } from "./EntryArt";

const words = copy.collection;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** `card`: what it says, and what its button does (components/course/news.ts), the same as on /courses and on the course's own page. */
export function CourseTile({ item, card: { line: says, main, units, language }, index = 0, wide = false }: { item: CollectionItem; card: Card; index?: number; wide?: boolean }) {
  const href = `/courses/${item.id}`;
  const done = new Set(item.progress.done);
  const list = (units ?? item.slides).map((part) => part.title).filter(Boolean);
  const shown = list.slice(0, wide ? 6 : 4);
  // They stopped on that slide, and the button goes back to it.
  const stopped = item.progress.at && main?.label === copy.course.keepStudying ? item.slides.find((s) => s.id === item.progress.at!.slideId)?.title : undefined;
  const line = units
    ? units.map((u) => ({ key: String(u.n), state: LINE[u.state], here: u.here }))
    : item.slides.map((s) => ({ key: s.id, state: done.has(s.id) ? "done" as const : item.progress.started.includes(s.id) ? "started" as const : "todo" as const, here: item.progress.at?.slideId === s.id }));

  return (
    <div className={cx("group relative", wide && "lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-center lg:gap-12")}>
      <Link href={href} aria-hidden tabIndex={-1} className={cx("plate grain relative block overflow-hidden rounded-[22px] ring-1 ring-navy/10 transition-[box-shadow,transform] duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:-translate-y-1 group-hover:shadow-[0_40px_80px_-30px_rgb(21_24_58/0.3)] group-hover:ring-navy/25", wide ? "aspect-[16/9.5]" : "aspect-[16/10.5]")}>
        {item.slides.length > 0 ? <Fan slides={item.slides.slice(0, 3)} className="[&>div]:w-[56%]" />
          : units?.length ? <span className="absolute inset-[8%_10%_14%]"><Constellation units={units} seed={item.id} /></span>
          : <EntryArt slug={item.catalog} subject={item.subject} seed={index} className="absolute inset-0 h-full w-full" />}
        {/* What's in it: rises over the picture when they point at the course. */}
        {shown.length > 0 && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-full bg-gradient-to-t from-paper via-paper/92 to-transparent px-6 pt-16 pb-5 opacity-0 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100">
            <span className="block text-[13px] text-byrne-blue">{words.topics}</span>
            <ol className="mt-1.5 columns-2 gap-6 font-display text-[16px] leading-snug text-navy">
              {shown.map((t, i) => <li key={i} className="mb-1 break-inside-avoid truncate"><span className="mr-1.5 text-byrne-blue italic">{i + 1}</span>{t}</li>)}
              {list.length > shown.length && <li className="text-navy/65 italic">{words.more(list.length - shown.length)}</li>}
            </ol>
          </span>
        )}
      </Link>
      <span className={cx("block", wide ? "mt-6 lg:mt-0" : "mt-5 px-1")}>
        {stopped && wide && <span className="block text-[14px] text-byrne-blue">{words.pickUp}</span>}
        <Link href={href} lang={language} className={cx("mt-1 block rounded-sm font-display leading-[1.08] text-navy [overflow-wrap:anywhere] transition-colors duration-300 group-hover:text-byrne-blue", wide ? "text-[clamp(2.2rem,3.6vw,3.4rem)]" : "text-[27px]")}>{item.title}</Link>
        {wide && stopped && <span className="mt-3 block font-display text-[19px] text-navy/75 italic">{words.stoppedAt(stopped)}</span>}
        <span className={cx("flex items-center gap-2 text-navy/65", wide ? "mt-4 text-[16px]" : "mt-2 text-[14px]")}>
          {units && <span className="text-byrne-blue"><Star size={13} /></span>}
          {says}
        </span>
        {/* Under the words, as on the course's own page: he hangs below it. */}
        {line.length > 0 && <Line items={line} className={wide ? "mt-3 max-w-md" : "mt-1.5"} />}
        {wide && main && item.progress.at && <Go courseId={item.id} sessionId={item.progress.at.sessionId} main={main} />}
      </span>
    </div>
  );
}

const LEAF = "leaf mt-7 inline-flex h-12 items-center rounded-full px-7 text-[16px] font-semibold text-navy";

/** The one button: into the lesson they have, at the unit it names, or the next unit is made, which the course's own page then shows. */
function Go({ courseId, sessionId, main }: { courseId: string; sessionId: string; main: Main }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy: boolean; why?: string | null }>({ busy: false });
  const make = async (n: number) => {
    setState({ busy: true });
    const why = await makeUnit(courseId, n).then((r) => (r.ok ? null : r.error ?? course.unmadeStill), (e: unknown) => whyNot(e, course.unmadeStill));
    if (why) setState({ busy: false, why });
    else router.push(`/courses/${courseId}`);
  };
  return (
    <>
      {main.does === "make"
        ? <button type="button" disabled={state.busy} onClick={() => make(main.unit)} className={cx(LEAF, "cursor-pointer disabled:cursor-default")}>{state.busy ? copy.course.makingNow : main.label}</button>
        : <Link href={`/learn/${sessionId}${main.unit ? `?unit=${main.unit}` : ""}`} onClick={(e) => unlessOffline(e, (why) => setState({ busy: false, why }))} className={LEAF}>{main.label}</Link>}
      {state.why && <span role="alert" className="mt-3 block text-[15px] text-byrne-red-ink">{state.why}</span>}
    </>
  );
}

/** A course in the library (the catalog): its subject's art, what it covers, and whether its slides are made yet. */
export function EntryTile({ entry, added, index = 0 }: { entry: CatalogEntry; added: boolean; index?: number }) {
  const ready = hasSlides(entry);
  const shown = entry.topics.slice(0, 4);
  return (
    <Link href={`/explore/${entry.slug}`} className="group block rounded-[22px] outline-offset-4">
      <span className="plate grain relative block aspect-[16/10.5] overflow-hidden rounded-[22px] ring-1 ring-navy/10 transition-[box-shadow,transform] duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:-translate-y-1 group-hover:shadow-[0_40px_80px_-30px_rgb(21_24_58/0.3)] group-hover:ring-navy/25">
        <EntryArt slug={entry.slug} subject={entry.subject} seed={index} className="absolute inset-[5%_4%] h-[90%] w-[92%]" />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-full bg-gradient-to-t from-paper via-paper/92 to-transparent px-6 pt-16 pb-5 opacity-0 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
          <span className="block text-[13px] text-byrne-blue">{ready ? copy.explore.itsSlides : copy.explore.plan}</span>
          <ol className="mt-1.5 font-display text-[16px] leading-snug text-navy">
            {shown.map((t, i) => <li key={i} className="mb-1 truncate"><span className="mr-1.5 text-byrne-blue italic">{i + 1}</span>{t}</li>)}
          </ol>
        </span>
      </span>
      <span className="mt-5 block px-1">
        <span className="block text-[14px] text-byrne-blue">{copy.explore.subjects[entry.subject]}</span>
        <span className="mt-1 block font-display text-[25px] leading-[1.1] text-navy transition-colors duration-300 group-hover:text-byrne-blue">{entry.title}</span>
        <span className="mt-2 line-clamp-2 block text-[15px] leading-relaxed text-navy/65">{entry.about}</span>
        <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
          <span className={ready ? "text-navy/85" : "text-navy/65 italic"}>{ready ? copy.explore.slides(entry.topics.length) : copy.explore.notYet}</span>
          {added && <span className="flex items-center gap-1.5 text-byrne-blue"><Star size={12} />{copy.explore.added}</span>}
        </span>
      </span>
    </Link>
  );
}
