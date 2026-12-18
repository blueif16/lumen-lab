"use client";
// The catalog with a search box and a strip of subjects. With neither in use it shows one shelf per subject.
import { useDeferredValue, useState } from "react";
import { CATALOG, SUBJECTS, type CatalogEntry, type Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { EntryCard } from "./Cards";
import { SUBJECT_BG, SubjectMark } from "./Decor";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const words = (e: CatalogEntry) => [e.title, e.about, e.audience, copy.explore.subjects[e.subject], ...e.topics].join(" ").toLowerCase();

export function ExploreBrowser({ added, start = null }: { added: Record<string, string>; /** The subject picked when the page opens. */ start?: Subject | null }) {
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState<Subject | null>(start);
  const q = useDeferredValue(query.trim().toLowerCase());
  const found = CATALOG.filter((e) => (!subject || e.subject === subject) && (!q || q.split(/\s+/).every((w) => words(e).includes(w))));
  const grid = (list: CatalogEntry[]) => (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16.5rem),1fr))] gap-5">
      {list.map((e) => <li key={e.slug}><EntryCard entry={e} added={!!added[e.slug]} /></li>)}
    </ul>
  );

  return (
    <>
      <label className="mt-8 flex h-14 max-w-xl items-center gap-3 rounded-[12px] border-2 border-ink bg-card px-4 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
        <svg aria-hidden viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 L21 21" /></svg>
        <span className="sr-only">{copy.explore.search}</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={copy.explore.searchHint}
          className="h-full min-w-0 flex-1 bg-transparent text-lg text-ink outline-none placeholder:text-ink-dim" />
      </label>

      <div role="group" aria-label={copy.explore.all} className="mt-8 flex gap-3 overflow-x-auto pb-2 sm:grid sm:grid-cols-6 sm:overflow-visible">
        {[null, ...SUBJECTS].map((s) => {
          const on = subject === s;
          return (
            <button key={s ?? "all"} type="button" aria-pressed={on} onClick={() => setSubject(s)}
              className={cx("relative flex min-w-32 shrink-0 cursor-pointer flex-col items-start gap-3 rounded-[12px] border-2 bg-card p-3 text-left text-[15px] font-semibold", on ? "border-ink" : "border-ink/12 hover:border-ink/50")}>
              <span className={cx("grid h-14 w-full place-items-center rounded-md text-ink", s ? SUBJECT_BG[s] : "bg-soft")}>
                {s ? <SubjectMark subject={s} size={40} /> : <span className="flex gap-0.5">{SUBJECTS.map((x) => <span key={x} className={cx("h-6 w-2 rounded-full", SUBJECT_BG[x])} />)}</span>}
              </span>
              {s ? copy.explore.subjects[s] : copy.explore.all}
              {on && <span aria-hidden className="absolute inset-x-3 -bottom-2.5 h-1 rounded-full bg-you" />}
            </button>
          );
        })}
      </div>

      <div aria-live="polite" className="mt-12">
        {found.length === 0 && <p className="max-w-xl text-lg text-ink-dim">{copy.explore.none(query.trim())}</p>}
        {found.length > 0 && (q || subject ? grid(found) : SUBJECTS.map((s) => (
          <section key={s} aria-labelledby={`shelf-${s}`} className="mb-14 last:mb-0">
            <h2 id={`shelf-${s}`} className="mb-5 flex items-center gap-3 text-2xl font-semibold tracking-tight">
              <span className={cx("grid h-11 w-11 place-items-center rounded-md text-ink", SUBJECT_BG[s])}><SubjectMark subject={s} size={30} /></span>
              {copy.explore.subjects[s]}
            </h2>
            {grid(found.filter((e) => e.subject === s))}
          </section>
        )))}
      </div>
    </>
  );
}
