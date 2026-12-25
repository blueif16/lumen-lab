"use client";
// One course, outside the lesson: what it is, how far the student is, and its parts. Imported slides show as a gallery of
// pictures; a course made from a course map shows as its roadmap of units (docs/design/explore.md, "The course page"). It
// looks like the front page and /courses: the name on top, then a field in the course's colour (docs/design/courses.md).
import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type FormEvent } from "react";
import { Top } from "@/components/front/Top";
import { Mascot } from "@/components/guide/Mascot";
import { EntryArt } from "@/components/site/EntryArt";
import { SlideStill } from "@/components/site/Pictures";
import { Constellation, Fan, Line } from "./Figures";
import * as site from "@/components/site/api";
import type { Me } from "@/lib/account/types";
import type { Subject } from "@/lib/catalog";
import { sendCourseFiles } from "@/lib/client/uploads";
import { copy } from "@/lib/copy";
import type { ReadingKind } from "@/lib/passages/reading";
import type { CourseProgress } from "@/lib/progress";
import type { CourseMap, Unit } from "@/lib/roadmap/types";
import type { ApiError, CourseDetail, SessionView } from "@/lib/types";
import { whenText } from "@/lib/when";
import { skippedKey } from "./picked";
import { api } from "./ui";
import { HELP_AT, words as own, type Failure, type Plan } from "./words";

const words = copy.course;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type SlideItem = CourseDetail["slides"][number];
/** A lesson being opened. `unit`: which unit's button they pressed, on a course map. */
type Start = { state: "idle" | "starting" | "failed"; unit?: number };
/** What of a document they'd want to know we don't have. The rest is there to read further down. */
const MISSING: ReadingKind[] = ["unread", "later", "beyond"];
const settled = (s: SlideItem) => s.status === "ready" || s.status === "failed";

/** While a plan or its slides are being made, and while the server can't be reached: this long after the last look comes the next. */
const LOOK_AGAIN_MS = 2000;

/** The course map, and why it couldn't be planned if it failed. No map: imported slides. Throws when it can't be reached. */
async function readPlan(courseId: string): Promise<Plan> {
  const map = await site.getMap(courseId);
  if (map?.status !== "failed") return { map, why: null };
  const why = await api<Failure | null>(`/api/maps/${courseId}/again`, { cache: "no-store" }).catch(() => null);
  return { map, why: why ?? { fault: "ours", error: map.error ?? words.planFailed, topic: null } };
}

/** `plan`: what the server knows of it (./failed.ts, planAtFirst). null: it isn't known yet. */
export function CourseView({ me, initial, progress, subject, catalog = null, fill, plan }: {
  me: Me | null; initial: CourseDetail; progress: CourseProgress; subject: Subject | null; catalog?: string | null; fill: string; plan: Plan | null;
}) {
  const router = useRouter();
  const [detail, setDetail] = useState(initial);
  /** undefined: not known yet. `why`: the map's own `error` is what they were told then, which wasn't always so (./failed.ts). */
  const [{ map, why }, setPlan] = useState<Partial<Plan>>(plan ?? {});
  /** The server didn't answer. What the page has stays, and it looks again until it does. */
  const [lost, setLost] = useState(false);
  const [lastSession, setLastSession] = useState<string | null>(progress.at?.sessionId ?? null);
  const [start, setStart] = useState<Start>({ state: "idle" });
  const { course, slides, ready } = detail;
  const url = `/api/courses/${course.id}`;

  const working = slides.length > 0 && !ready && !(slides.every(settled) && !slides.some((s) => s.status === "ready"));
  const mapBusy = !!map && (map.status === "planning" || map.units.some((u) => u.status === "making"));
  const refresh = useCallback(() => api<CourseDetail>(url).then(setDetail, () => {}), [url]);
  const loadMap = useCallback(() => readPlan(course.id).then((now) => { setPlan(now); setLost(false); }, () => setLost(true)), [course.id]);

  // Imported slides have no plan, and never get one.
  const isPlanned = map !== null;
  useEffect(() => { void (isPlanned ? loadMap().then(refresh) : refresh()); }, [isPlanned, refresh, loadMap]);
  // What they typed may have been taken off the page since (lib/roadmap/plan.ts, pointToHelp): the tab's own title is made on the server.
  const inDanger = why?.fault === "danger" && !plan;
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

  /** On a course map with the unit they pressed: the lesson takes in its slides and opens there (app/learn/[sessionId]/unit.ts). */
  const study = async ({ fresh = false, unit }: { fresh?: boolean; unit?: number } = {}) => {
    setStart({ state: "starting", unit });
    let session = fresh ? null : lastSession;
    try {
      session ??= (await api<SessionView>("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId: course.id }) })).id;
    } catch {
      return setStart({ state: "failed", unit });
    }
    // The button says "Opening" until the lesson's page is there: the two changes go together.
    startTransition(() => {
      router.push(`/learn/${session}${unit ? `?unit=${unit}` : ""}`);
      setLastSession(session);
      setStart({ state: "idle" });
    });
  };

  const done = new Set(progress.done);
  const isMap = !!map;
  const titleOf = new Map(slides.map((s) => [s.id, s.title]));

  return (
    <main className="c-page">
      <Top back={{ href: "/courses", word: words.back, label: words.back }} me={me} />
      <header className="c-head" style={{ background: fill }}>
        <div className="min-w-0">
          <h1 className="c-title">{course.title}</h1>
          <p className="c-lede">
            {isMap ? (map.status === "planning" ? map.progress?.note ?? words.planning : map.status === "failed" ? <Reason why={why} /> : words.planned(map.units.length, map.sources.length)) : slides.length ? words.finished(progress.done.length, slides.length) : ""}
          </p>
          {!isMap && slides.length > 0 && <Line items={slides.map((s) => ({ key: s.id, state: done.has(s.id) ? "done" : progress.started.includes(s.id) ? "started" : "todo", here: progress.at?.slideId === s.id }))} />}
          {isMap && why && why.fault !== "danger" && <PlanAgain courseId={course.id} why={why} onStarted={loadMap} />}
          {/* Said at the top only when something of their document is missing. */}
          {isMap && map.reading?.notes.some((n) => MISSING.includes(n.kind)) && <p className="c-note mt-4">{map.reading.words} <a href="#read" className="font-semibold underline underline-offset-4">{words.whatIsMissing}</a></p>}
          {isMap && map.units.length > 0 && <Line items={map.units.map((u) => ({ key: String(u.n), state: u.status === "ready" ? "done" : u.status === "making" ? "making" : "todo", here: false }))} />}
          {!isMap && map !== undefined && slides.length > 0 && (
            <div className="c-start">
              <button type="button" disabled={!ready || start.state === "starting"} onClick={() => study()} className="c-go c-go-big">
                {start.state === "starting" ? words.starting : lastSession ? words.keepStudying : words.start}
              </button>
              {lastSession && ready && <button type="button" onClick={() => study({ fresh: true })} className="c-quiet">{words.startNew}</button>}
              {!ready && <p className="c-note">{words.notReady}</p>}
              {start.state === "failed" && <p role="alert" className="c-note w-full">{words.startFailed}</p>}
            </div>
          )}
        </div>
        <div className="relative hidden h-full min-h-[21rem] lg:block" data-alive>
          {!isMap && slides.length > 0 ? <Fan slides={slides.slice(0, 3)} />
            : isMap && map.units.length > 0 ? <Constellation units={map.units} seed={course.id} />
            : <EntryArt slug={catalog} subject={subject} className="absolute inset-0 h-full w-full" />}
        </div>
      </header>

      <div className="c-below">
        {lost && <p role="status" className="mx-auto max-w-2xl text-center text-[17px] text-navy/75">{own.unreached}</p>}
        {map === undefined ? null : isMap && map.status === "failed" ? why?.fault !== "danger" && <AskedFor map={map} className="mx-auto max-w-2xl text-center" /> : isMap
          ? <Roadmap map={map} titleOf={titleOf} done={done} onStudy={(unit) => study({ unit })} onChanged={() => { void loadMap(); void refresh(); }} start={start} />
          // One of our own courses is everyone's, so nobody adds slides to it (lib/ingest/courses.ts, canAddSlides).
          : <Gallery detail={detail} progress={progress} onAdded={catalog ? null : refresh} />}
      </div>
    </main>
  );
}

/** Why it couldn't be planned. The place where somebody in danger finds help can be pressed. */
function Reason({ why }: { why?: Failure | null }) {
  const [before, ...rest] = why?.error.split(HELP_AT) ?? [];
  return <>{before}{rest.map((after, i) => <span key={i}><a href={`https://${HELP_AT}`} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4">{HELP_AT}</a>{after}</span>)}</>;
}

/** The way out of a course that couldn't be planned: the same course, from what they gave us. Their words can be put differently when that's what stood in the way. */
function PlanAgain({ courseId, why, onStarted }: { courseId: string; why: Failure; onStarted: () => Promise<void> }) {
  const [topic, setTopic] = useState(why.topic ?? "");
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });
  const asks = why.fault === "topic" && why.topic !== null;
  const again = async (e: FormEvent) => {
    e.preventDefault();
    if (state.busy) return;
    setState({ busy: true });
    try {
      const res = await fetch(`/api/maps/${courseId}/again`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(asks ? { topic } : {}) });
      // 409: another tab has planned it meanwhile, so this page only has to look again.
      if (!res.ok && res.status !== 409) return setState({ busy: false, error: ((await res.json().catch(() => null)) as ApiError | null)?.error ?? own.notSent });
      await onStarted();
      setState({ busy: false });
    } catch {
      setState({ busy: false, error: own.notSent });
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

/** Imported slides: every slide as a picture, in order, with what's finished and where they stopped. */
function Gallery({ detail, progress, onAdded }: { detail: CourseDetail; progress: CourseProgress; onAdded: (() => Promise<void>) | null }) {
  const { slides } = detail;
  const done = new Set(progress.done);
  return (
    <section aria-labelledby="slides-h">
      {slides.length > 0 && <h2 id="slides-h" className="c-ours">{words.theSlides}</h2>}
      <ol className={cx("mt-8 grid gap-x-6 gap-y-9", slides.length ? "grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]" : "mx-auto max-w-2xl")}>
        {slides.map((s, i) => {
          const here = progress.at?.slideId === s.id;
          return (
            <li key={s.id} className="out-rise" style={{ animationDelay: `${Math.min(i, 12) * 45}ms`, animationDuration: "700ms" }}>
              <div className={cx("relative transition-transform duration-500 hover:-translate-y-1", s.status === "failed" && "opacity-60")}>
                <SlideStill id={s.status === "ready" ? s.id : null} title={s.title || copy.home.status[s.status]} done={done.has(s.id)} here={here}
                  className={cx("!rounded-[20px] shadow-[0_18px_40px_-14px_rgb(21_24_58/0.26)]", s.status !== "ready" && "!bg-paper-raised/80")} />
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
  const [state, setState] = useState<{ busy: boolean; failed: boolean; skipped: string[] }>({ busy: false, failed: false, skipped: [] });
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  // What the import box couldn't bring along (./useImport.ts), until they add something here.
  const before = useSyncExternalStore(NEVER, () => sessionStorage.getItem(skippedKey(courseId)), () => null);
  const skipped = [...(before ? JSON.parse(before) as string[] : []), ...state.skipped];
  const add = async (files: File[]) => {
    if (!files.length || state.busy) return;
    sessionStorage.removeItem(skippedKey(courseId));
    setState({ busy: true, failed: false, skipped: [] });
    try {
      const res = await sendCourseFiles(courseId, [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })));
      const body = (await res.json().catch(() => null)) as { skipped?: string[] } | null;
      if (!res.ok && !body?.skipped) throw new Error();
      setState({ busy: false, failed: false, skipped: body?.skipped ?? [] });
      await onAdded();
    } catch {
      setState({ busy: false, failed: true, skipped: [] });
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
        {state.failed && <p>{copy.home.uploadFailed}</p>}
        {skipped.map((n, i) => <p key={i} className="[overflow-wrap:anywhere]">{copy.home.badFile(n)}</p>)}
      </div>
    </div>
  );
}

/** A course map: its units in order down a blue line, the first made, the rest opening a day apart. */
function Roadmap({ map, titleOf, done, onStudy, onChanged, start }: {
  map: CourseMap; titleOf: Map<string, string>; done: Set<string>; onStudy: (unit: number) => void; onChanged: () => void; start: Start;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const planning = map.status === "planning";
  const units: (Unit | null)[] = planning ? [null, null, null, null] : map.units;
  return (
    <div className="grid gap-14 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <ol className="relative">
        <span aria-hidden className="road-line absolute top-3 bottom-10 left-[15px] w-px bg-gradient-to-b from-byrne-blue via-byrne-blue/50 to-byrne-blue/10" />
        {units.map((u, i) => <UnitRow key={u?.n ?? `p${i}`} unit={u} index={i} map={map} now={now} titleOf={titleOf} done={done} onStudy={onStudy} onChanged={onChanged} start={start} />)}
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

function UnitRow({ unit, index, map, now, titleOf, done, onStudy, onChanged, start }: {
  unit: Unit | null; index: number; map: CourseMap; now: number; titleOf: Map<string, string>; done: Set<string>; onStudy: (unit: number) => void; onChanged: () => void; start: Start;
}) {
  const [busy, setBusy] = useState<"idle" | "working" | { error: string; opensAt: number | null }>("idle");
  const delay = { animationDelay: `${index * 110}ms`, animationDuration: "800ms" };
  if (!unit) {
    // Planning: the shape of a unit, waiting for its words.
    return (
      <li className="out-rise relative pb-14 pl-14" style={delay}>
        <span aria-hidden className="absolute top-1 left-0 grid size-8 place-items-center rounded-full border border-byrne-blue/50 bg-paper"><span className="size-2 animate-pulse rounded-full bg-byrne-blue/70" /></span>
        <span className="block h-4 w-20 animate-pulse rounded bg-navy/10" />
        <span className="mt-3 block h-8 w-[min(28rem,80%)] animate-pulse rounded bg-navy/10" />
        <span className="mt-6 flex gap-3">{[0, 1, 2, 3].map((k) => <span key={k} className="aspect-video w-36 rounded-[6px] border border-dashed border-navy/15" />)}</span>
      </li>
    );
  }
  const prev = map.units.find((u) => u.n === unit.n - 1);
  const canMake = unit.status === "planned" && (unit.opensAt === null || unit.opensAt <= now) && (!prev || prev.status === "ready");
  const locked = unit.status === "planned" && !canMake;
  const make = async () => {
    setBusy("working");
    const r = await site.makeUnit(map.courseId, unit.n).catch(() => ({ ok: false as const, error: words.failed, opensAt: null }));
    if (r.ok) { setBusy("idle"); onChanged(); } else setBusy({ error: r.error, opensAt: r.opensAt });
  };
  const made = unit.slideIds.filter((id) => done.has(id)).length;
  return (
    <li className="out-rise relative pb-16 pl-14" style={delay}>
      <span aria-hidden className={cx("absolute top-0.5 left-0 grid size-8 place-items-center rounded-full",
        unit.status === "ready" ? "bg-byrne-yellow text-navy" : unit.status === "making" ? "border border-byrne-blue bg-paper text-byrne-blue" : unit.status === "failed" ? "border border-byrne-red bg-paper text-byrne-red-ink" : "border border-navy/25 bg-paper text-navy/65")}>
        {unit.status === "making" ? <Mascot face="thinking" size={22} /> : unit.status === "ready" ? <Tick /> : locked ? <Lock /> : <span className="text-[13px]">{unit.n}</span>}
      </span>
      <p className={cx("text-[14px]", unit.status === "ready" ? "text-byrne-blue" : "text-navy/65")}>
        {words.unit(unit.n)}
        {unit.status === "making" && <span className="ml-3 text-byrne-blue">{words.making}</span>}
      </p>
      <h3 className={cx("mt-1 font-display text-[clamp(1.6rem,2.6vw,2.2rem)] leading-tight", locked ? "text-navy/65" : "text-navy")}>{unit.title}</h3>
      <p className={cx("mt-2 max-w-2xl text-[16px] leading-relaxed", locked ? "text-navy/65" : "text-navy/75")}>{unit.about}</p>

      {locked ? (
        // A unit that isn't made yet: what it will cover, quietly.
        <ol className="mt-5 flex max-w-3xl flex-wrap gap-2">
          {unit.sections.map((sec, i) => <li key={i} className="rounded-full border border-navy/12 px-3 py-1 text-[13.5px] text-navy/65">{sec}</li>)}
        </ol>
      ) : unit.status === "ready" && unit.slideIds.length > 0 ? (
        <ul className="mt-6 grid max-w-4xl grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-4">
          {unit.slideIds.map((id, i) => <li key={id}><SlideStill id={id} title={titleOf.get(id) ?? unit.sections[i] ?? ""} n={i + 1} done={done.has(id)} className="shadow-[0_14px_34px_rgb(21_24_58/0.16)]" /></li>)}
        </ul>
      ) : (
        <ul className="mt-6 grid max-w-4xl grid-cols-[repeat(auto-fill,minmax(min(100%,8.75rem),1fr))] gap-3">
          {unit.sections.map((sec, i) => {
            const filled = unit.status === "ready" || (unit.status === "making" && i < Math.floor((unit.progress?.done ?? 0) * unit.sections.length));
            return (
              <li key={i} className={cx("flex aspect-video flex-col justify-between rounded-[6px] p-3 text-[13px] leading-snug transition-colors duration-700",
                filled ? "bg-paper-raised text-navy" : unit.status === "making" ? "border border-dashed border-byrne-blue/45 text-navy/75" : "border border-dashed border-navy/15 text-navy/65")}>
                <span className="line-clamp-3 font-display text-[15px]">{sec}</span>
                <span className="self-end text-[12px] italic opacity-60">{i + 1}</span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px]">
        {unit.status === "making" && unit.progress && (
          <div className="w-full max-w-md">
            <p className="text-navy/80">{unit.progress.note}</p>
            <span className="mt-2 block h-[3px] overflow-hidden rounded-full bg-navy/10"><span className="block h-full rounded-full bg-byrne-blue transition-[width] duration-1000" style={{ width: `${Math.round(unit.progress.done * 100)}%` }} /></span>
          </div>
        )}
        {unit.status === "ready" && (
          <>
            <button type="button" onClick={() => onStudy(unit.n)} disabled={start.state === "starting"} className="c-go">{start.state === "starting" && start.unit === unit.n ? words.starting : words.study(unit.n)}</button>
            {unit.slideIds.length > 0 && <span className="text-navy/65">{words.unitDone(made, unit.slideIds.length)}</span>}
            {start.state === "failed" && start.unit === unit.n && <span role="alert" className="w-full text-byrne-red-ink">{words.startFailed}</span>}
          </>
        )}
        {canMake && <button type="button" onClick={make} disabled={busy === "working"} className="c-go">{busy === "working" ? words.makingNow : words.make(unit.n)}</button>}
        {locked && <span className="flex items-center gap-2 text-navy/65">{unit.opensAt ? words.opens(whenText(unit.opensAt, now)) : words.after(unit.n - 1)}</span>}
        {unit.status === "failed" && (
          <>
            <span className="text-byrne-red-ink">{unit.error ?? words.failed}</span>
            <button type="button" onClick={make} disabled={busy === "working"} className="corner-link cursor-pointer">{busy === "working" ? words.makingNow : words.tryAgain}</button>
          </>
        )}
        {typeof busy === "object" && <span role="alert" className="text-byrne-red-ink">{busy.opensAt ? words.opens(whenText(busy.opensAt, now)) : busy.error}</span>}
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
