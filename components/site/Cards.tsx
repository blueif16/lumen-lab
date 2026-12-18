// Course cards: one for a course in the library, one for a course of your own.
import Link from "next/link";
import { findEntry, hasSlides, type CatalogEntry, type Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { SlideRow, SUBJECT_BG, SubjectMark } from "./Decor";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const COVERS = ["bg-answer", "bg-companion", "bg-failed", "bg-you"];
/**
 * A course's colour and mark: its subject's when it came from the catalog, otherwise a colour counted from the oldest course,
 * so a course keeps its colour when another one is added. `courses` is newest first, as listCourses() gives them.
 */
export function lookOf(courses: { id: string; catalog: string | null }[], id: string): { bg: string; subject: Subject | null } {
  const i = courses.findIndex((c) => c.id === id);
  const entry = i >= 0 && courses[i].catalog ? findEntry(courses[i].catalog!) : null;
  return entry ? { bg: SUBJECT_BG[entry.subject], subject: entry.subject } : { bg: COVERS[Math.max(0, courses.length - 1 - i) % COVERS.length], subject: null };
}

/** Three slides in a stack: the mark of a course made from your own slides. */
export function StackMark({ size = 56 }: { size?: number }) {
  const s = { fill: "var(--color-card)", stroke: "currentColor", strokeWidth: 2.5, strokeLinejoin: "round" } as const;
  return (
    <svg aria-hidden viewBox="0 0 64 64" width={size} height={size}>
      <rect {...s} x="18" y="10" width="38" height="24" rx="2" opacity={0.5} />
      <rect {...s} x="13" y="20" width="38" height="24" rx="2" opacity={0.8} />
      <rect {...s} x="8" y="30" width="38" height="24" rx="2" />
      <path d="M14 38 H32 M14 44 H26" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function Cover({ bg, subject, slides, made, tall = false }: { bg: string; subject: Subject | null; slides: number; made: boolean; tall?: boolean }) {
  return (
    <span aria-hidden className={cx("relative block overflow-hidden", tall ? "h-44" : "h-36", bg)}>
      <span className="paper-on-colour absolute inset-0" />
      <span className="absolute right-4 top-4 text-ink">{subject ? <SubjectMark subject={subject} /> : <StackMark />}</span>
      <SlideRow count={slides} made={made} className="absolute bottom-4 left-4 right-24" />
    </span>
  );
}

const card = "group flex h-full flex-col overflow-hidden rounded-card border-[1.5px] border-ink/15 bg-card transition-[border-color,translate] duration-150 hover:-translate-y-0.5 hover:border-ink";

export function EntryCard({ entry, added }: { entry: CatalogEntry; added: boolean }) {
  const ready = hasSlides(entry);
  return (
    <Link href={`/explore/${entry.slug}`} className={card}>
      <Cover bg={SUBJECT_BG[entry.subject]} subject={entry.subject} slides={entry.topics.length} made={ready} />
      <span className="flex flex-1 flex-col px-4 pt-3.5 pb-4">
        <span className="text-[13px] font-medium text-ink-dim">{copy.explore.subjects[entry.subject]}</span>
        <span className="mt-0.5 text-lg font-semibold leading-snug text-balance">{entry.title}</span>
        <span className="mt-1.5 line-clamp-2 text-[15px] leading-snug text-ink-dim">{entry.about}</span>
        <span className="mt-auto flex flex-wrap items-center gap-2 pt-4 text-[13px] font-medium">
          {ready
            ? <span className="rounded-full bg-ink px-2.5 py-1 text-card">{copy.explore.slides(entry.topics.length)}</span>
            : <span className="hatch rounded-full border-[1.5px] border-dashed border-ink/40 px-2.5 py-0.5 text-ink-dim">{copy.explore.notYet}</span>}
          {added && <span className="rounded-full border-[1.5px] border-ink/20 px-2.5 py-0.5">{copy.explore.added}</span>}
        </span>
      </span>
    </Link>
  );
}

export function CourseCard({ id, title, slideCount, ready, bg, subject }: { id: string; title: string; slideCount: number; ready: boolean; bg: string; subject: Subject | null }) {
  return (
    <Link href={`/courses/${id}`} className={card}>
      <Cover bg={bg} subject={subject} slides={slideCount} made={ready} />
      <span className="flex flex-1 flex-col px-4 pt-3.5 pb-4">
        <span className="text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{title}</span>
        <span className="mt-auto pt-2 text-[15px] text-ink-dim">{ready ? copy.home.slideCount(slideCount) : slideCount ? copy.home.notReady : copy.home.empty}</span>
      </span>
    </Link>
  );
}
