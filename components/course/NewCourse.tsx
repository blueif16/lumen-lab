"use client";
// Importing slides: files first, then a name already filled in from the first file. One step makes the course and uploads them.
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { copy } from "@/lib/copy";
import type { Course } from "@/lib/types";
import { api, BoardButton } from "./ui";

const SLIDES = /\.(pptx|html?)$/i;
/** The course page shows these once it opens: files the server couldn't read. */
export const skippedKey = (courseId: string) => `learnease:skipped:${courseId}`;

/** "week-3_vanishing gradients.pptx" → "Week 3 vanishing gradients" */
export function nameFrom(file: string) {
  const base = file.replace(/\.[^.]+$/, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, 120);
}

export function NewCourse({ id }: { id?: string }) {
  const router = useRouter();
  const nameId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [left, setLeft] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed" | "none">("idle");
  const [over, setOver] = useState(false);

  const choose = (list: File[]) => {
    if (!list.length) return;
    // A drop gives files in any order. "Lecture 2" belongs before "Lecture 10".
    const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const good = sorted.filter((f) => SLIDES.test(f.name));
    setLeft(sorted.filter((f) => !SLIDES.test(f.name)).map((f) => f.name));
    setFiles(good);
    setState(good.length ? "idle" : "none");
    if (good.length) setName(nameFrom(good[0].name));
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    if (!title || !files.length || state === "sending") return;
    setState("sending");
    try {
      const course = await api<Course>("/api/courses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });
      const form = new FormData();
      for (const f of files) form.append("files", f);
      const res = await fetch(`/api/courses/${course.id}/uploads`, { method: "POST", body: form });
      const body = (await res.json().catch(() => null)) as { skipped?: string[] } | null;
      if (body?.skipped?.length) sessionStorage.setItem(skippedKey(course.id), JSON.stringify(body.skipped));
      // The course exists either way. Its page says what happened to each file and takes them again.
      router.push(`/courses/${course.id}`);
    } catch {
      setState("failed");
    }
  };

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const drop = {
    onDragOver: (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); setOver(false); choose([...e.dataTransfer.files]); },
  };
  const picker = (
    <input ref={input} type="file" multiple accept=".pptx,.html,.htm" className="sr-only" disabled={state === "sending"}
      onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; choose(list); }} />
  );

  return (
    <section id={id} data-tour="import" aria-labelledby={`${nameId}-h`} className="scroll-mt-24 rounded-[14px] border-2 border-ink bg-card p-5 sm:p-6">
      <h2 id={`${nameId}-h`} className="text-xl font-semibold">{copy.importer.heading}</h2>
      {files.length === 0 ? (
        <label {...drop} className={`mt-4 flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-6 py-8 text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${over ? "border-ink bg-you/30" : "hatch border-ink/35 hover:border-ink"}`}>
          <FileIcons />
          <span className="mt-2 max-w-md text-lg font-semibold text-balance">{over ? copy.importer.dropNow : copy.importer.choose}</span>
          <span className="max-w-md text-[15px] text-ink-dim">{copy.importer.hint}</span>
          {picker}
        </label>
      ) : (
        <form onSubmit={create} className="mt-4" {...drop}>
          <ul className="flex flex-wrap gap-2">
            {files.map((f, i) => (
              <li key={i} className="flex max-w-full items-center gap-2 rounded-md border-[1.5px] border-ink/20 bg-soft py-1.5 pr-3 pl-2 text-[15px]">
                <span aria-hidden className="rounded bg-ink px-1.5 py-0.5 text-[11px] font-semibold uppercase text-card">{f.name.split(".").pop()}</span>
                <span className="truncate">{f.name}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="min-w-60 flex-1">
              <span className="text-[15px] font-medium">{copy.importer.name}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoComplete="off"
                className="mt-1.5 h-11 w-full rounded-md border-[1.5px] border-ink/25 bg-card px-4 text-base text-ink focus:border-ink" />
            </label>
            <BoardButton type="submit" disabled={state === "sending" || !name.trim()}>{state === "sending" ? copy.importer.sending : copy.importer.create}</BoardButton>
          </div>
          <button type="button" disabled={state === "sending"} onClick={() => input.current?.click()} className="mt-3 cursor-pointer text-[15px] text-ink-dim underline-offset-4 hover:text-ink hover:underline">
            {copy.importer.other}
          </button>
          {picker}
        </form>
      )}
      <div role="alert" className="mt-3 space-y-1 text-[15px] empty:hidden">
        {state === "none" && <p>{copy.importer.noneLeft}</p>}
        {state !== "none" && left.length > 0 && <p className="[overflow-wrap:anywhere]">{copy.importer.skipped(left.join(", "))}</p>}
        {state === "failed" && <p>{copy.home.uploadFailed}</p>}
      </div>
    </section>
  );
}

/** Two file shapes, one for each kind of file it takes. */
function FileIcons() {
  const file = (label: string, tilt: string) => (
    <span className={`relative grid h-16 w-13 place-items-end rounded-[6px] border-2 border-ink bg-card p-1.5 ${tilt}`}>
      <span className="absolute top-2.5 left-2 h-1 w-6 rounded-full bg-ink/20" />
      <span className="absolute top-5 left-2 h-1 w-4 rounded-full bg-ink/20" />
      <span className="rounded bg-ink px-1 py-px text-[10px] font-semibold text-card">{label}</span>
    </span>
  );
  return <span aria-hidden className="flex items-end gap-1">{file("PPTX", "-rotate-6")}{file("HTML", "rotate-3")}</span>;
}
