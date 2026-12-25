"use client";
// What an import box does, without its looks: files (dropped, pasted or chosen), or a pasted text or link, a name if they
// want to give one, and one step that makes the course and sends them. The box on /courses and the one on the About page both
// use it. What is in it, and how that changes, is in ./box.ts; which files are slides and which are something to read in ./picked.ts.
import { useRouter } from "next/navigation";
import { useReducer, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from "react";
import { sendDocument } from "@/lib/client/uploads";
import { copy } from "@/lib/copy";
import type { Course } from "@/lib/types";
import { box, EMPTY, filesOf, measured, nameOf } from "./box";
import { isOurs, pick, skippedKey } from "./picked";
import { api, putSlides, Refused, whyNot } from "./ui";

/** A course from the student's own material, by its id: its page then shows it being planned. `title`: "" when they gave none. */
async function startDocument(from: { file: File } | { text: string }, title: string): Promise<string> {
  const res = "file" in from
    ? await sendDocument(from.file, title)
    : await fetch("/api/maps/document", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...from, ...(title && { title }) }) });
  const answer = (await res.json().catch(() => null)) as { courseId?: string; error?: string } | null;
  if (!res.ok || !answer?.courseId) throw new Refused(res.status, answer?.error ?? null);
  return answer.courseId;
}

export function useImport() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [now, tell] = useReducer(box, EMPTY);
  const [over, setOver] = useState(false);
  const { picked: { document, left, aside }, text, pasting, state, error } = now;
  const files = filesOf(now.picked), name = nameOf(now), { fits, tooLong, line } = measured(text);
  const sending = state === "sending";
  /** The slides are written from it, so it takes no name from its file: they can give one, or leave that to us. */
  const written = pasting || !!document;
  const ready = pasting ? fits : files.length > 0 && (written || !!name.trim());

  // Looking into a file takes a moment, and only what they chose last counts.
  const turn = useRef(0);
  const choose = async (list: File[]) => {
    if (!list.length || sending) return;
    const mine = ++turn.current;
    const picked = await pick(list);
    if (mine === turn.current) tell({ does: "chose", picked });
  };
  const paste = (words: string) => { turn.current++; tell({ does: "pasted", text: words }); };

  /** The course for their slides. When the files didn't get there after it was made, the next try goes into the same one. */
  const made = useRef<Course | null>(null);
  const courseCalled = async (title: string): Promise<string> => {
    const before = made.current;
    if (before?.title !== title)
      made.current = await api<Course>(before ? `/api/courses/${before.id}` : "/api/courses", { method: before ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) });
    return made.current!.id;
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    if (sending || !ready) return;
    tell({ does: "sent" });
    try {
      if (pasting || document) return router.push(`/courses/${await startDocument(pasting ? { text } : { file: document! }, title)}`);
      const id = await courseCalled(title);
      // Its page says which files couldn't be read, and takes them again.
      const skipped = await putSlides(id, files);
      if (skipped.length) sessionStorage.setItem(skippedKey(id), JSON.stringify(skipped));
      router.push(`/courses/${id}`);
    } catch (e) {
      // It was deleted in the meantime.
      if (e instanceof Refused && e.status === 404) made.current = null;
      // Of a text nothing was uploaded in their eyes.
      tell({ does: "failed", error: whyNot(e, pasting ? copy.importer.failed : copy.home.uploadFailed) });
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
    input, files, left, aside, name, pasting, text, state, error, over, sending, written, ready, give, create, choose,
    /** Under a text. */
    line, tooLong,
    setName: (name: string) => tell({ does: "named", name }), setText: (text: string) => tell({ does: "wrote", text }),
    startPasting: () => { turn.current++; tell({ does: "toText" }); }, stopPasting: () => tell({ does: "toFiles" }),
  };
}
