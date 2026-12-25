"use client";
// "I think this is wrong", in the free corner of the lesson. He goes over the slide again and says what came of it
// (lib/agents/report.ts). The same corner tells them when a slide he had made was wrong and has been corrected, whether they
// noticed it or he did (lib/agents/second-look.ts).
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import "@/components/decor/decor.css";
import type { Correction, Corrections } from "@/app/api/sessions/[id]/corrections/route";
import type { ReportReply } from "@/lib/agents/report";
import { checkWords as words } from "@/lib/check-words";

/** Where the lesson keeps the slide they're on (lib/client/session-store.ts): it is written at every move. */
const placeKey = (sessionId: string) => `learnease:position:${sessionId}`;
const placeNow = (sessionId: string) => { try { return localStorage.getItem(placeKey(sessionId)); } catch { return null; } };

/** After a slide he made is first shown, or he said he's fixing one: when to ask whether it was corrected. */
const LOOKS_AFTER_MS = { shown: [4_000, 9_000, 18_000], fixing: [3_000, 6_000, 10_000, 15_000, 25_000, 40_000] };

type Open = { nodeId: string; said: string; busy: boolean; error: string | null; answer: ReportReply | null };

export function Doubt({ sessionId }: { sessionId: string }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [fixed, setFixed] = useState<Correction | null>(null);
  const told = useRef(new Set<number>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  const lookFor = useCallback((nodeId: string, after: number[]) => {
    let done = false;
    for (const ms of after) {
      const timer = setTimeout(async () => {
        timers.current.delete(timer);
        if (done) return;
        const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/corrections?node=${encodeURIComponent(nodeId)}`, { cache: "no-store" }).catch(() => null);
        const { list } = res?.ok ? ((await res.json()) as Corrections) : { list: [] };
        const news = list.filter((c) => !told.current.has(c.id)).at(-1);
        if (!news || done) return;
        done = true;
        for (const c of list) told.current.add(c.id);
        setFixed(news);
      }, ms);
      timers.current.add(timer);
    }
  }, [sessionId]);

  // The lesson says once for each slide he made that it's on the screen (POST /api/nodes/:id/shown). From then on a
  // correction of it is news. This corner is beside the lesson and not in it, so it reads that from the page's own record.
  useEffect(() => {
    const pending = timers.current;
    const seen = new PerformanceObserver((entries) => {
      for (const e of entries.getEntries()) {
        const nodeId = /\/api\/nodes\/([^/]+)\/shown$/.exec(e.name)?.[1];
        if (nodeId) lookFor(decodeURIComponent(nodeId), LOOKS_AFTER_MS.shown);
      }
    });
    seen.observe({ type: "resource" });
    return () => { seen.disconnect(); for (const t of pending) clearTimeout(t); pending.clear(); };
  }, [lookFor]);

  const close = () => { setOpen(null); button.current?.focus(); };

  function start() {
    const nodeId = placeNow(sessionId);
    if (!nodeId) return;
    setFixed(null);
    setOpen({ nodeId, said: "", busy: false, error: null, answer: null });
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!open || open.busy) return;
    setOpen({ ...open, busy: true, error: null });
    const res = await fetch(`/api/nodes/${encodeURIComponent(open.nodeId)}/report`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ said: open.said }),
    }).catch(() => null);
    const got = await res?.json().catch(() => null) as (ReportReply & { error?: string }) | null;
    if (!res?.ok || !got) return setOpen((now) => now && { ...now, busy: false, error: got?.error ?? words.failed });
    setOpen((now) => now && { ...now, busy: false, answer: got });
    if (got.slide === "correcting") lookFor(open.nodeId, LOOKS_AFTER_MS.fixing);
  }

  function show(nodeId: string) {
    try { localStorage.setItem(placeKey(sessionId), nodeId); } catch { /* it opens where they were */ }
    location.reload();
  }

  const answer = open?.answer;
  return (
    // Only while there is a lesson: not on its loading page, and not when it couldn't be opened.
    <div className="fixed bottom-5 left-3.5 z-40 flex flex-col items-start gap-3 max-lg:bottom-[84px] [body:not(:has(footer))_&]:hidden">
      {fixed && (
        <section role="status" className="tile w-[min(340px,calc(100vw-28px))] p-4 text-[15px] leading-snug text-ink">
          <p className="font-semibold">{fixed.taken ? words.taken(fixed.label) : words.corrected(fixed.label)}</p>
          {fixed.what && <p className="mt-1.5 text-ink-dim">{fixed.what}</p>}
          <div className="mt-3 flex gap-2">
            {!fixed.taken && <button type="button" onClick={() => show(fixed.nodeId)} className="key h-9 cursor-pointer rounded-[10px] bg-slide px-3 text-sm font-semibold text-ink">{words.show}</button>}
            <button type="button" onClick={() => setFixed(null)} className="h-9 cursor-pointer rounded-[10px] px-3 text-sm text-ink-dim hover:bg-soft hover:text-ink">{words.close}</button>
          </div>
        </section>
      )}
      {open && (
        <section role="dialog" aria-labelledby={`${id}h`} className="tile w-[min(360px,calc(100vw-28px))] p-4 text-[15px] leading-snug text-ink"
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") close(); }}>
          {answer ? (
            <div aria-live="polite">
              <h2 id={`${id}h`} className="font-semibold">{answer.verdict ? words.verdict[answer.verdict] : words.later}</h2>
              {answer.reply && <p className="mt-1.5 max-h-[40dvh] overflow-y-auto">{answer.reply}</p>}
              {answer.slide && <p className="mt-2 text-ink-dim">{answer.slide === "correcting" ? words.correcting : words.teachers}</p>}
              <button type="button" autoFocus onClick={close} className="key mt-3 h-9 cursor-pointer rounded-[10px] bg-card px-3 text-sm font-semibold text-ink hover:bg-soft">{words.close}</button>
            </div>
          ) : (
            <form onSubmit={(e) => void send(e)}>
              <h2 id={`${id}h`} className="font-semibold">{words.heading}</h2>
              <p className="mt-1 text-sm text-ink-dim">{words.hint}</p>
              <textarea autoFocus rows={3} maxLength={1200} value={open.said} disabled={open.busy} placeholder={words.placeholder} aria-labelledby={`${id}h`}
                onChange={(e) => setOpen({ ...open, said: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void send(e); }}
                className="mt-2.5 w-full resize-none rounded-[10px] border-[1.5px] border-ink/20 bg-card p-2.5 text-[15px] placeholder:text-ink-dim/70 disabled:opacity-60" />
              {open.error && <p role="alert" className="mt-1.5 text-sm text-failed-ink">{open.error}</p>}
              <div className="mt-2.5 flex items-center gap-2">
                {open.busy
                  ? <p role="status" className="flex h-9 items-center text-sm text-ink-dim">{words.checking}</p>
                  : <button type="submit" className="key h-9 cursor-pointer rounded-[10px] bg-you px-3 text-sm font-semibold text-ink hover:brightness-[1.04]">{words.send}</button>}
                <button type="button" onClick={close} className="h-9 cursor-pointer rounded-[10px] px-3 text-sm text-ink-dim hover:bg-soft hover:text-ink">{open.busy ? words.close : words.cancel}</button>
              </div>
            </form>
          )}
        </section>
      )}
      <button ref={button} type="button" aria-expanded={!!open} aria-label={words.doubt} title={words.doubt} onClick={() => (open ? close() : start())}
        className="flex h-10 cursor-pointer items-center gap-2 rounded-[10px] px-2.5 text-sm text-ink-dim hover:bg-soft hover:text-ink aria-expanded:bg-soft aria-expanded:text-ink max-lg:bg-card/80">
        <svg aria-hidden viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 17.5V3M5 3.8c3-1.6 5.6 1.6 9.8 0v7.4c-4.2 1.6-6.8-1.6-9.8 0" />
        </svg>
        <span className="max-lg:hidden">{words.doubt}</span>
      </button>
    </div>
  );
}
