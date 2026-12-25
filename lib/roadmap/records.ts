// What the course-map pipeline keeps in the database (lib/db/schema.ts: maps, map_units). The pages never see these:
// lib/roadmap/store.ts turns them into the shapes of lib/roadmap/types.ts.
import type { TemplateName } from "../types";

/** What the student asked for, read by the model: the first step of planning. */
export interface MapBrief {
  /** The course's title, up to 60 characters. */
  title: string;
  /** Who it's for, in a few words, such as "children of about 9" or "first-year computer science students". */
  audience: string;
  /** Code of the language to write in, such as "en" or "de". */
  language: string;
  /** What to look up, one to three searches for an encyclopaedia, in that language. */
  searches: string[];
  /** What they typed says that somebody may be in danger. No course is planned, the rest is empty, and they read ./help.ts. */
  danger?: true;
}

/** One article the plan and the slides are written from. */
export interface Article {
  title: string;
  url: string;
  /** Plain text, cut to fit. */
  text: string;
}

/** One slide of a unit, as planned. */
export interface Section {
  title: string;
  /** What the slide gets across, for whoever writes it: up to 40 words. */
  point: string;
  /** The kit template it is best told with. */
  template: TemplateName;
}

export interface Progress {
  /** 0..1 */
  done: number;
  note: string;
}

/**
 * planned: not started. making: its slides are being written. importing: they are being handed to the import.
 * imported: all are in the course, and their own status says whether they're ready. failed: see `error`.
 */
export type UnitPhase = "planned" | "making" | "importing" | "imported" | "failed";
export type MapPhase = "planning" | "ready" | "failed";
