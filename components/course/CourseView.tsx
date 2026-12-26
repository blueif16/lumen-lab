"use client";
// One course, outside the lesson: what it is, how far the student is, and its parts. Imported slides show as a gallery of
// pictures; a course made from a course map shows as its roadmap of units (docs/design/explore.md, "The course page"). It
// looks like the front page and /courses: the name on top, then a field in the course's colour (docs/design/courses.md).
import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type FormEvent, type ReactNode } from "react";
import { Top } from "@/components/front/Top";
import { Mascot } from "@/components/guide/Mascot";
import { EntryArt } from "@/components/site/EntryArt";
import { SlideStill } from "@/components/site/Pictures";
import { withHelp } from "@/components/site/withHelp";
import { Constellation, Fan, Line } from "./Figures";
import * as site from "@/components/site/api";
import type { Me } from "@/lib/account/types";
import type { Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import type { ReadingKind } from "@/lib/passages/reading";
import type { CourseProgress } from "@/lib/progress";
import type { CourseMap, Unit } from "@/lib/roadmap/types";
import type { CourseDetail, SessionView } from "@/lib/types";
import { whenText } from "@/lib/when";
import { CourseName } from "./CourseName";
import { LINE, isBusy, isToMake, lineOf, mainOf, slidesButton, slidesOf, stepIn, stepLine, unitState, withDue, type UnitState } from "./next";
import { skippedKey } from "./picked";
import { readPlan } from "./plan";
import { api, fitted, putSlides, Refused, whyNot } from "./ui";
import { words as own, type Failure, type Plan } from "./words";

const words = copy.course;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type SlideItem = CourseDetail["slides"][number];
/** What was pressed last to open a lesson or to have a unit made: the big button, the one beside it, a unit's own (its number) or a slide (its id). What came of it stands there. */
interface Press { by: "main" | "fresh" | number | `sl_${string}`; busy: boolean; error: string | null }
/** What of a document they'd want to know we don't have. The rest is there to read further down. */
const MISSING: ReadingKind[] = ["unread", "later", "beyond"];
/** A unit that couldn't be made, and nothing more to say about it. */
const NO_REASON = copy.maps.error.unitFailed;
const settled = (s: SlideItem) => s.status === "ready" || s.status === "failed";

/** While a plan or its slides are being made, and while the server can't be reached: this long after the last look comes the next. */
const LOOK_AGAIN_MS = 2000;

/** True once the page runs in the browser, which knows the student's own time. */
const useInBrowser = () => useSyncExternalStore(NEVER, () => true, () => false);

/** `plan` and `asOf`: what the server knows of it, and when it looked (./failed.ts, planAtFirst). `mine`: they made this course. */
export function CourseView({ me, initial, progress, subject, about = null, catalog = null, mine = false, fill, plan, asOf }: {
  me: Me | null; initial: CourseDetail; progress: CourseProgress; subject: Subject | null; about?: string | null; catalog?: string | null; mine?: boolean; fill: string; plan: Plan; asOf: number;
}) {
  const router = useRouter();
  const [detail, setDetail] = useState(initial);
  const [{ map, why }, setPlan] = useState(plan);
  /** The server didn't answer. What the page has stays, and it looks again until it does. */
  const [lost, setLost] = useState(false);
  const [lastSession, setLastSession] = useState<string | null>(progress.at?.sessionId ?? null);
  const [press, setPress] = useState<Press | null>(null);
  const [now, setNow] = useState(asOf);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const { course, slides, ready } = detail;
  const url = `/api/courses/${course.id}`;

  const readable = slides.filter((s) => s.status === "ready").length;
  const working = slides.length > 0 && !ready && !(slides.every(settled) && !readable);
  const mapBusy = !!map && isBusy(map);
  const refresh = useCallback(() => api<CourseDetail>(url).then(setDetail, () => {}), [url]);
  const loadMap = useCallback(() => readPlan(course.id).then((now) => { setPlan(now); setLost(false); return now.map; }, () => { setLost(true); return null; }), [course.id]);

  // Imported slides have no plan, and never get one.
  const isPlanned = map !== null;
  useEffect(() => { void (isPlanned ? loadMap().then(refresh) : refresh()); }, [isPlanned, refresh, loadMap]);
  // What they typed may have been taken off the page since (lib/roadmap/plan.ts, pointToHelp): the tab's own title is made on the server.
  const inDanger = why?.fault === "danger" && plan.why?.fault !== "danger";
  useEffect(() => { if (inDanger) router.refresh(); }, [inDanger, router]);
  useEffect(() => {
    if (progress.at) return;
    api<{ id: string }[]>(`/api/sessions?courseId=${course.id}`).then((all) => setLastSession(all[0]?.id ?? null), () => {});
  }, [course.id, progress.at]);
  // While slides are read or a unit is made, look again every second or two, one look after the other. The slides and the name
  // come after the map: once it says that something is over, nobody looks again, and they have to be from after that.
  useEffect(() => {
    if (!working && !mapBusy && !lost) return;
    let timer: ReturnType<typeof setTimeout>, over = false;
    const look = async () => {
      if (mapBusy || lost) await loadMap();
      await refresh();
      if (!over) timer = setTimeout(look, wait);
    };
    const wait = working ? LOOK_AGAIN_MS / 2 : LOOK_AGAIN_MS;
    timer = setTimeout(look, wait);
    return () => { over = true; clearTimeout(timer); };
  }, [working, mapBusy, lost, refresh, loadMap]);

  /** On a course map with the unit they pressed, or with a slide: the lesson takes in its slides and opens there (app/learn/[sessionId]/unit.ts). */
  const study = async (by: Press["by"], unit: number | null = null, slide: string | null = null) => {
    setPress({ by, busy: true, error: null });
    let session = by === "fresh" ? null : lastSession;
    try {
      // Without the internet the browser would leave this page for its own error page.
      if (!navigator.onLine) throw new TypeError("offline");
      session ??= (await api<SessionView>("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId: course.id }) })).id;
    } catch (e) {
      return setPress({ by, busy: false, error: whyNot(e, words.startFailed) });
    }
    // The button says "Opening" until the lesson's page is there: the two changes go together.
    startTransition(() => {
      router.push(`/learn/${session}${slide ? `?slide=${slide}` : unit ? `?unit=${unit}` : ""}`);
      setLastSession(session);
      setPress(null);
    });
  };
  const make = async (by: Press["by"], unit: number) => {
    setPress({ by, busy: true, error: null });
    const error = await site.makeUnit(course.id, unit).then((r) => (r.ok ? null : r.error ?? own.unmadeStill), (e: unknown) => whyNot(e, own.unmadeStill));
    // Also after a no: another tab may have been first, and then there is nothing left to say.
    const now = await loadMap();
    setPress(error && isToMake(now, unit) ? { by, busy: false, error } : null);
    void refresh();
  };

  const isMap = !!map;
  const step = map?.status === "ready" && map.units.length ? stepIn(map, slides, progress, now) : null;
  const due = progress.due ?? 0;
  const states = map?.units.map((u) => unitState(u, slides, progress)) ?? [];
  const main = step && mainOf(step, due);
  /** The next unit, when it couldn't be made. Why it couldn't stands at the top, like the reason of a plan that failed. */
  const next = step?.next, unmade = next?.is === "unmade" ? map!.units.find((u) => u.n === next.n) : undefined;
  const line = unmade ? [`${own.unmade(unmade.n)}.`, unmade.error !== NO_REASON && unmade.error].filter(Boolean).join(" ")
    : next ? `${withDue(stepLine(next, now), due)}.`
    : map ? (map.status === "planning" ? map.progress?.note ?? words.planning : withHelp(why?.error ?? ""))
    : working && slides.every(settled) ? copy.home.finishing
    : `${lineOf({ map, why, slides, reading: false, progress, due }, now)}.`;
  const failed = press?.error && (press.by === "main" || press.by === "fresh") ? press.error : null;
  const atSlide: AtSlide = { press, onSlide: (id) => study(id as Press["by"], null, id) };

  return (
    <main className="c-page">
      <Top back={{ href: "/courses", word: words.back, label: words.back }} me={me} />
      <header className="c-head" style={{ background: fill }}>
        <div className="c-holds relative z-10 min-w-0">
          <CourseName id={course.id} title={course.title} lang={map?.language} mine={mine} onNamed={(title) => setDetail((d) => ({ ...d, course: { ...d.course, title } }))} />
          {about && <p className="c-lede">{about}</p>}
          <p className={cx("c-lede", about && "c-where")}>{line}</p>
          {isMap && why && why.fault !== "danger" && <PlanAgain courseId={course.id} why={why} onStarted={loadMap} />}
          {/* Said at the top only when something of their document is missing. */}
          {isMap && map.reading?.notes.some((n) => MISSING.includes(n.kind)) && <p className="c-note mt-4">{map.reading.words} <a href="#read" className="font-semibold underline underline-offset-4">{words.whatIsMissing}</a></p>}
          {isMap ? map.units.length > 0 && <Line items={map.units.map((u, i) => ({ key: String(u.n), state: LINE[states[i]], here: !!progress.at && u.slideIds.includes(progress.at.slideId) }))} />
            : slides.length > 0 && <Line items={slides.map((s) => ({ key: s.id, state: progress.done.includes(s.id) ? "done" : progress.started.includes(s.id) ? "started" : "todo", here: progress.at?.slideId === s.id }))} />}
          {main && (
            <div className="c-start">
              <button type="button" disabled={press?.busy} onClick={() => (main.does === "make" ? make("main", main.unit) : study("main", main.unit))} className="c-go c-go-big">
                {press?.busy && press.by === "main" ? (main.does === "make" ? words.makingNow : words.starting) : main.label}
              </button>
              {failed && <p role="alert" className="c-note w-full">{failed}</p>}
            </div>
          )}
          {!isMap && (readable > 0 || working) && (
            <div className="c-start">
              <button type="button" disabled={!ready || press?.busy} onClick={() => study("main")} className="c-go c-go-big">
                {press?.busy ? words.starting : slidesButton({ slides, progress, due }, !!lastSession)}
              </button>
              {lastSession && ready && <button type="button" disabled={press?.busy} onClick={() => study("fresh")} className="c-quiet">{words.startNew}</button>}
              {!ready && <p className="c-note">{words.notReady}</p>}
              {failed && <p role="alert" className="c-note w-full">{failed}</p>}
            </div>
          )}
        </div>
        <div className="relative hidden h-full min-h-[21rem] lg:block" data-alive>
          {!isMap && slides.length > 0 ? <Fan slides={slides.slice(0, 3)} />
            : isMap && map.units.length > 0 ? <Constellation units={map.units.map((u, i) => ({ n: u.n, state: states[i] }))} seed={course.id} />
            : <EntryArt slug={catalog} subject={subject} className="absolute inset-0 h-full w-full" />}
        </div>
      </header>

      <div className="c-below">
        {lost && <p role="status" className="mx-auto max-w-2xl text-center text-[17px] text-navy/75">{own.unreached}</p>}
        {isMap && map.status === "failed" ? why?.fault !== "danger" && <AskedFor map={map} className="mx-auto max-w-2xl text-center" /> : isMap
          ? <Roadmap map={map} slides={slides} progress={progress} states={states} told={unmade?.n} now={now} press={press} onStudy={(n) => study(n, n)} onMake={(n) => make(n, n)} atSlide={atSlide} />
          // One of our own courses is everyone's, so nobody adds slides to it (lib/ingest/courses.ts, canAddSlides).
          : <Gallery detail={detail} progress={progress} onAdded={catalog ? null : refresh} atSlide={atSlide} />}
      </div>
    </main>
  );
}

/** The way out of a course that couldn't be planned: the same course, from what they gave us. Their words can be put differently when that's what stood in the way. */
function PlanAgain({ courseId, why, onStarted }: { courseId: string; why: Failure; onStarted: () => Promise<unknown> }) {
  const [topic, setTopic] = useState(why.topic ?? "");
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });
  const asks = why.fault === "topic" && why.topic !== null;
  const again = async (e: FormEvent) => {
    e.preventDefault();
    if (state.busy) return;
    setState({ busy: true });
    try {
      await api(`/api/maps/${courseId}/again`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(asks ? { topic } : {}) })
        // 409: another tab has planned it meanwhile, so this page only has to look again.
        .catch((e: unknown) => { if (!(e instanceof Refused && e.status === 409)) throw e; });
      await onStarted();
      setState({ busy: false });
    } catch (e) {
      setState({ busy: false, error: whyNot(e, own.notPlanned) });
    }
  };
  return (
    <form className="c-start" onSubmit={again}>
      {asks && (
        <label className="flex w-full max-w-xl flex-col gap-2">
          <span className="c-note">{own.topicLabel}</span>
          <input value={topic} onChange={(e) => setTopic(e.target.value)} required maxLength={200} autoComplete="off" className="c-field !flex-none" />
        </label>
      )}
      <button type="submit" disabled={state.busy || (asks && !topic.trim())} className="c-go c-go-big">{state.busy ? words.makingNow : own.again}</button>
      {state.error && <p role="alert" className="c-note w-full">{state.error}</p>}
    </form>
  );
}

/** What they asked for, in their words, or what they gave us. */
const AskedFor = ({ map, className }: { map: CourseMap; className?: string }) =>
  <p className={cx("font-display text-[17px] leading-snug text-navy/70 italic [overflow-wrap:anywhere]", className)}>{map.from ? words.madeFrom[map.from](map.topic) : words.asked(map.topic)}</p>;

const STATUS_LINE = { pending: "w-0", extracting: "w-1/3", digesting: "w-3/4", ready: "w-full", failed: "w-0" } as const;

interface AtSlide { press: Press | null; onSlide: (id: string) => void }
/** A slide's picture that opens the lesson on that slide. */
function StartAt({ id, title, atSlide: { press, onSlide }, className, children }: { id: string; title: string; atSlide: AtSlide; className?: string; children: ReactNode }) {
  const mine = press?.by === id ? press : null;
  return (
    <>
      <button type="button" disabled={press?.busy} onClick={() => onSlide(id)} aria-label={words.startAt(title)} aria-busy={!!mine?.busy} className={cx("c-pick", className)}>
        {children}
        <span aria-hidden className="c-pick-word">{mine?.busy ? words.starting : words.startHere}</span>
      </button>
      {mine?.error && <p role="alert" className="mt-2 px-1 text-[15px] text-byrne-red-ink">{mine.error}</p>}
    </>
  );
}

/** Imported slides: every slide as a picture, in order, with what's finished and where they stopped. */
function Gallery({ detail, progress, onAdded, atSlide }: { detail: CourseDetail; progress: CourseProgress; onAdded: (() => Promise<void>) | null; atSlide: AtSlide }) {
  const { slides, ready } = detail;
  const done = new Set(progress.done);
  return (
    <section aria-labelledby="slides-h">
      {slides.length > 0 && <h2 id="slides-h" className="c-ours">{words.theSlides}</h2>}
      {ready && slides.length > 1 && <p className="c-note mt-2 text-center text-navy/75">{words.pickSlide}</p>}
      <ol className={cx("mt-8 grid gap-x-6 gap-y-9", slides.length ? "grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]" : "mx-auto max-w-2xl")}>
        {slides.map((s, i) => {
          const here = progress.at?.slideId === s.id;
          const still = (
            <SlideStill id={s.status === "ready" ? s.id : null} title={s.title || copy.home.status[s.status]} done={done.has(s.id)} here={here}
              className={cx("!rounded-[20px] shadow-[0_18px_40px_-14px_rgb(21_24_58/0.26)]", s.status !== "ready" && "!bg-paper-raised/80")} />
          );
          return (
            <li key={s.id} className="out-rise" style={{ animationDelay: `${Math.min(i, 12) * 45}ms`, animationDuration: "700ms" }}>
              <div className={cx("relative transition-transform duration-500 hover:-translate-y-1", s.status === "failed" && "opacity-60")}>
                {ready && s.status === "ready" ? <StartAt id={s.id} title={s.title} atSlide={atSlide} className="rounded-[20px]">{still}</StartAt> : still}
                {s.status !== "ready" && s.status !== "failed" && <span aria-hidden className={cx("absolute bottom-0 left-0 h-[3px] rounded-full bg-navy transition-[width] duration-700", STATUS_LINE[s.status])} />}
              </div>
              <p className="mt-3 flex items-baseline gap-2.5 px-1 text-[16px]">
                <span className="text-navy-soft tabular-nums">{s.order}</span>
                <span className="min-w-0 flex-1 truncate">{s.status === "ready" ? s.title : copy.home.status[s.status]}</span>
                {here && <span className="shrink-0 text-[14.5px] text-navy-soft">{words.stoppedHere}</span>}
              </p>
            </li>
          );
        })}
        {onAdded && <li><AddSlides courseId={detail.course.id} big={!slides.length} onAdded={onAdded} /></li>}
      </ol>
    </section>
  );
}

/** Nobody else writes it while the page is open. */
const NEVER = () => () => {};

function AddSlides({ courseId, big, onAdded }: { courseId: string; big: boolean; onAdded: () => Promise<void> }) {
  const [state, setState] = useState<{ busy: boolean; failed: string | null; skipped: string[] }>({ busy: false, failed: null, skipped: [] });
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  // What the import box couldn't bring along (./useImport.ts), until they add something here.
  const before = useSyncExternalStore(NEVER, () => sessionStorage.getItem(skippedKey(courseId)), () => null);
  const skipped = [...(before ? JSON.parse(before) as string[] : []), ...state.skipped];
  const add = async (files: File[]) => {
    if (!files.length || state.busy) return;
    sessionStorage.removeItem(skippedKey(courseId));
    setState({ busy: true, failed: null, skipped: [] });
    try {
      const skipped = await putSlides(courseId, [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })));
      setState({ busy: false, failed: null, skipped });
      await onAdded();
    } catch (e) {
      setState({ busy: false, failed: whyNot(e, copy.home.uploadFailed), skipped: [] });
    }
  };
  const has = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  return (
    <div>
      <label onDragEnter={(e) => { if (has(e)) { e.preventDefault(); depth.current++; setOver(true); } }} onDragOver={(e) => { if (has(e)) e.preventDefault(); }}
        onDragLeave={(e) => { if (has(e) && --depth.current <= 0) { depth.current = 0; setOver(false); } }}
        onDrop={(e) => { if (!has(e)) return; e.preventDefault(); depth.current = 0; setOver(false); void add([...e.dataTransfer.files]); }}
        className={cx("flex aspect-video cursor-pointer flex-col justify-center gap-2 rounded-[20px] border-2 border-dashed p-6 transition-colors duration-300 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy",
          over ? "border-navy bg-[var(--color-you)]" : "border-navy/30 hover:border-navy/70", big && "p-10")}>
        <span className={cx("font-display", big ? "text-[30px]" : "text-[22px]")}>{state.busy ? words.uploading : words.addSlides}</span>
        <span className="text-[14px] leading-snug text-navy/65">{words.dropHint}</span>
        <input type="file" multiple accept=".pptx,.html,.htm" disabled={state.busy} className="sr-only"
          onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void add(files); }} />
      </label>
      <div role="alert" className="mt-3 space-y-1 text-[14px] text-byrne-red-ink empty:hidden">
        {state.failed && <p>{state.failed}</p>}
        {skipped.map((n, i) => <p key={i} className="[overflow-wrap:anywhere]">{copy.home.badFile(n)}</p>)}
      </div>
    </div>
  );
}

/** A course map: its units in order down a blue line, the first made, the rest opening a day apart. */
function Roadmap({ map, slides, progress, states, told, now, press, onStudy, onMake, atSlide }: {
  map: CourseMap; slides: SlideItem[]; progress: CourseProgress; states: UnitState[]; /** The unit whose failure is explained at the top. */ told?: number; now: number; press: Press | null; onStudy: (unit: number) => void; onMake: (unit: number) => void; atSlide: AtSlide;
}) {
  return (
    <div className="grid grid-cols-1 gap-14 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <ol className="relative">
        <span aria-hidden className="road-line absolute top-3 bottom-10 left-[15px] w-px bg-gradient-to-b from-byrne-blue via-byrne-blue/50 to-byrne-blue/10" />
        {map.status === "planning" ? [0, 1, 2, 3].map((i) => <UnitToCome key={i} index={i} />)
          : map.units.map((u, i) => <UnitRow key={u.n} unit={u} state={states[i]} why={u.n === told ? NO_REASON : u.error ?? NO_REASON} index={i} map={map} slides={slides} progress={progress} now={now} press={press} onStudy={onStudy} onMake={onMake} atSlide={atSlide} />)}
      </ol>
      <aside className="lg:sticky lg:top-10 lg:self-start">
        <h2 className="font-display text-[24px]">{words.sources}</h2>
        {map.sources.length ? (
          <ul className="mt-4 space-y-3">
            {map.sources.map((s) => (
              <li key={s.url || s.title}>{s.url
                ? <a href={s.url} target="_blank" rel="noreferrer" className="corner-link text-[15px] [overflow-wrap:anywhere]">{s.title}</a>
                : <span className="text-[15px] [overflow-wrap:anywhere]">{s.title}</span>}</li>
            ))}
          </ul>
        ) : <p className="mt-3 text-[15px] leading-relaxed text-navy/65">{words.sourcesNone}</p>}
        {map.reading && (
          <section id="read" aria-labelledby="read-h" className="mt-8 scroll-mt-10 text-[15px] leading-relaxed">
            <h2 id="read-h" className="font-display text-[24px] leading-tight">{words.whatWeRead}</h2>
            <p className="mt-3">{map.reading.words}</p>
            {map.reading.notes.length > 0 && <ul className="mt-2 space-y-2 text-navy/75">{map.reading.notes.map((n) => <li key={n.kind}>{n.words}</li>)}</ul>}
          </section>
        )}
        <AskedFor map={map} className="mt-8" />
      </aside>
    </div>
  );
}

const rise = (index: number) => ({ animationDelay: `${index * 110}ms`, animationDuration: "800ms" });

/** Planning: the shape of a unit, waiting for its words. */
const UnitToCome = ({ index }: { index: number }) => (
  <li className="out-rise relative pb-14 pl-14" style={rise(index)}>
    <span aria-hidden className="absolute top-1 left-0 grid size-8 place-items-center rounded-full border border-byrne-blue/50 bg-paper"><span className="size-2 animate-pulse rounded-full bg-byrne-blue/70" /></span>
    <span className="block h-4 w-20 animate-pulse rounded bg-navy/10" />
    <span className="mt-3 block h-8 w-[min(28rem,80%)] animate-pulse rounded bg-navy/10" />
    <span className="mt-6 flex gap-3 overflow-hidden">{[0, 1, 2, 3].map((k) => <span key={k} className="aspect-video w-36 shrink-0 rounded-[6px] border border-dashed border-navy/15" />)}</span>
  </li>
);

/** The yellow tick means here what it means on a slide: they have finished it. A unit that is only made has its number in ink. */
const MARK: Record<UnitState, string> = {
  done: "bg-byrne-yellow text-navy", started: "border-[1.5px] border-navy bg-paper text-navy", made: "border-[1.5px] border-navy bg-paper text-navy",
  making: "border border-byrne-blue bg-paper text-byrne-blue", failed: "border border-byrne-red bg-paper text-byrne-red-ink", planned: "border border-navy/25 bg-paper text-navy/65",
};

function UnitRow({ unit, state, why, index, map, slides, progress, now, press, onStudy, onMake, atSlide }: {
  unit: Unit; state: UnitState; why: string; index: number; map: CourseMap; slides: SlideItem[]; progress: CourseProgress; now: number; press: Press | null; onStudy: (unit: number) => void; onMake: (unit: number) => void; atSlide: AtSlide;
}) {
  const inBrowser = useInBrowser();
  const isReady = unit.status === "ready";
  const canMake = unit.status === "planned" && (unit.opensAt === null || unit.opensAt <= now) && (index === 0 || map.units[index - 1].status === "ready");
  const locked = unit.status === "planned" && !canMake;
  const mine = press?.by === unit.n ? press : null;
  const own = slidesOf(unit, slides);
  /** The words of the course, in its own language. */
  const theirs = { lang: map.language };
  const quiet = (label: string, busy: string, go: () => void) => <button type="button" disabled={press?.busy} onClick={go} className="c-quiet">{mine?.busy ? busy : label}</button>;
  return (
    <li className="out-rise c-holds relative pb-16 pl-14" style={rise(index)}>
      <span aria-hidden className={cx("absolute top-0.5 left-0 grid size-8 place-items-center rounded-full", MARK[state])}>
        {state === "making" ? <Mascot face="thinking" size={22} /> : state === "done" ? <Tick /> : locked ? <Lock /> : <span className="text-[13px] font-medium">{unit.n}</span>}
      </span>
      <p className={cx("text-[14px]", isReady ? "text-byrne-blue" : "text-navy/65")}>
        {words.unit(unit.n)}
        {unit.status === "making" && <span className="ml-3 text-byrne-blue">{words.making}</span>}
      </p>
      <h3 {...theirs} {...fitted(unit.title)} className={cx("c-fit mt-1 font-display leading-tight [--least:1.3rem] [--size:clamp(1.6rem,2.6vw,2.2rem)]", locked ? "text-navy/65" : "text-navy")}>{unit.title}</h3>
      <p {...theirs} className={cx("mt-2 max-w-2xl text-[16px] leading-relaxed [overflow-wrap:anywhere]", locked ? "text-navy/65" : "text-navy/75")}>{unit.about}</p>

      {locked ? (
        // A unit that isn't made yet: what it will cover, quietly.
        <ol {...theirs} className="mt-5 flex max-w-3xl flex-wrap gap-2">
          {unit.sections.map((sec, i) => <li key={i} className="max-w-full rounded-[1.1rem] border border-navy/12 px-3 py-1 text-[13.5px] text-navy/65 [overflow-wrap:anywhere]">{sec}</li>)}
        </ol>
      ) : isReady && unit.slideIds.length > 0 ? (
        <ul {...theirs} className="mt-6 grid max-w-4xl grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-4">
          {unit.slideIds.map((id, i) => {
            const slide = slides.find((s) => s.id === id), title = slide?.title ?? unit.sections[i] ?? "";
            const still = <SlideStill id={id} title={title} n={i + 1} done={progress.done.includes(id)} className="shadow-[0_14px_34px_rgb(21_24_58/0.16)]" />;
            return <li key={id}>{slide?.status === "ready" ? <StartAt id={id} title={title} atSlide={atSlide} className="rounded-[6px]">{still}</StartAt> : still}</li>;
          })}
        </ul>
      ) : (
        <ul {...theirs} className="mt-6 grid max-w-4xl grid-cols-[repeat(auto-fill,minmax(min(100%,8.75rem),1fr))] gap-3">
          {unit.sections.map((sec, i) => {
            const filled = isReady || (unit.status === "making" && i < Math.floor((unit.progress?.done ?? 0) * unit.sections.length));
            return (
              <li key={i} className={cx("flex aspect-video flex-col justify-between rounded-[6px] p-3 text-[13px] leading-snug transition-colors duration-700",
                filled ? "bg-paper-raised text-navy" : unit.status === "making" ? "border border-dashed border-byrne-blue/45 text-navy/75" : "border border-dashed border-navy/15 text-navy/65")}>
                <span className="line-clamp-3 font-display text-[15px] [overflow-wrap:anywhere]">{sec}</span>
                <span className="self-end text-[12px] italic opacity-60">{i + 1}</span>
              </li>
            );
          })}
        </ul>
      )}

      {/* Quiet, because the one button to press is at the top. */}
      <div className="c-do mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[15px]">
        {unit.status === "making" && unit.progress && (
          <div className="w-full max-w-md">
            <p className="text-navy/80">{unit.progress.note}</p>
            <span className="mt-2 block h-[3px] overflow-hidden rounded-full bg-navy/10"><span className="block h-full rounded-full bg-byrne-blue transition-[width] duration-1000" style={{ width: `${Math.round(unit.progress.done * 100)}%` }} /></span>
          </div>
        )}
        {isReady && quiet(state === "done" ? words.studyAgain(unit.n) : words.study(unit.n), words.starting, () => onStudy(unit.n))}
        {isReady && own.length > 0 && <span className="text-navy/65">{words.unitDone(own.filter((id) => progress.done.includes(id)).length, own.length)}</span>}
        {canMake && quiet(words.make(unit.n), words.makingNow, () => onMake(unit.n))}
        {locked && <span className="text-navy/65">{!unit.opensAt ? words.after(unit.n - 1) : inBrowser && words.opens(whenText(unit.opensAt, now))}</span>}
        {unit.status === "failed" && <><span className="text-byrne-red-ink">{why}</span>{quiet(words.tryAgain, words.makingNow, () => onMake(unit.n))}</>}
        {mine?.error && <span role="alert" className="w-full text-byrne-red-ink">{mine.error}</span>}
      </div>
    </li>
  );
}

function Tick() {
  return <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function Lock() {
  return <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" /><path d="M5.2 7 V5 a2.8 2.8 0 0 1 5.6 0 V7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>;
}
