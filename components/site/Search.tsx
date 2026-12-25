"use client";
// The search box of the main page (and of the landing page). It looks as you type, over the catalog and the courses here.
// When nothing is close, it leads with planning a course map on what was typed (docs/design/explore.md, "The main page"). A
// clear sentence of somebody in danger isn't looked up or planned: the help words stand there (docs/design/safety.md).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { SUBJECTS, type Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import type { SearchHit, SearchResult } from "@/lib/roadmap/types";
import { planMap, searchFor } from "./api";
import { Star } from "./Marks";
import { EntryArt } from "./EntryArt";
import { useHelp } from "./useHelp";
import { HelpWords } from "./withHelp";

const words = copy.search;
const asSubject = (s: string | null): Subject | null => (SUBJECTS as readonly string[]).includes(s ?? "") ? (s as Subject) : null;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** What comes down under the box. */
const PANEL = "out-rise absolute inset-x-0 top-[calc(100%+14px)] z-20 max-h-[min(34rem,62vh)] overflow-y-auto rounded-[22px] border border-navy/15 bg-paper-raised/[0.97] text-left text-navy shadow-[0_40px_90px_rgb(21_24_58/0.22)] backdrop-blur-md";
const RISE = { animationDuration: "380ms" };

/** Controlled when the page gives `query` (the main page sets it from the subjects); otherwise it keeps its own. */
export function Search({ query: given, onQuery, className, size = "big" }: {
  query?: string;
  onQuery?: (q: string) => void;
  className?: string;
  size?: "big" | "small";
}) {
  const [own, setOwn] = useState("");
  const query = given ?? own;
  const setQuery = onQuery ?? setOwn;
  const router = useRouter();
  const ids = useId();
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [plan, setPlan] = useState<{ state: "idle" | "working" } | { state: "refused"; error: string }>({ state: "idle" });
  const q = query.trim();
  const { help, danger } = useHelp(q);
  /** There is something to look for. */
  const asks = q.length >= 2 && !danger;

  // Look as they type, a moment after the last key.
  useEffect(() => {
    if (!asks) return;
    let live = true;
    const timer = setTimeout(() => {
      searchFor(q).then((r) => { if (live) { setResult(r); setActive(-1); setPlan({ state: "idle" }); } }, () => { if (live) setFailedFor(q); });
    }, 160);
    return () => { live = false; clearTimeout(timer); };
  }, [q, asks]);
  // Still looking: they've typed enough, and the answer for these words hasn't come (or failed) yet.
  const looking = asks && result?.query !== q && failedFor !== q;

  // A topic put in from outside (the art) opens the results.
  const shownQuery = useRef(query);
  useEffect(() => {
    if (query !== shownQuery.current && document.activeElement !== input.current) { setOpen(true); input.current?.focus({ preventScroll: true }); }
    shownQuery.current = query;
  }, [query]);

  const hits = result?.query === q ? result.hits : [];
  const close = !!result && result.query === q && result.close;
  const showPanel = open && asks && !!result && result.query === q;

  const make = async () => {
    if (plan.state === "working") return;
    setPlan({ state: "working" });
    try {
      const r = await planMap(q);
      if (r.ok) router.push(`/courses/${r.body.courseId}`);
      else setPlan({ state: "refused", error: r.error ?? words.failed });
    } catch {
      setPlan({ state: "refused", error: words.failed });
    }
  };

  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") { setOpen(false); return; }
    if (e.key === "ArrowDown" && hits.length) { e.preventDefault(); setOpen(true); setActive((a) => Math.min(hits.length - 1, a + 1)); }
    if (e.key === "ArrowUp" && hits.length) { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
    if (e.key === "Enter" && asks) {
      e.preventDefault();
      const pick = active >= 0 ? hits[active] : close ? hits[0] : null;
      if (pick) router.push(pick.href);
      else if (result?.query === q) void make();
    }
  };

  const big = size === "big";
  const refused = plan.state === "refused" && <p role="alert" className="mt-3 max-w-[36rem] text-[14px] leading-relaxed text-byrne-red-ink">{plan.error}</p>;
  return (
    <div ref={wrap} className={cx("relative", className)}>
      <div className={cx("search-box group/box relative flex items-center rounded-full bg-paper-raised text-navy shadow-[0_0_0_1px_rgb(21_24_58/0.14),0_24px_60px_rgb(21_24_58/0.16)] transition-shadow duration-300 focus-within:shadow-[0_0_0_4px_rgb(36_89_168/0.35),0_24px_60px_rgb(21_24_58/0.18)]",
        big ? "h-[4.25rem] pr-2 pl-6" : "h-14 pr-1.5 pl-5")}>
        <Star size={big ? 20 : 17} className={cx("shrink-0 text-byrne-red transition-transform duration-700", looking && "animate-spin [animation-duration:2.4s]")} />
        <label htmlFor={`${ids}-q`} className="sr-only">{words.label}</label>
        <input ref={input} id={`${ids}-q`} type="search" autoComplete="off" spellCheck={false} value={query} placeholder={words.placeholder}
          role="combobox" aria-expanded={showPanel} aria-controls={`${ids}-list`} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${ids}-${active}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={key}
          onBlur={(e) => { if (!wrap.current?.contains(e.relatedTarget as Node)) setTimeout(() => setOpen(false), 150); }}
          className={cx("h-full min-w-0 flex-1 bg-transparent pl-4 text-navy outline-none focus-visible:outline-none placeholder:text-navy/45 [&::-webkit-search-cancel-button]:hidden", big ? "text-[20px]" : "text-[17px]")} />
        <button type="button" aria-label={words.label} onClick={() => { if (q.length >= 2) { setOpen(true); input.current?.focus(); } else input.current?.focus(); }}
          className={cx("leaf grid shrink-0 cursor-pointer place-items-center rounded-full text-navy", big ? "size-[3.25rem]" : "size-11")}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12 H19 M13 6 L19 12 L13 18" /></svg>
        </button>
      </div>

      {/* It stays as long as the sentence does, also when they press beside it. */}
      {help && <div className={cx(PANEL, "px-6.5 pt-6.5 pb-7.5")} style={RISE}><HelpWords help={help} /></div>}
      {showPanel && (
        <div id={`${ids}-list`} role="listbox" aria-label={words.label}
          className={cx(PANEL, "p-2.5")} style={RISE}>
          {!close && (
            <div className="px-4 pt-4 pb-5">
              <p className="font-display text-[27px] leading-tight">{words.nothing(q)}</p>
              <p className="mt-2 max-w-[36rem] text-[15px] leading-relaxed text-navy/80">{words.offer}</p>
              <button type="button" onClick={make} disabled={plan.state === "working"}
                className="leaf mt-5 inline-flex min-h-12 max-w-full cursor-pointer items-center gap-2.5 rounded-[26px] px-6 py-3 text-left text-[15.5px] leading-snug font-semibold text-navy disabled:cursor-wait">
                <Star size={15} className={cx("shrink-0", plan.state === "working" && "animate-spin [animation-duration:2s]")} />
                <span className="line-clamp-2 [overflow-wrap:anywhere]">{plan.state === "working" ? words.making : words.make(q)}</span>
              </button>
              {refused}
            </div>
          )}
          {hits.length > 0 && (
            <>
              {!close && <p className="px-4 pt-2 pb-2 text-[13px] text-navy-soft">{words.closest}</p>}
              <ul>
                {hits.map((h, i) => <Row key={`${h.kind}-${h.id}`} id={`${ids}-${i}`} hit={h} active={i === active} seed={i} />)}
              </ul>
            </>
          )}
          {close && (
            <div className="px-4 pt-1 pb-2">
              <button type="button" onClick={make} disabled={plan.state === "working"} className="cursor-pointer py-2 text-[14px] text-navy-soft hover:text-byrne-blue">
                {plan.state === "working" ? words.making : words.alsoMake(q)}
              </button>
              {refused}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ hit, active, id, seed }: { hit: SearchHit; active: boolean; id: string; seed: number }) {
  const meta = hit.kind === "course" ? words.yours : hit.slides > 0 ? words.slides(hit.slides) : words.plan;
  return (
    <li id={id} role="option" aria-selected={active}>
      <Link href={hit.href} className={cx("group flex items-center gap-4 rounded-[14px] p-2.5 transition-colors duration-200 hover:bg-paper-deep", active && "bg-paper-deep")}>
        <span className="plate relative block h-[4.1rem] w-[6.6rem] shrink-0 overflow-hidden rounded-[9px]">
          <EntryArt slug={hit.href.startsWith("/explore/") ? hit.href.slice(9) : null} subject={asSubject(hit.subject)} seed={seed} className="absolute inset-0 h-full w-full" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-[20px] leading-tight text-navy">{hit.title}</span>
          <span className="mt-1 block truncate text-[14px] text-navy/70">{hit.about}</span>
          <span className="mt-1 flex items-center gap-2 text-[13px] text-byrne-blue">
            {asSubject(hit.subject) && <span>{copy.explore.subjects[asSubject(hit.subject)!]}</span>}
            {asSubject(hit.subject) && <span aria-hidden className="size-1 rounded-full bg-byrne-blue/60" />}
            <span>{meta}</span>
          </span>
        </span>
      </Link>
    </li>
  );
}
