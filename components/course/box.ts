// What is in an import box: files or a text, the name they typed for it, and what came of sending it. Pure; useImport.ts does the rest.
import { copy } from "@/lib/copy";
import { linkIn } from "@/lib/ingest/link";
import { TEXT_LIMITS } from "@/lib/roadmap/source";
import type { Picked } from "./picked";

type Of = "files" | "text";
export interface Box {
  picked: Picked;
  text: string;
  /** Which of the two they are looking at. The other one stays as it was. */
  pasting: boolean;
  /** The names they typed. null: they haven't touched it, so slides are called after their file and a document after what it says. */
  names: Record<Of, string | null>;
  /** none: they gave us files, and we can read none of them. */
  state: "idle" | "sending" | "failed" | "none";
  /** Why it failed, for them to read. */
  error: string | null;
}
export const EMPTY: Box = { picked: { document: null, slides: [], left: [], aside: [] }, text: "", pasting: false, names: { files: null, text: null }, state: "idle", error: null };

export type Does =
  | { does: "chose"; picked: Picked }
  | { does: "wrote" | "pasted"; text: string }
  | { does: "named"; name: string }
  | { does: "failed"; error: string }
  | { does: "toText" | "toFiles" | "sent" };

export const filesOf = ({ document, slides }: Picked): File[] => (document ? [document] : slides);

/** "week-3_vanishing gradients.pptx" → "Week 3 vanishing gradients" */
export function nameFrom(file: string) {
  const base = file.replace(/\.[^.]+$/, "").replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  return (base.charAt(0).toUpperCase() + base.slice(1)).slice(0, 120);
}

export function box(b: Box, now: Does): Box {
  // It's on its way as it is.
  if (b.state === "sending" && now.does !== "failed") return b;
  /** Whatever they change, what was said about it before isn't true any more. */
  const fresh = { ...b, state: "idle" as const, error: null };
  const [had] = filesOf(b.picked), wrote = b.text.trim() !== "";
  switch (now.does) {
    case "chose": {
      const [first] = filesOf(now.picked);
      // None of them is for us: what they had in the box stays.
      if (!first) return { ...b, state: "none", error: null };
      // A name goes with what it was typed for. The same file in another form keeps it, and so does the first thing they give us when they named it before.
      const keeps = had ? nameFrom(had.name) === nameFrom(first.name) : !wrote;
      const names = had ? { ...b.names, files: keeps ? b.names.files : null } : keeps ? { files: b.names.text, text: null } : b.names;
      return { ...fresh, picked: now.picked, pasting: false, names };
    }
    case "wrote": return { ...fresh, text: now.text };
    case "pasted": return { ...fresh, text: now.text, pasting: true, names: { ...b.names, text: wrote ? null : b.names.text } };
    case "toText": return { ...fresh, pasting: true };
    case "toFiles": return { ...fresh, pasting: false };
    case "named": return { ...b, names: { ...b.names, [b.pasting ? "text" : "files"]: now.name } };
    case "sent": return { ...fresh, state: "sending" };
    case "failed": return { ...b, state: "failed", error: now.error };
  }
}

/** The name in the field. "": none, and one is picked from what the document says. */
export const nameOf = ({ pasting, picked, names }: Box): string =>
  (pasting ? names.text : names.files) ?? (pasting || !picked.slides.length ? "" : nameFrom(picked.slides[0].name));

/** `fits`: a course can be made from the text. `line`: under it, how long it is or what is in the way. */
export function measured(text: string): { fits: boolean; tooLong: boolean; line: string } {
  const { min, max } = TEXT_LIMITS, n = text.trim().length, isLink = linkIn(text) !== null;
  const tooLong = !isLink && n > max;
  const line = isLink ? copy.importer.isLink : tooLong ? copy.documents.tooLong(max) : n && n < min ? copy.importer.short(n, min) : copy.importer.count(n, max);
  return { fits: isLink || (n >= min && !tooLong), tooLong, line };
}
