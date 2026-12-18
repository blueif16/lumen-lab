"use client";
// A course in their collection: a big picture of it that comes alive when pointed at, what's in it, and how far they
// are. Clicking it opens the course page with its study map (docs/design/explore.md, "My courses").
import Link from "next/link";
import { useEffect, useState } from "react";
import { Constellation, Fan, Line } from "@/components/course/Figures";
import { hasSlides, type CatalogEntry } from "@/lib/catalog";
import type { CollectionItem } from "@/lib/collection";
import { copy } from "@/lib/copy";
import type { CourseMap } from "@/lib/roadmap/types";
import * as api from "./api";
import { Star } from "./Marks";
import { EntryArt } from "./EntryArt";

const words = copy.collection;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** A course with no slides may be a course map; only the map can say (the stand-in keeps maps in this browser). */
function useMap(item: CollectionItem) {
  const [map, setMap] = useState<CourseMap | null>(null);
  const empty = item.slides.length === 0;
  useEffect(() => {
    if (!empty) return;
    let live = true;
    api.getMap(item.id).then((m) => { if (live) setMap(m); }).catch(() => {});
    return () => { live = false; };
  }, [item.id, empty]);
  return map;
}

function status(item: CollectionItem, map: CourseMap | null): string {
  if (map) {
    if (map.status === "planning") return words.planning;
    const making = map.units.find((u) => u.status === "making");
    if (making) return words.unitMaking(making.n);
    return words.unitsReady(map.units.filter((u) => u.status === "ready").length, map.units.length);
  }
  if (item.slides.length === 0) return copy.explore.notYet;
  if (!item.ready) return words.reading;
  const { done, total } = item.progress;
  return done.length === 0 ? words.notStarted : words.progress(done.length, total);
}

function topics(item: CollectionItem, map: CourseMap | null): string[] {
  if (item.slides.length) return item.slides.map((s) => s.title).filter(Boolean);
  return map?.units.map((u) => u.title) ?? [];
}

export function CourseTile({ item, index = 0, wide = false }: { item: CollectionItem; index?: number; wide?: boolean }) {
  const map = useMap(item);
  const href = `/courses/${item.id}`;
  const done = new Set(item.progress.done);
  const list = topics(item, map);
  const shown = list.slice(0, wide ? 6 : 4);
  const stopped = item.progress.at ? item.slides.find((s) => s.id === item.progress.at!.slideId)?.title : undefined;
  const line = map
    ? map.units.map((u) => ({ key: String(u.n), state: u.status === "ready" ? "done" as const : u.status === "making" ? "making" as const : "todo" as const, here: false }))
    : item.slides.map((s) => ({ key: s.id, state: done.has(s.id) ? "done" as const : item.progress.started.includes(s.id) ? "started" as const : "todo" as const, here: item.progress.at?.slideId === s.id }));

  return (
    <div className={cx("group relative", wide && "lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-center lg:gap-12")}>
      <Link href={href} aria-hidden tabIndex={-1} data-ground="dark" className={cx("lapis-ground grain relative block overflow-hidden rounded-[22px] ring-1 ring-gold/15 transition-[box-shadow,transform] duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:-translate-y-1 group-hover:shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] group-hover:ring-gold/40", wide ? "aspect-[16/9.5]" : "aspect-[16/10.5]")}>
        {item.slides.length > 0 ? <Fan slides={item.slides.slice(0, 3)} className="[&>div]:w-[56%]" />
          : map && map.units.length > 0 ? <span className="absolute inset-[8%_10%_14%]"><Constellation units={map.units} seed={item.id} /></span>
          : <EntryArt slug={item.catalog} subject={item.subject} seed={index} className="absolute inset-0 h-full w-full" />}
        {/* What's in it: rises over the picture when they point at the course. */}
        {shown.length > 0 && (
          <span className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-full bg-gradient-to-t from-night via-night/92 to-transparent px-6 pt-16 pb-5 opacity-0 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100">
            <span className="block text-[13px] text-gold-pale/80">{words.topics}</span>
            <ol className="mt-1.5 columns-2 gap-6 font-display text-[16px] leading-snug text-bone">
              {shown.map((t, i) => <li key={i} className="mb-1 break-inside-avoid truncate"><span className="mr-1.5 text-gold/70 italic">{i + 1}</span>{t}</li>)}
              {list.length > shown.length && <li className="text-bone/55 italic">{words.more(list.length - shown.length)}</li>}
            </ol>
          </span>
        )}
      </Link>
      <span className={cx("block", wide ? "mt-6 lg:mt-0" : "mt-5 px-1")}>
        {wide && <span className="block text-[14px] text-gold-pale/85">{words.pickUp}</span>}
        <Link href={href} className={cx("mt-1 block rounded-sm font-display leading-[1.08] text-bone [overflow-wrap:anywhere] transition-colors duration-300 group-hover:text-gold-pale", wide ? "text-[clamp(2.2rem,3.6vw,3.4rem)]" : "text-[27px]")}>{item.title}</Link>
        {wide && stopped && <span className="mt-3 block font-display text-[19px] text-bone/75 italic">{words.stoppedAt(stopped)}</span>}
        {line.length > 0 && <Line items={line} className={wide ? "mt-6 max-w-md" : "mt-3"} />}
        <span className="mt-2 flex items-center gap-2 text-[14px] text-bone/65">
          {map && <span className="text-gold/80"><Star size={13} /></span>}
          {status(item, map)}
        </span>
        {wide && item.progress.at && <Link href={`/learn/${item.progress.at.sessionId}`} className="leaf mt-7 inline-flex h-12 items-center rounded-full px-7 text-[16px] font-semibold text-night">{copy.course.keepStudying}</Link>}
      </span>
    </div>
  );
}

/** A course in the library (the catalog): its subject's art, what it covers, and whether its slides are made yet. */
export function EntryTile({ entry, added, index = 0 }: { entry: CatalogEntry; added: boolean; index?: number }) {
  const ready = hasSlides(entry);
  const shown = entry.topics.slice(0, 4);
  return (
    <Link href={`/explore/${entry.slug}`} className="group block rounded-[22px] outline-offset-4">
      <span data-ground="dark" className="lapis-ground grain relative block aspect-[16/10.5] overflow-hidden rounded-[22px] ring-1 ring-gold/15 transition-[box-shadow,transform] duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:-translate-y-1 group-hover:shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] group-hover:ring-gold/40">
        <EntryArt slug={entry.slug} subject={entry.subject} seed={index} className="absolute inset-[5%_4%] h-[90%] w-[92%]" />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-full bg-gradient-to-t from-night via-night/92 to-transparent px-6 pt-16 pb-5 opacity-0 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
          <span className="block text-[13px] text-gold-pale/80">{ready ? copy.explore.itsSlides : copy.explore.plan}</span>
          <ol className="mt-1.5 font-display text-[16px] leading-snug text-bone">
            {shown.map((t, i) => <li key={i} className="mb-1 truncate"><span className="mr-1.5 text-gold/70 italic">{i + 1}</span>{t}</li>)}
          </ol>
        </span>
      </span>
      <span className="mt-5 block px-1">
        <span className="block text-[14px] text-gold-pale/80">{copy.explore.subjects[entry.subject]}</span>
        <span className="mt-1 block font-display text-[25px] leading-[1.1] text-bone transition-colors duration-300 group-hover:text-gold-pale">{entry.title}</span>
        <span className="mt-2 line-clamp-2 block text-[15px] leading-relaxed text-bone/65">{entry.about}</span>
        <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
          <span className={ready ? "text-bone/85" : "text-bone/50 italic"}>{ready ? copy.explore.slides(entry.topics.length) : copy.explore.notYet}</span>
          {added && <span className="flex items-center gap-1.5 text-gold"><Star size={12} />{copy.explore.added}</span>}
        </span>
      </span>
    </Link>
  );
}
