"use client";
// What an import box does, without its looks: files (dropped or chosen) or pasted text, a name filled in from the first file,
// and one step that makes the course and sends them. The box on /courses and the one on the About page both use it.
// A PDF, or text pasted here, becomes a course whose slides are written for it (POST /api/maps/document, lib/roadmap/document.ts).
import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { sendCourseFiles, sendPdf } from "@/lib/client/uploads";
import { TEXT_LIMITS } from "@/lib/roadmap/source";
import type { Course } from "@/lib/types";
import { api } from "./ui";

const SLIDES = /\.(pptx|html?|pdf)$/i;
const isPdf = (f: File) => /\.pdf$/i.test(f.name);
/** The course page shows these once it opens: files the server couldn't read. */
export const skippedKey = (courseId: string) => `learnease:skipped:${courseId}`;

/** "week-3_vanishing gradients.pptx" → "Week 3 vanishing gradients" */
export function nameFrom(file: string) {
  const base = file.replace(/\.[^.]+$/, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, 120);
}

/** A course from the student's own material: the course page then shows it being planned. */
async function startDocument(body: { file: File; title: string } | { text: string; title?: string }): Promise<{ courseId?: string; error?: string }> {
  const res = "file" in body
    ? await sendPdf(body.file, body.title)
    : await fetch("/api/maps/document", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const answer = (await res.json().catch(() => null)) as { courseId?: string; error?: string } | null;
  return res.ok && answer?.courseId ? { courseId: answer.courseId } : { error: answer?.error };
}

export function useImport() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [left, setLeft] = useState<string[]>([]);
  /** Slide files left out because a PDF makes a course of its own. */
  const [aside, setAside] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed" | "none">("idle");
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const pdf = files.length === 1 && isPdf(files[0]);

  const choose = (list: File[]) => {
    if (!list.length) return;
    // A drop gives files in any order. "Lecture 2" belongs before "Lecture 10".
    const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const good = sorted.filter((f) => SLIDES.test(f.name));
    const first = good.find(isPdf);
    setLeft(sorted.filter((f) => !SLIDES.test(f.name)).map((f) => f.name));
    setAside(first ? good.filter((f) => f !== first).map((f) => f.name) : []);
    setFiles(first ? [first] : good);
    setPasting(false);
    setError(null);
    setState(good.length ? "idle" : "none");
    if (good.length) setName(nameFrom((first ?? good[0]).name));
  };

  const failed = (message?: string) => {
    setError(message ?? null);
    setState("failed");
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    if (state === "sending") return;
    if (pasting) {
      if (text.trim().length < TEXT_LIMITS.min || text.trim().length > TEXT_LIMITS.max) return;
      setState("sending");
      const made = await startDocument({ text, ...(title && { title }) }).catch(() => ({ error: undefined, courseId: undefined }));
      return made.courseId ? router.push(`/courses/${made.courseId}`) : failed(made.error);
    }
    if (!title || !files.length) return;
    setState("sending");
    if (pdf) {
      const made = await startDocument({ file: files[0], title }).catch(() => ({ error: undefined, courseId: undefined }));
      return made.courseId ? router.push(`/courses/${made.courseId}`) : failed(made.error);
    }
    try {
      const course = await api<Course>("/api/courses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });
      const res = await sendCourseFiles(course.id, files);
      const body = (await res.json().catch(() => null)) as { skipped?: string[] } | null;
      if (body?.skipped?.length) sessionStorage.setItem(skippedKey(course.id), JSON.stringify(body.skipped));
      // The course exists either way. Its page says what happened to each file and takes them again.
      router.push(`/courses/${course.id}`);
    } catch {
      failed();
    }
  };

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const drop = {
    onDragOver: (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } },
    // Moving from the box onto something inside it isn't leaving it.
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); },
    onDrop: (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); setOver(false); choose([...e.dataTransfer.files]); },
  };
  const length = text.trim().length;
  const sending = state === "sending";
  return {
    input, files, left, aside, name, setName, pasting, text, setText, state, error, over, pdf, sending, length, drop, create, choose,
    /** Pasted text is long enough to teach from, and no longer than a course can take. */
    textFits: length >= TEXT_LIMITS.min && length <= TEXT_LIMITS.max,
    startPasting: () => { setPasting(true); setName(""); setError(null); setState("idle"); },
    stopPasting: () => { setPasting(false); setError(null); setState("idle"); },
  };
}
