"use client";
// "I think this is wrong", in the free corner of the lesson. He goes over the slide again and says what came of it
// (lib/agents/report.ts). The same corner tells them when a slide he had made was wrong and has been corrected, whether they
// noticed it or he did (lib/agents/second-look.ts).
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { cx } from "@/components/deck/ui";
import "@/components/decor/decor.css";
import { withHelp } from "@/components/site/withHelp";
import type { Correction, Corrections } from "@/app/api/sessions/[id]/corrections/route";
import type { ReportReply } from "@/lib/agents/report";
import { checkWords as words } from "@/lib/check-words";
import { lessonHere, onLesson } from "@/lib/client/open-lesson";

/** The slide in front of them. */
const slideId = () => lessonHere()?.getState().currentId ?? null;
const none = () => null;

/** The newest correction they've been told about in this browser. */
const toldKey = (sessionId: string) => `learnease:told:${sessionId}`;
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

/** When to ask whether a slide was corrected. opened: after the lesson has had the first moments to itself. */
const ASK_MS = { opened: 2_000, made: 4_000, again: 4_000 };
/** After he said that he's fixing one, it's asked for this long. */
const FIXING_MS = 60_000;

/** On an upright phone it stands above the slide, where there's room: below, it would lie on what he is saying there, and the keyboard on it. */
const PANEL = "tile pointer-events-auto w-[min(360px,calc(100vw-28px))] p-4 text-[15px] leading-snug text-pretty text-ink max-sm:portrait:fixed max-sm:portrait:top-[60px] max-sm:portrait:left-3.5";

/** One doubt, from the moment they press the button until they've read what came of it. */
interface OneDoubt { slide: string; said: string; at: "writing" | "checking" | "answered"; error: string | null; answer: ReportReply | null }

export function Doubt({ sessionId }: { sessionId: string }) {
  const [doubt, setDoubt] = useState<OneDoubt | null>(null);
  const [open, setOpen] = useState(false);
  const [news, setNews] = useState<Correction[]>([]);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  /** They were waiting at the panel when his answer came. */
  const waited = useRef(false);
  const id = useId();
  const here = useSyncExternalStore(onLesson, slideId, none);
  /** The slide he has said is wrong, until it's corrected. */
  const [fixing, setFixing] = useState<string | null>(null);

  /* ---------- the news of a corrected slide ---------- */

  const told = useRef(0);
  /** Until when he may still be fixing a slide they reported. */
  const until = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const url = `/api/sessions/${encodeURIComponent(sessionId)}`;
  const askSoon = useCallback((ms: number) => {
    timer.current ??= setTimeout(async () => {
      const got = await fetch(`${url}/corrections`, { cache: "no-store" }).then((r) => (r.ok ? r.json() as Promise<Corrections> : null)).catch(() => null);
      timer.current = null;
      const fresh = got?.list.filter((c) => c.id > told.current) ?? [];
      if (fresh.length) {
        until.current = 0;
        setFixing(null);
        lessonHere()?.correct(fresh.map((c) => c.nodeId));
        setNews((now) => (now.length === fresh.length && now.every((c, i) => c.id === fresh[i].id) ? now : fresh));
      }
      if (got?.looking || Date.now() < until.current) askSoon(ASK_MS.again);
      else setFixing(null);
    }, ms);
  }, [url]);

  // Asked once as the lesson opens, because a slide can be corrected after they've left. Then each time the lesson got a slide
  // he made. This corner is beside the lesson and not in it, so it reads that from the page's own record of its requests.
  useEffect(() => {
    told.current = Number(read(toldKey(sessionId))) || 0;
    askSoon(ASK_MS.opened);
    const seen = new PerformanceObserver((entries) => {
      if (entries.getEntries().some((e) => /\/api\/(?:nodes\/[^/]+\/(?:shown|repair)|answers\/[^/]+\/promote)$/.test(e.name))) askSoon(ASK_MS.made);
    });
    seen.observe({ type: "resource" });
    return () => { seen.disconnect(); if (timer.current) clearTimeout(timer.current); timer.current = null; };
  }, [askSoon, sessionId]);

  /** They've read it. The others wait their turn. */
  function heard(c: Correction) {
    told.current = Math.max(told.current, c.id);
    write(toldKey(sessionId), String(told.current));
    setNews((now) => now.filter((x) => x.id > c.id));
  }
  function show(c: Correction) {
    heard(c);
    lessonHere()?.dispatch({ type: "goto", nodeId: c.nodeId, teach: true });
  }

  /* ---------- a doubt of theirs ---------- */

  function start() {
    const slide = lessonHere()?.getState().nodes.find((n) => n.id === here)?.label ?? null;
    // What they've begun to write, what he's checking and what he found stay until they've put it away.
    if (!doubt || (doubt.at === "writing" && (!doubt.said.trim() || doubt.slide !== slide))) {
      if (!slide) return;
      // They've seen what he said about this slide before, and what comes now is about their new doubt.
      if (first?.nodeId === here) heard(first);
      setDoubt({ slide, said: "", at: "writing", error: null, answer: null });
    }
    setOpen(true);
  }
  /** `away`: it's over. Otherwise it's only out of sight. */
  function close(away: boolean) {
    if (away) setDoubt(null);
    if (away && fixed) heard(fixed);
    setOpen(false);
    button.current?.focus();
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!doubt || doubt.at !== "writing") return;
    const { slide, said } = doubt;
    setDoubt({ ...doubt, at: "checking", error: null });
    const res = await fetch(`${url}/reports`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slide, said }) }).catch(() => null);
    const got = await res?.json().catch(() => null) as (ReportReply & { error?: string }) | null;
    const lost = !res?.ok || !got;
    setDoubt({ slide, said, ...(lost ? { at: "writing", error: got?.error ?? words.failed, answer: null } : { at: "answered", error: null, answer: got }) });
    // They may have closed it and gone on. Then it comes back by itself, and the keyboard stays where they are.
    waited.current = !!panel.current;
    setOpen(true);
    if (!lost && got.slide === "correcting") {
      until.current = Date.now() + FIXING_MS;
      setFixing(lessonHere()?.getState().nodes.find((n) => n.label === slide)?.id ?? null);
      askSoon(ASK_MS.made);
    }
  }

  const answer = doubt?.answer;
  // The box they were typing in is gone, so the keyboard goes to what came instead of it, or back to the box when nothing came.
  const failed = doubt?.error;
  useEffect(() => {
    if ((answer || failed) && waited.current && document.activeElement === document.body) panel.current?.querySelector<HTMLElement>(answer ? "button" : "textarea")?.focus();
  }, [answer, failed]);
  const [first] = news;
  /** What came of the slide he was fixing, while they were still reading that he does. */
  const fixed = answer?.slide === "correcting" ? news.find((c) => c.label === doubt?.slide) : undefined;

  // He waits while they write and read here, and never goes on about a slide he has just said is wrong. News of another slide can wait.
  const waits = open || fixing === here || first?.nodeId === here;
  useEffect(() => { lessonHere()?.dispatch({ type: "doubt", open: waits }); }, [waits]);

  return (
    // Only while there is a lesson: not on its loading page, and not when it couldn't be opened. With a panel open it's as wide as
    // that, and what is beside its button is the toolbar. The button alone lies on the canvas, under his words and every panel they open.
    <div className={cx("pointer-events-none fixed bottom-5 left-3.5 flex flex-col items-start gap-3 max-lg:bottom-[84px] [body:not(:has(footer))_&]:hidden [body:has([data-board-stage])_&]:hidden", (open && doubt) || first ? "z-40" : "z-[15]")}>
      {first && !open && (
        <section role="status" className={PANEL}>
          <p className="font-semibold">{(first.taken ? words.taken : words.corrected)(first.title)}</p>
          {first.what && <p className="mt-1.5 text-ink-dim">{first.what}</p>}
          <div className="mt-3 flex gap-2">
            {!first.taken && first.nodeId !== here && <button type="button" onClick={() => show(first)} className="key h-9 cursor-pointer rounded-[10px] bg-slide px-3 text-sm font-semibold text-ink">{words.show}</button>}
            <button type="button" onClick={() => heard(first)} className="h-9 cursor-pointer first:-ml-3 rounded-[10px] px-3 text-sm text-ink-dim hover:bg-soft hover:text-ink">{words.close}</button>
          </div>
        </section>
      )}
      {open && doubt && (
        <section ref={panel} role="dialog" aria-labelledby={`${id}h`} className={PANEL}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") close(!!answer); }}>
          {answer ? (
            <div aria-live="polite">
              <h2 id={`${id}h`} className="font-semibold">{answer.title ?? (answer.verdict ? words.verdict[answer.verdict] : answer.reply ? words.kept : words.later)}</h2>
              <p className="mt-1.5 max-h-[40dvh] overflow-y-auto">{withHelp(answer.reply || words.laterWhy)}</p>
              {answer.slide && <p className="mt-2 text-ink-dim">{fixed ? (fixed.taken ? words.taken(fixed.title) : words.fixed) : answer.slide === "correcting" ? words.correcting : words.teachers}</p>}
              <button type="button" onClick={() => close(true)} className="key mt-3 h-9 cursor-pointer rounded-[10px] bg-card px-3 text-sm font-semibold text-ink hover:bg-soft">{words.close}</button>
            </div>
          ) : (
            <form onSubmit={(e) => void send(e)}>
              <h2 id={`${id}h`} className="font-semibold">{words.heading}</h2>
              <p className="mt-1 text-sm text-ink-dim">{words.hint}</p>
              <textarea autoFocus rows={3} maxLength={1200} value={doubt.said} disabled={doubt.at === "checking"} placeholder={words.placeholder} aria-labelledby={`${id}h`}
                onChange={(e) => setDoubt({ ...doubt, said: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) void send(e); }}
                className="mt-2.5 w-full resize-none rounded-[10px] border-[1.5px] border-ink/20 bg-card p-2.5 text-[15px] max-sm:text-base placeholder:text-ink-dim/70 disabled:opacity-60" />
              {doubt.error && <p role="alert" className="mt-1.5 text-sm text-failed-ink">{doubt.error}</p>}
              <div className="mt-2.5 flex items-center gap-2">
                {doubt.at === "checking"
                  ? <p role="status" className="flex h-9 items-center text-sm text-ink-dim">{words.checking}</p>
                  : <button type="submit" className="key h-9 cursor-pointer rounded-[10px] bg-you px-3 text-sm font-semibold text-ink hover:brightness-[1.04]">{words.send}</button>}
                <button type="button" onClick={() => close(doubt.at === "writing")} className="h-9 cursor-pointer rounded-[10px] px-3 text-sm text-ink-dim hover:bg-soft hover:text-ink">{doubt.at === "checking" ? words.close : words.cancel}</button>
              </div>
            </form>
          )}
        </section>
      )}
      <button ref={button} type="button" aria-expanded={open} aria-label={words.doubt} title={words.doubt} onClick={() => (open ? close(!!answer) : start())}
        className="pointer-events-auto flex h-10 cursor-pointer items-center gap-2 rounded-[10px] px-2.5 text-sm text-ink-dim hover:bg-soft hover:text-ink aria-expanded:bg-soft aria-expanded:text-ink max-lg:bg-card/80">
        <svg aria-hidden viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 17.5V3M5 3.8c3-1.6 5.6 1.6 9.8 0v7.4c-4.2 1.6-6.8-1.6-9.8 0" />
        </svg>
        <span className="max-lg:hidden">{words.doubt}</span>
      </button>
    </div>
  );
}
