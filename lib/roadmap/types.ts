// What the home page's search and the course pages share with the course-map pipeline (docs/design/course-maps.md).
// The pipeline (lib/roadmap/*, the API routes below) fills these in; the pages read them. Change them only together.
//
//   GET  /api/search?q=…                → SearchResult
//   POST /api/maps { topic } | { catalog } → 201 { courseId } | 429 NotToday | 400 ApiError
//   GET  /api/courses/:id/map            → CourseMap | 404 (a course without a map, such as imported slides)
//   POST /api/courses/:id/units/:n       → 202 | 429 NotToday | 409 ApiError (not the next unit)
//   GET  /api/slides/:id/still           → image/webp, a picture of the slide (made on first request, then kept) | 404

import type { Reading } from "../passages/reading";
import type { GivenAs } from "./source";

/** One result of the search on the home page. */
export interface SearchHit {
  /** catalog: an entry of lib/catalog.ts. course: a course in this app (imported, added from the catalog, or made from a course map). */
  kind: "catalog" | "course";
  /** The catalog slug, or the course id. */
  id: string;
  title: string;
  /** One or two sentences on what it covers. */
  about: string;
  subject: string | null;
  /** How many slides it has now. 0 for a plan without slides. */
  slides: number;
  /** 0..1: how close it is to what was typed. */
  score: number;
  /** Where it opens. */
  href: string;
}

export interface SearchResult {
  query: string;
  hits: SearchHit[];
  /** At least one hit is a good match. When none is, the page leads with making a course map from what was typed. */
  close: boolean;
}

export type UnitStatus = "planned" | "making" | "ready" | "failed";

/** One unit of a course map: a short deck of its own, made one at a time. */
export interface Unit {
  /** 1-based, in order. */
  n: number;
  title: string;
  /** One or two sentences: what the student can do after it. */
  about: string;
  /** What its slides cover, in order. */
  sections: string[];
  status: UnitStatus;
  /** A planned unit that can't be made yet: when it can (ms since the epoch). null when it can be made now, or is made. */
  opensAt: number | null;
  /** The course's slides that belong to this unit, in order. Empty until it's made. */
  slideIds: string[];
  /** While it's being made: how far along (0..1) and a few words on what is happening now. */
  progress?: { done: number; note: string };
  /** Why it failed, for the student. */
  error?: string;
}

/** What a lesson knows of the course's units: which one its slides are in, and what comes after it. */
export type UnitInLesson = Pick<Unit, "n" | "title" | "status" | "opensAt" | "slideIds">;

/** A course made from a topic: its plan in units, the material it was planned from, and which units exist. */
export interface CourseMap {
  courseId: string;
  /** What the student asked for, in their own words. */
  topic: string;
  /** The code of the language it is written in, such as "de", once that is known. */
  language?: string;
  /** planning: the units aren't written yet. */
  status: "planning" | "ready" | "failed";
  units: Unit[];
  /** The material it was planned from. `url` is "" for the student's own material. */
  sources: { title: string; url: string }[];
  /** Made from the student's own material, not a topic they typed, and how they gave it. `topic` is the file's name, or the link. */
  from?: GivenAs;
  /** How much of that material was read, and what wasn't. Once it is planned: until then its pages are still being read. */
  reading?: Reading;
  createdAt: number;
  /** While planning: how far along (0..1) and a few words on what is happening now. */
  progress?: { done: number; note: string };
  error?: string;
}

/** The answer when a new course map or unit can't be made today. */
export interface NotToday {
  error: string;
  /** When it can (ms since the epoch). */
  opensAt: number;
}
