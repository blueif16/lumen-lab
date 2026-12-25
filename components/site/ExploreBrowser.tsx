"use client";
// The catalog: a plate of art for each subject to pick from, a box that narrows it by words, and a shelf per subject.
import { useDeferredValue, useState } from "react";
import { CATALOG, SUBJECTS, type CatalogEntry, type Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { EntryTile } from "./CourseTile";
import { Star } from "./Marks";
import { SubjectArt } from "./Pictures";
import { useHelp } from "./useHelp";
import { HelpWords } from "./withHelp";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const words = (e: CatalogEntry) => [e.title, e.about, e.audience, copy.explore.subjects[e.subject], ...e.topics].join(" ").toLowerCase();

export function ExploreBrowser({ added, start = null }: { added: Record<string, string>; /** The subject picked when the page opens. */ start?: Subject | null }) {
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState<Subject | null>(start);
  const q = useDeferredValue(query.trim().toLowerCase());
  const { help, danger } = useHelp(query);
  const found = CATALOG.filter((e) => (!subject || e.subject === subject) && (!q || q.split(/\s+/).every((w) => words(e).includes(w))));
  const grid = (list: CatalogEntry[]) => (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-x-10 gap-y-14">
      {list.map((e, i) => <li key={e.slug}><EntryTile entry={e} added={!!added[e.slug]} index={i} /></li>)}
    </ul>
  );

  return (
    <>
      <div role="group" aria-label={copy.explore.all} className="-mx-5 mt-14 flex snap-x gap-4 scroll-px-5 overflow-x-auto px-5 pb-3 sm:mx-0 sm:grid sm:grid-cols-5 sm:overflow-visible sm:px-0">
        {SUBJECTS.map((s, i) => {
          const on = subject === s;
          return (
            <button key={s} type="button" aria-pressed={on} onClick={() => setSubject(on ? null : s)}
              className="group w-44 shrink-0 cursor-pointer snap-start text-left sm:w-auto">
              <span data-alive={on || undefined} className={cx("plate relative block aspect-[4/3] overflow-hidden rounded-[18px] ring-1 transition-[box-shadow,transform] duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] group-hover:-translate-y-1",
                on ? "ring-2 ring-byrne-blue shadow-[0_24px_60px_-24px_rgb(36_89_168/0.3)]" : "ring-navy/10 group-hover:ring-navy/25")}>
                <SubjectArt subject={s} seed={i} className="absolute inset-0 h-full w-full" />
              </span>
              <span className={cx("mt-3 flex items-center gap-2 font-display text-[22px] transition-colors", on ? "text-byrne-blue" : "text-navy group-hover:text-byrne-blue")}>
                {on && <Star size={14} className="text-byrne-blue" />}
                {copy.explore.subjects[s]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
        <label className="search-box flex h-14 w-full max-w-lg items-center gap-3 rounded-full bg-paper-raised px-5 text-navy shadow-[0_0_0_1px_rgb(21_24_58/0.14),0_18px_50px_-20px_rgb(21_24_58/0.28)]">
          <Star size={17} className="shrink-0 text-byrne-red" />
          <span className="sr-only">{copy.explore.search}</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={copy.explore.searchHint}
            className="h-full min-w-0 flex-1 bg-transparent text-[17px] text-navy outline-none placeholder:text-navy/45" />
        </label>
        {subject && <button type="button" onClick={() => setSubject(null)} className="corner-link cursor-pointer text-[16px]">{copy.explore.all}</button>}
      </div>

      <div aria-live="polite" className="mt-16">
        {help ? <HelpWords help={help} /> : !danger && found.length === 0 && <p className="max-w-xl font-display text-[21px] leading-snug text-navy/75">{copy.explore.none(query.trim())}</p>}
        {!danger && found.length > 0 && (q || subject ? grid(found) : SUBJECTS.map((s) => (
          <section key={s} aria-labelledby={`shelf-${s}`} className="mb-24 last:mb-0">
            <h2 id={`shelf-${s}`} className="mb-10 font-display text-[clamp(2rem,3.4vw,2.8rem)] leading-tight">{copy.explore.subjects[s]}</h2>
            {grid(found.filter((e) => e.subject === s))}
          </section>
        )))}
      </div>
    </>
  );
}
