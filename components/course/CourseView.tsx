"use client";
// One course, outside the lesson: what it is, how far the student is, and its parts. Imported slides show as a gallery of
// pictures; a course made from a course map shows as its roadmap of units (docs/design/explore.md, "The course page").
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { Star } from "@/components/site/Marks";
import { SlideStill, SubjectArt } from "@/components/site/Pictures";
import * as site from "@/components/site/api";
import type { Subject } from "@/lib/catalog";
import { copy } from "@/lib/copy";
import type { CourseProgress } from "@/lib/progress";
import type { CourseMap, Unit } from "@/lib/roadmap/types";
import type { CourseDetail, SessionView } from "@/lib/types";
import { whenText } from "@/lib/when";
import { api } from "./ui";

const words = copy.course;
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
type SlideItem = CourseDetail["slides"][number];
/** The pipeline branch adds how far planning has come (docs/design/explore.md, "Contract changes"). */
type PlanningMap = CourseMap & { progress?: { done: number; note: string } };
const settled = (s: SlideItem) => s.status === "ready" || s.status === "failed";

export function CourseView({ initial, progress, subject }: { initial: CourseDetail; progress: CourseProgress; subject: Subject | null }) {
  const router = useRouter();
  const [detail, setDetail] = useState(initial);
  const [map, setMap] = useState<CourseMap | null | undefined>(undefined);
  const [lastSession, setLastSession] = useState<string | null>(progress.at?.sessionId ?? null);
  const [start, setStart] = useState<"idle" | "starting" | "failed">("idle");
  const { course, slides, ready } = detail;
  const url = `/api/courses/${course.id}`;

  const working = slides.length > 0 && !ready && !(slides.every(settled) && !slides.some((s) => s.status === "ready"));
  const mapBusy = !!map && (map.status === "planning" || map.units.some((u) => u.status === "making"));
  const refresh = useCallback(() => api<CourseDetail>(url).then(setDetail, () => {}), [url]);
  const loadMap = useCallback(() => site.getMap(course.id).then(setMap, () => setMap(null)), [course.id]);

  useEffect(() => { void refresh(); void loadMap(); }, [refresh, loadMap]);
  useEffect(() => {
    if (progress.at) return;
    api<{ id: string }[]>(`/api/sessions?courseId=${course.id}`).then((all) => setLastSession(all[0]?.id ?? null), () => {});
  }, [course.id, progress.at]);
  // While slides are read or a unit is made, look again every second or two.
  useEffect(() => {
    if (!working && !mapBusy) return;
    const timer = setInterval(() => { if (working) void refresh(); if (mapBusy) { void loadMap(); void refresh(); } }, working ? 1000 : 2000);
    return () => clearInterval(timer);
  }, [working, mapBusy, refresh, loadMap]);

  const study = async (fresh = false) => {
    if (!fresh && lastSession) { router.push(`/learn/${lastSession}`); return; }
    setStart("starting");
    try {
      const session = await api<SessionView>("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId: course.id }) });
      router.push(`/learn/${session.id}`);
    } catch {
      setStart("failed");
    }
  };

  const done = new Set(progress.done);
  const isMap = !!map;
  const titleOf = new Map(slides.map((s) => [s.id, s.title]));

  return (
    <div>
      <header className="lapis-ground grain relative overflow-hidden">
        <div className="relative mx-auto grid max-w-[90rem] lg:min-h-[min(40rem,78svh)] items-center gap-10 px-5 pt-28 pb-16 sm:px-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div className="out-rise" style={{ animationDuration: "900ms" }}>
            <Link href="/courses" className="corner-link text-[15px] text-bone/80">{words.back}</Link>
            <h1 className="mt-6 font-display text-[clamp(2.6rem,5.4vw,4.8rem)] leading-[1.02] tracking-[-0.01em] text-balance [overflow-wrap:anywhere]">{course.title}</h1>
            <p className="mt-5 max-w-xl font-display text-[21px] leading-snug text-bone/80">
              {isMap ? (map.status === "planning" ? (map as PlanningMap).progress?.note ?? words.planning : map.status === "failed" ? map.error ?? words.planFailed : words.planned(map.units.length, map.sources.length)) : slides.length ? words.finished(progress.done.length, slides.length) : ""}
            </p>
            {!isMap && slides.length > 0 && <Line items={slides.map((s) => ({ key: s.id, state: done.has(s.id) ? "done" : progress.started.includes(s.id) ? "started" : "todo", here: progress.at?.slideId === s.id }))} />}
            {isMap && map.units.length > 0 && <Line items={map.units.map((u) => ({ key: String(u.n), state: u.status === "ready" ? "done" : u.status === "making" ? "making" : "todo", here: false }))} />}
            {!isMap && map !== undefined && slides.length > 0 && (
              <div className="mt-9 flex flex-wrap items-center gap-x-7 gap-y-3">
                <button type="button" disabled={!ready || start === "starting"} onClick={() => study()}
                  className="leaf h-[3.25rem] cursor-pointer rounded-full px-7 text-[16px] font-semibold text-night disabled:cursor-default disabled:opacity-50">
                  {start === "starting" ? words.starting : lastSession ? words.keepStudying : words.start}
                </button>
                {lastSession && ready && <button type="button" onClick={() => study(true)} className="corner-link cursor-pointer text-[15px]">{words.startNew}</button>}
                {!ready && <p className="text-[15px] text-bone/70">{words.notReady}</p>}
                {start === "failed" && <p role="alert" className="w-full text-[15px] text-vermilion">{words.startFailed}</p>}
              </div>
            )}
          </div>
          <div className="relative hidden h-full min-h-[22rem] lg:block" data-alive>
            {!isMap && slides.length > 0 ? <Fan slides={slides.slice(0, 3)} />
              : isMap && map.units.length > 0 ? <Constellation units={map.units} />
              : <SubjectArt subject={subject} className="absolute inset-0 h-full w-full" />}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[90rem] px-5 pt-16 pb-24 sm:px-10">
        {map === undefined ? null : isMap
          ? <Roadmap map={map} titleOf={titleOf} done={done} onStudy={() => study()} onChanged={() => { void loadMap(); void refresh(); }} starting={start === "starting"} />
          : <Gallery detail={detail} progress={progress} onAdded={refresh} />}
      </main>
    </div>
  );
}

/** The thin line of the course: one segment per slide (or unit), gold when done, a star where they stopped. */
function Line({ items }: { items: { key: string; state: "done" | "started" | "making" | "todo"; here: boolean }[] }) {
  return (
    <ol aria-hidden className="mt-7 flex max-w-xl items-center gap-[3px]">
      {items.map((it, i) => (
        <li key={it.key} className="relative h-6 min-w-[4px] flex-1">
          <span className={cx("absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full origin-left",
            it.state === "done" ? "bg-gold" : it.state === "started" ? "bg-gold/45" : it.state === "making" ? "line-making bg-gold/30" : "bg-bone/15")}
            style={{ animation: `out-grow 700ms ${i * 40}ms cubic-bezier(0.2,0.7,0.1,1) both` }} />
          {it.here && <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-gold-pale"><Star size={18} /></span>}
        </li>
      ))}
    </ol>
  );
}

/** The first slides, fanned like cards on a table; pointing at them spreads them out. */
function Fan({ slides }: { slides: SlideItem[] }) {
  const pose = ["-rotate-[9deg] -translate-x-[26%] translate-y-[6%] group-hover:-translate-x-[46%] group-hover:-rotate-[12deg]", "rotate-[7deg] translate-x-[24%] translate-y-[4%] group-hover:translate-x-[44%] group-hover:rotate-[10deg]", "-rotate-[1deg] group-hover:-translate-y-[6%]"];
  return (
    <div className="group absolute inset-0 grid place-items-center">
      {slides.map((s, i) => (
        <div key={s.id} className={cx("absolute w-[68%] shadow-[0_30px_70px_rgb(0_0_0/0.5)] transition-transform duration-700 ease-[cubic-bezier(0.2,0.7,0.1,1)]", pose[slides.length === 1 ? 2 : i] ?? pose[2])}
          style={{ zIndex: i === slides.length - 1 ? 3 : i }}>
          <SlideStill id={s.status === "ready" ? s.id : null} title={s.title || "…"} className="rounded-[8px] ring-1 ring-black/10" />
        </div>
      ))}
    </div>
  );
}

const STATUS_LINE = { pending: "w-0", extracting: "w-1/3", digesting: "w-3/4", ready: "w-full", failed: "w-0" } as const;

/** Imported slides: every slide as a picture, in order, with what's finished and where they stopped. */
function Gallery({ detail, progress, onAdded }: { detail: CourseDetail; progress: CourseProgress; onAdded: () => Promise<void> }) {
  const { slides } = detail;
  const done = new Set(progress.done);
  return (
    <section aria-labelledby="slides-h">
      {slides.length > 0 && <h2 id="slides-h" className="font-display text-[34px] leading-tight">{words.theSlides}</h2>}
      <ol className={cx("mt-8 grid gap-x-6 gap-y-9", slides.length ? "grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))]" : "max-w-2xl")}>
        {slides.map((s, i) => {
          const here = progress.at?.slideId === s.id;
          return (
            <li key={s.id} className="out-rise" style={{ animationDelay: `${Math.min(i, 12) * 45}ms`, animationDuration: "700ms" }}>
              <div className={cx("relative transition-transform duration-500 hover:-translate-y-1", s.status === "failed" && "opacity-60")}>
                <SlideStill id={s.status === "ready" ? s.id : null} title={s.title || copy.home.status[s.status]} done={done.has(s.id)} here={here}
                  className={cx("shadow-[0_18px_40px_rgb(0_0_0/0.35)]", s.status !== "ready" && "!bg-bone/80")} />
                {s.status !== "ready" && s.status !== "failed" && <span aria-hidden className={cx("absolute bottom-0 left-0 h-[3px] rounded-full bg-gold transition-[width] duration-700", STATUS_LINE[s.status])} />}
              </div>
              <p className="mt-3 flex items-baseline gap-3 text-[15px]">
                <span className="font-display text-[17px] text-gold italic">{s.order}</span>
                <span className="min-w-0 flex-1 truncate text-bone/85">{s.status === "ready" ? s.title : copy.home.status[s.status]}</span>
                {here && <span className="shrink-0 text-[13px] text-gold-pale">{words.stoppedHere}</span>}
              </p>
            </li>
          );
        })}
        <li><AddSlides courseId={detail.course.id} big={!slides.length} onAdded={onAdded} /></li>
      </ol>
    </section>
  );
}

function AddSlides({ courseId, big, onAdded }: { courseId: string; big: boolean; onAdded: () => Promise<void> }) {
  const [state, setState] = useState<{ busy: boolean; failed: boolean; skipped: string[] }>({ busy: false, failed: false, skipped: [] });
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const add = async (files: File[]) => {
    if (!files.length || state.busy) return;
    setState({ busy: true, failed: false, skipped: [] });
    const form = new FormData();
    for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) form.append("files", f);
    try {
      const res = await fetch(`/api/courses/${courseId}/uploads`, { method: "POST", body: form });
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
        className={cx("flex aspect-video cursor-pointer flex-col justify-center gap-2 rounded-[8px] border-[1.5px] border-dashed p-6 transition-colors duration-300 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-gold",
          over ? "border-gold bg-gold/10" : "border-bone/25 hover:border-gold/70", big && "p-10")}>
        <span className={cx("font-display", big ? "text-[30px]" : "text-[22px]")}>{state.busy ? words.uploading : words.addSlides}</span>
        <span className="text-[14px] leading-snug text-bone/65">{words.dropHint}</span>
        <input type="file" multiple accept=".pptx,.html,.htm" disabled={state.busy} className="sr-only"
          onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void add(files); }} />
      </label>
      <div role="alert" className="mt-3 space-y-1 text-[14px] text-vermilion empty:hidden">
        {state.failed && <p>{copy.home.uploadFailed}</p>}
        {state.skipped.map((n, i) => <p key={i} className="[overflow-wrap:anywhere]">{copy.home.badFile(n)}</p>)}
      </div>
    </div>
  );
}

/** A course map: its units in order down a gold line, the first made, the rest opening a day apart. */
function Roadmap({ map, titleOf, done, onStudy, onChanged, starting }: {
  map: CourseMap; titleOf: Map<string, string>; done: Set<string>; onStudy: () => void; onChanged: () => void; starting: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const planning = map.status === "planning";
  const units: (Unit | null)[] = planning ? [null, null, null, null] : map.units;
  return (
    <div className="grid gap-14 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <ol className="relative">
        <span aria-hidden className="road-line absolute top-3 bottom-10 left-[15px] w-px bg-gradient-to-b from-gold via-gold/50 to-gold/10" />
        {units.map((u, i) => <UnitRow key={u?.n ?? `p${i}`} unit={u} index={i} map={map} now={now} titleOf={titleOf} done={done} onStudy={onStudy} onChanged={onChanged} starting={starting} />)}
      </ol>
      <aside className="lg:sticky lg:top-10 lg:self-start">
        <h2 className="font-display text-[24px]">{words.sources}</h2>
        {map.sources.length ? (
          <ul className="mt-4 space-y-3">
            {map.sources.map((s) => (
              <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer" className="corner-link text-[15px] [overflow-wrap:anywhere]">{s.title}</a></li>
            ))}
          </ul>
        ) : <p className="mt-3 text-[15px] leading-relaxed text-bone/65">{map.status === "failed" ? map.error ?? words.planFailed : words.sourcesNone}</p>}
        <p className="mt-8 font-display text-[17px] leading-snug text-bone/70 italic">{words.asked(map.topic)}</p>
      </aside>
    </div>
  );
}

function UnitRow({ unit, index, map, now, titleOf, done, onStudy, onChanged, starting }: {
  unit: Unit | null; index: number; map: CourseMap; now: number; titleOf: Map<string, string>; done: Set<string>; onStudy: () => void; onChanged: () => void; starting: boolean;
}) {
  const [busy, setBusy] = useState<"idle" | "working" | { error: string; opensAt: number | null }>("idle");
  const delay = { animationDelay: `${index * 110}ms`, animationDuration: "800ms" };
  if (!unit) {
    // Planning: the shape of a unit, waiting for its words.
    return (
      <li className="out-rise relative pb-14 pl-14" style={delay}>
        <span aria-hidden className="absolute top-1 left-0 grid size-8 place-items-center rounded-full border border-gold/50 bg-night"><span className="size-2 animate-pulse rounded-full bg-gold/70" /></span>
        <span className="block h-4 w-20 animate-pulse rounded bg-bone/10" />
        <span className="mt-3 block h-8 w-[min(28rem,80%)] animate-pulse rounded bg-bone/10" />
        <span className="mt-6 flex gap-3">{[0, 1, 2, 3].map((k) => <span key={k} className="aspect-video w-36 rounded-[6px] border border-dashed border-bone/15" />)}</span>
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
        unit.status === "ready" ? "bg-gold text-night" : unit.status === "making" ? "border border-gold bg-night text-gold" : unit.status === "failed" ? "border border-vermilion bg-night text-vermilion" : "border border-bone/25 bg-night text-bone/50")}>
        {unit.status === "making" ? <Star size={15} className="animate-spin [animation-duration:3s]" /> : unit.status === "ready" ? <Star size={15} /> : locked ? <Lock /> : <span className="text-[13px]">{unit.n}</span>}
      </span>
      <p className={cx("text-[14px]", unit.status === "ready" ? "text-gold" : "text-bone/60")}>
        {words.unit(unit.n)}
        {unit.status === "making" && <span className="ml-3 text-gold">{words.making}</span>}
      </p>
      <h3 className={cx("mt-1 font-display text-[clamp(1.6rem,2.6vw,2.2rem)] leading-tight", locked ? "text-bone/60" : "text-bone")}>{unit.title}</h3>
      <p className={cx("mt-2 max-w-2xl text-[16px] leading-relaxed", locked ? "text-bone/45" : "text-bone/75")}>{unit.about}</p>

      {locked ? (
        // A unit that isn't made yet: what it will cover, quietly.
        <ol className="mt-5 flex max-w-3xl flex-wrap gap-2">
          {unit.sections.map((sec, i) => <li key={i} className="rounded-full border border-bone/12 px-3 py-1 text-[13.5px] text-bone/50">{sec}</li>)}
        </ol>
      ) : unit.status === "ready" && unit.slideIds.length > 0 ? (
        <ul className="mt-6 grid max-w-4xl grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-4">
          {unit.slideIds.map((id, i) => <li key={id}><SlideStill id={id} title={titleOf.get(id) ?? unit.sections[i] ?? ""} n={i + 1} done={done.has(id)} className="shadow-[0_14px_34px_rgb(0_0_0/0.35)]" /></li>)}
        </ul>
      ) : (
        <ul className="mt-6 grid max-w-4xl grid-cols-[repeat(auto-fill,minmax(min(100%,8.75rem),1fr))] gap-3">
          {unit.sections.map((sec, i) => {
            const filled = unit.status === "ready" || (unit.status === "making" && i < Math.floor((unit.progress?.done ?? 0) * unit.sections.length));
            return (
              <li key={i} className={cx("flex aspect-video flex-col justify-between rounded-[6px] p-3 text-[13px] leading-snug transition-colors duration-700",
                filled ? "bg-bone text-night" : unit.status === "making" ? "border border-dashed border-gold/45 text-bone/75" : "border border-dashed border-bone/15 text-bone/45")}>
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
            <p className="text-bone/80">{unit.progress.note}</p>
            <span className="mt-2 block h-[3px] overflow-hidden rounded-full bg-bone/10"><span className="block h-full rounded-full bg-gold transition-[width] duration-1000" style={{ width: `${Math.round(unit.progress.done * 100)}%` }} /></span>
          </div>
        )}
        {unit.status === "ready" && (
          <>
            <button type="button" onClick={onStudy} disabled={starting} className="leaf h-12 cursor-pointer rounded-full px-6 text-[15.5px] font-semibold text-night disabled:opacity-60">{starting ? words.starting : words.study(unit.n)}</button>
            {unit.slideIds.length > 0 && <span className="text-bone/65">{words.unitDone(made, unit.slideIds.length)}</span>}
          </>
        )}
        {canMake && <button type="button" onClick={make} disabled={busy === "working"} className="leaf h-12 cursor-pointer rounded-full px-6 text-[15.5px] font-semibold text-night disabled:opacity-60">{busy === "working" ? words.makingNow : words.make(unit.n)}</button>}
        {locked && <span className="flex items-center gap-2 text-bone/60">{unit.opensAt ? words.opens(whenText(unit.opensAt, now)) : words.after(unit.n - 1)}</span>}
        {unit.status === "failed" && (
          <>
            <span className="text-vermilion">{unit.error ?? words.failed}</span>
            <button type="button" onClick={make} className="corner-link cursor-pointer">{words.tryAgain}</button>
          </>
        )}
        {typeof busy === "object" && <span role="alert" className="text-vermilion">{busy.opensAt ? words.opens(whenText(busy.opensAt, now)) : busy.error}</span>}
      </div>
    </li>
  );
}

/** A course map drawn as a constellation: a star for each unit, bright once made, faint until it opens. */
function Constellation({ units }: { units: Unit[] }) {
  const n = units.length;
  const pts = units.map((_, i) => {
    const t = n > 1 ? i / (n - 1) : 0.5;
    return [60 + t * 380, 200 - Math.sin(t * Math.PI * 1.15 + 0.3) * 110 + (i % 2 ? 26 : -18)] as const;
  });
  return (
    <svg viewBox="0 0 500 360" aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
      <defs>
        <radialGradient id="unit-glow"><stop offset="0" stopColor="var(--color-gold)" stopOpacity={0.35} /><stop offset="1" stopColor="var(--color-gold)" stopOpacity={0} /></radialGradient>
      </defs>
      <path d={`M${pts.map(([x, y]) => `${x} ${y}`).join(" L")}`} fill="none" stroke="var(--color-gold)" strokeOpacity={0.35} strokeWidth={1.2} strokeDasharray="2 6" className="out-fade" />
      {units.map((u, i) => {
        const [x, y] = pts[i];
        const lit = u.status === "ready", making = u.status === "making";
        const r = lit ? 16 : making ? 14 : 9;
        return (
          <g key={u.n} className="out-fade" style={{ animationDelay: `${300 + i * 160}ms`, transformOrigin: `${x}px ${y}px` }}>
            {(lit || making) && <circle cx={x} cy={y} r={r * 3.2} fill="url(#unit-glow)" className={making ? "animate-pulse" : undefined} />}
            <path d={starD(x, y, r)} fill={lit || making ? "var(--color-gold-pale)" : "none"} stroke="var(--color-gold)" strokeOpacity={lit || making ? 0 : 0.5} strokeWidth={1.2}
              className={making ? "origin-center animate-spin [animation-duration:9s] [transform-box:fill-box]" : undefined} />
            <text x={x} y={y + r + 24} textAnchor="middle" fontSize={15} fill="var(--color-bone)" opacity={lit || making ? 0.85 : 0.4} className="font-display italic">{u.n}</text>
          </g>
        );
      })}
    </svg>
  );
}

function starD(x: number, y: number, r: number) {
  const p: string[] = [];
  for (let i = 0; i < 16; i++) {
    const rr = i % 2 ? r * 0.42 : r, a = (i * Math.PI) / 8 - Math.PI / 2;
    p.push(`${(x + Math.cos(a) * rr).toFixed(1)} ${(y + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${p.join(" L")} Z`;
}

function Lock() {
  return <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" /><path d="M5.2 7 V5 a2.8 2.8 0 0 1 5.6 0 V7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>;
}
