"use client";
// What an import box does, without its looks: files (dropped, pasted or chosen), or a pasted text or link, a name if they
// want to give one, and one step that makes the course and sends them. The box on /courses and the one on the About page both
// use it. Which files are slides and which are something to read is in ./picked.ts.
import { useRouter } from "next/navigation";
import { useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from "react";
import { sendCourseFiles, sendDocument } from "@/lib/client/uploads";
import { linkIn } from "@/lib/ingest/link";
import { TEXT_LIMITS } from "@/lib/roadmap/source";
import type { Course } from "@/lib/types";
import { isOurs, pick, type Picked } from "./picked";
import { api } from "./ui";

/** The course page shows these once it opens: files the server couldn't read. */
export const skippedKey = (courseId: string) => `learnease:skipped:${courseId}`;

/** "week-3_vanishing gradients.pptx" → "Week 3 vanishing gradients" */
export function nameFrom(file: string) {
  const base = file.replace(/\.[^.]+$/, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, 120);
}

/** A course from the student's own material: the course page then shows it being planned. `title`: "" when they gave none. */
async function startDocument(from: { file: File } | { text: string }, title: string): Promise<{ courseId?: string; error?: string }> {
  const res = "file" in from
    ? await sendDocument(from.file, title)
    : await fetch("/api/maps/document", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...from, ...(title && { title }) }) });
  const answer = (await res.json().catch(() => null)) as { courseId?: string; error?: string } | null;
  return res.ok && answer?.courseId ? { courseId: answer.courseId } : { error: answer?.error };
}

const NOTHING: Picked = { document: null, slides: [], left: [], aside: [] };

export function useImport() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState(NOTHING);
  /** The name as they typed it. null: they haven't touched it, so slides are called after their file and a document after what it says. */
  const [typed, setName] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "failed" | "none">("idle");
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const { document, slides, left, aside } = picked;
  const files = document ? [document] : slides;
  const sending = state === "sending";
  const name = typed ?? (pasting || document || !slides.length ? "" : nameFrom(slides[0].name));
  const length = text.trim().length;
  const link = linkIn(text) !== null;
  /** Something to teach from, and no more than a course can take. */
  const textFits = link || (length >= TEXT_LIMITS.min && length <= TEXT_LIMITS.max);

  // Looking into a file takes a moment, and only what they chose last counts.
  const turn = useRef(0);
  const choose = async (list: File[]) => {
    if (!list.length || sending) return;
    const mine = ++turn.current;
    const now = await pick(list);
    if (mine !== turn.current) return;
    setError(null);
    // None of them is for us: what they had in the box stays.
    if (!now.document && !now.slides.length) return setState("none");
    setPicked(now);
    setPasting(false);
    setState("idle");
  };
  const paste = (words?: string) => {
    turn.current++;
    if (words) setText(words);
    setPasting(true);
    setError(null);
    setState("idle");
  };

  const failed = (message?: string) => {
    setError(message ?? null);
    setState("failed");
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    if (sending || (pasting ? !textFits : !files.length || (!document && !title))) return;
    setState("sending");
    if (pasting || document) {
      const made = await startDocument(pasting ? { text } : { file: document! }, title).catch(() => ({ error: undefined, courseId: undefined }));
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

  /** A field takes what is dropped or pasted into it by itself, unless it's a file. */
  const inField = (e: { target: EventTarget }) => (e.target as Element).matches("textarea, input:not([type=file])");
  const has = (e: DragEvent, ...types: string[]) => types.some((t) => e.dataTransfer.types.includes(t));
  const takes = (e: DragEvent) => !sending && (has(e, "Files") || (!inField(e) && has(e, "text/uri-list", "text/plain")));
  const give = {
    onDragOver: (e: DragEvent) => { if (takes(e)) { e.preventDefault(); setOver(true); } },
    // Moving from the box onto something inside it isn't leaving it.
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); },
    onDrop: (e: DragEvent) => {
      setOver(false);
      if (!takes(e)) return;
      e.preventDefault();
      if (has(e, "Files")) return void choose([...e.dataTransfer.files]);
      const words = (e.dataTransfer.getData("text/uri-list").split(/\r?\n/).find((l) => l && !l.startsWith("#")) ?? e.dataTransfer.getData("text/plain")).trim();
      if (words) paste(words);
    },
    onPaste: (e: ClipboardEvent) => {
      if (sending) return;
      // What is copied in Word comes with a picture of itself, so a file only counts when it's one of ours, or when there is no text.
      const given = [...e.clipboardData.files], words = e.clipboardData.getData("text/plain").trim();
      if (given.length && (!words || given.some(isOurs))) { e.preventDefault(); return void choose(given); }
      if (inField(e) || !words) return;
      e.preventDefault();
      paste(words);
    },
  };
  return {
    input, files, left, aside, name, setName, pasting, text, setText, state, error, over, sending, length, link, textFits, give, create, choose,
    /** The slides are written from it, so it takes no name from its file: they can give one, or leave that to us. */
    written: pasting || !!document,
    startPasting: () => paste(),
    stopPasting: () => { setPasting(false); setError(null); setState("idle"); },
  };
}
