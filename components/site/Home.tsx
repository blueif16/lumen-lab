"use client";
// The main page's first screen: the art, and the box in the middle of it (docs/design/explore.md, "The main page").
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Art } from "@/components/art/Art";
import { LOOKS, type LookName } from "@/components/art/types";
import { SUBJECTS, type Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import { Search } from "./Search";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
const LOOK_KEY = "learnease.look";
const DEFAULT_LOOK: LookName = "construction";

// The look being compared, kept on this computer until the user picks one and the switch goes.
const lookListeners = new Set<() => void>();
const readLook = (): LookName => {
  try { const v = localStorage.getItem(LOOK_KEY); return (LOOKS as readonly string[]).includes(v ?? "") ? (v as LookName) : DEFAULT_LOOK; } catch { return DEFAULT_LOOK; }
};
const setLook = (l: LookName) => { try { localStorage.setItem(LOOK_KEY, l); } catch { /* private mode */ } for (const f of lookListeners) f(); };
const subscribe = (f: () => void) => { lookListeners.add(f); return () => { lookListeners.delete(f); }; };

export function Home({ children }: { children?: ReactNode }) {
  const look = useSyncExternalStore(subscribe, readLook, () => DEFAULT_LOOK);
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<Subject | null>(null);
  const typing = query.trim().length >= 2;
  const calm = useRef<HTMLDivElement>(null);
  // The page is only the art until the fonts are in, so nothing jumps.
  const [ready, setReady] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(id); }, []);

  return (
    <>
      <section className="relative isolate h-[100svh] min-h-[38rem] overflow-hidden bg-paper text-navy">
        <Art look={look} focus={focus} calmRef={calm} onPick={(p) => setQuery(p.topic)} className="absolute inset-0" />
        <div className="pointer-events-none relative z-20 flex h-full flex-col items-center justify-center px-5 pb-[6vh]">
          {/* While they type, the heading steps back and the box rises, so the results have the room below it. */}
          <div ref={calm} className={cx("pointer-events-auto w-full max-w-[44rem] text-center transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)]", ready && "out-rise", typing && "-translate-y-[min(24vh,13rem)]")} style={{ animationDuration: "1200ms" }}>
            <h1 className={cx("font-display text-[clamp(2.5rem,6.2vw,5.4rem)] leading-[1.02] font-normal tracking-[-0.012em] text-balance transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)]", typing && "scale-[0.78] opacity-70")}>{copy.search.heading}</h1>
            <Search query={query} onQuery={setQuery} className="mx-auto mt-8 max-w-[40rem] sm:mt-10" />
            <div role="group" aria-label={copy.search.subjects} className={cx("mt-6 flex flex-wrap justify-center gap-x-6 gap-y-1 text-[15px] transition-opacity duration-500 sm:gap-x-8", typing && "pointer-events-none opacity-0")}>
              {SUBJECTS.map((s) => (
                <button key={s} type="button" onPointerEnter={() => setFocus(s)} onPointerLeave={() => setFocus(null)} onFocus={() => setFocus(s)} onBlur={() => setFocus(null)}
                  onClick={() => setQuery(copy.explore.subjects[s])}
                  className="corner-link cursor-pointer !text-navy/75 hover:!text-navy">
                  {copy.explore.subjects[s]}
                </button>
              ))}
            </div>
          </div>
        </div>
        {/* The art goes down into the paper of the page below it, without a line between them. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-40 bg-gradient-to-b from-transparent to-paper" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 px-5 pb-5 sm:px-10 sm:pb-7">
          <div className="pointer-events-auto relative max-w-[27rem] before:absolute before:-inset-x-16 before:-inset-y-10 before:-z-10 before:rounded-full before:bg-paper/85 before:blur-2xl">
            <p className="font-display text-[15px] leading-snug text-navy/75 italic">{copy.art.captions[look]}</p>
            <div role="radiogroup" aria-label={copy.art.switchLabel} className="mt-3 flex gap-5 text-[13.5px]">
              {LOOKS.map((l) => (
                <button key={l} type="button" role="radio" aria-checked={look === l} onClick={() => setLook(l)}
                  aria-current={look === l ? "page" : undefined}
                  className="corner-link cursor-pointer !text-navy/80">
                  {copy.art.looks[l]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
      {children}
    </>
  );
}
