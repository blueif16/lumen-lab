"use client";
// One course and its slides. A slide starts as a dashed outline and turns solid when it's ready.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { copy } from "@/lib/copy";
import type { CourseDetail, SessionView } from "@/lib/types";
import { StackMark } from "@/components/site/Cards";
import { SlideRow, SubjectMark } from "@/components/site/Decor";
import type { Subject } from "@/lib/catalog";
import { api, BoardButton } from "./ui";


type SlideItem = CourseDetail["slides"][number];
const settled = (s: SlideItem) => s.status === "ready" || s.status === "failed";
const POLL_MS = 1_000;

/** The course's colour and mark, the same as on its card in My courses. */
interface Look { bg: string; subject: Subject | null }

export function CourseBoard({ initial, look }: { initial: CourseDetail; look: Look }) {
  const router = useRouter();
  const [detail, setDetail] = useState(initial);
  const [lastSession, setLastSession] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ busy: boolean; failed: boolean; skipped: string[] }>({ busy: false, failed: false, skipped: [] });
  const [start, setStart] = useState<"idle" | "starting" | "failed">("idle");
  const [dragging, setDragging] = useState(false);
  const { course, slides, ready } = detail;
  const url = `/api/courses/${course.id}`;

  const done = slides.filter(settled).length;
  const usable = slides.some((s) => s.status === "ready");
  const nothingWorked = slides.length > 0 && done === slides.length && !usable;
  const working = slides.length > 0 && !ready && !nothingWorked;

  const refresh = useCallback(() => api<CourseDetail>(url).then(setDetail, () => {}), [url]);
  useEffect(() => {
    if (!working) return;
    let timer: ReturnType<typeof setTimeout>, stopped = false;
    const next = () => { timer = setTimeout(async () => { await refresh(); if (!stopped) next(); }, POLL_MS); };
    next();
    return () => { stopped = true; clearTimeout(timer); };
  }, [working, refresh]);

  // Going back to this page can bring up an old copy of it, so ask for the course as it is now.
  useEffect(() => {
    void refresh();
    api<{ id: string }[]>(`/api/sessions?courseId=${course.id}`).then((all) => setLastSession(all[0]?.id ?? null), () => {});
  }, [course.id, refresh]);

  const add = async (files: File[]) => {
    if (!files.length || upload.busy) return;
    setUpload({ busy: true, failed: false, skipped: [] });
    const form = new FormData();
    // A drop gives files in any order. "Lecture 2" belongs before "Lecture 10".
    for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) form.append("files", f);
    try {
      const res = await fetch(`${url}/uploads`, { method: "POST", body: form });
      const body = (await res.json().catch(() => null)) as { skipped?: string[] } | null;
      // 415 means that none of the files were slides. They are listed by name, like any other skipped file.
      if (!res.ok && !body?.skipped) throw new Error();
      setUpload({ busy: false, failed: false, skipped: body?.skipped ?? [] });
      await refresh();
    } catch {
      setUpload({ busy: false, failed: true, skipped: [] });
    }
  };

  const study = async () => {
    setStart("starting");
    try {
      const session = await api<SessionView>("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId: course.id }) });
      router.push(`/learn/${session.id}`);
    } catch {
      setStart("failed");
    }
  };

  // The whole page takes a drop, so nobody has to aim. The counter is needed because every child sends its own events.
  const depth = useRef(0);
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const drop = {
    onDragEnter: (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); depth.current++; setDragging(true); } },
    onDragOver: (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); },
    onDragLeave: (e: DragEvent) => { if (hasFiles(e) && --depth.current <= 0) { depth.current = 0; setDragging(false); } },
    onDrop: (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth.current = 0; setDragging(false); void add([...e.dataTransfer.files]); },
  };

  return (
    <div {...drop} className="min-h-full">
      <div className={`relative overflow-hidden border-b-2 border-ink ${look.bg}`}>
        <div aria-hidden className="paper-on-colour absolute inset-0" />
        <div aria-hidden className="absolute -right-4 -bottom-8 text-ink max-sm:hidden">{look.subject ? <SubjectMark subject={look.subject} size={220} /> : <StackMark size={220} />}</div>
        <div className="relative mx-auto max-w-[76rem] px-5 pt-8 pb-12 sm:px-8 sm:pb-14">
          <Link href="/courses" className="text-[15px] font-medium underline-offset-4 hover:underline">{copy.site.nav.library}</Link>
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance [overflow-wrap:anywhere] sm:text-5xl">{course.title}</h1>
          <p role="status" className="mt-4 inline-flex rounded-md bg-card/85 px-3 py-1.5 text-[15px] font-medium empty:bg-transparent empty:p-0">
            {slides.length === 0 ? "" : ready ? copy.home.slideCount(slides.length) : nothingWorked ? copy.home.noneReady : done === slides.length ? copy.home.finishing : copy.home.progress(done, slides.length)}
          </p>
          {slides.length > 0 && <SlideRow count={slides.length} made={ready} max={24} className="mt-6 max-w-xl" />}
        </div>
      </div>
      <main className="mx-auto max-w-[76rem] px-5 pt-10 pb-20 sm:px-8">
        {slides.length > 0 && !nothingWorked && (
          <div>
            <div className="flex flex-wrap gap-3">
              {lastSession && <BoardButton className="h-12 px-6 text-base" onClick={() => router.push(`/learn/${lastSession}`)}>{copy.home.resume}</BoardButton>}
              <BoardButton look={lastSession ? "line" : "main"} className="h-12 px-6 text-base" disabled={!ready || start === "starting"} aria-describedby={ready ? undefined : "not-ready"} onClick={study}>{copy.home.start}</BoardButton>
            </div>
            {!ready && <p id="not-ready" className="mt-3 text-[15px] text-ink-dim">{copy.home.notReady}</p>}
            {start === "failed" && <p role="alert" className="mt-3 text-[15px]">{copy.home.startFailed}</p>}
          </div>
        )}

        <div role="alert" className="mt-6 space-y-1 text-[15px] empty:hidden">
          {upload.failed && <p>{copy.home.uploadFailed}</p>}
          {upload.skipped.map((name, i) => <p key={i} className="[overflow-wrap:anywhere]">{copy.home.badFile(name)}</p>)}
        </div>

        <ol className={`mt-10 grid gap-4 ${slides.length ? "grid-cols-[repeat(auto-fill,minmax(min(100%,13.5rem),1fr))]" : "max-w-2xl"}`}>
          {slides.map((s) => <SlideTile key={s.id} slide={s} />)}
          <li>
            <label className={`flex aspect-video cursor-pointer flex-col justify-center gap-1.5 rounded-md border-2 border-dashed p-5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${dragging ? "border-ink bg-you/30" : "border-ink-dim/40 hover:border-ink-dim"} ${slides.length ? "" : "p-10"}`}>
              <span className={`font-semibold ${slides.length ? "text-[15px]" : "text-2xl"}`}>{upload.busy ? copy.home.uploading : copy.home.addSlides}</span>
              <span className={`text-ink-dim ${slides.length ? "text-[13px] leading-snug" : "max-w-md text-base"}`}>{copy.home.dropHint}</span>
              <input type="file" multiple accept=".pptx,.html,.htm" disabled={upload.busy} className="sr-only"
                onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void add(files); }} />
            </label>
          </li>
        </ol>
      </main>
    </div>
  );
}

/** How far the line under a slide has come. */
const PROGRESS = { pending: "w-0", extracting: "w-1/3", digesting: "w-3/4", ready: "w-full", failed: "w-0" } as const;

function SlideTile({ slide: { order, title, status } }: { slide: SlideItem }) {
  const solid = status === "ready";
  return (
    <li className={`relative flex aspect-video flex-col justify-between overflow-hidden rounded-md border p-4 transition-colors duration-500 ${
      solid ? "border-line bg-card" : status === "failed" ? "border-failed bg-failed/15" : status === "pending" ? "border-dashed border-ink-dim/40 text-ink-dim" : "border-line bg-card/60"}`}>
      <span className="line-clamp-3 text-[15px] leading-snug font-medium [overflow-wrap:anywhere]">{title}</span>
      <span className="flex items-baseline justify-between gap-3 text-[13px] text-ink-dim">
        <span>{solid ? <span className="sr-only">{copy.home.status.ready}</span> : copy.home.status[status]}</span>
        <span>{order}</span>
      </span>
      {!solid && status !== "failed" && <span aria-hidden className={`absolute bottom-0 left-0 h-1 bg-slide transition-[width] duration-700 ${PROGRESS[status]}`} />}
    </li>
  );
}
