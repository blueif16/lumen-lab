// How far a student is in a course: which slides' lessons they finished, which they opened, and where they were last.
// Read from the course's sessions, `places` (one row per slide and session; `done` once its lesson was finished) and the
// trail (append-only, so its last row is the last thing they did). Shown on cards, the course page and search results.
// Looking isn't studying: what the tour opened counts only once they finished a slide in it (docs/design/tour.md).
import { and, asc, inArray } from "drizzle-orm";
import { ownedBy, visibleTo, type OwnerId } from "./account/owner";
import { db, nodes, places, sessions, slides, trail } from "./db";
import { dueIn } from "./recall/store";

export interface CourseProgress {
  /** The teacher's slides. */
  total: number;
  /** Slides whose lesson they finished, in any session, in the course's order. */
  done: string[];
  /** Slides they opened and didn't finish. */
  started: string[];
  /** The slide they were on last, and the session it was in. */
  at: { slideId: string; sessionId: string } | null;
  /** When they last studied the course (ms since the epoch). */
  lastAt: number | null;
  /** Questions from earlier that wait for them today (lib/recall). Missing: none. */
  due?: number;
}

export interface ProgressInput {
  /** The course's slides, in order. */
  slideIds: string[];
  /** `tour`: made by the tour, not by "Start studying". */
  sessions: { id: string; createdAt: number; tour?: boolean }[];
  nodes: { id: string; sessionId: string; parentId: string | null; kind: "trunk" | "branch"; slideId: string | null }[];
  places: { sessionId: string; nodeId: string; done: boolean }[];
  /** In the order written (by id). `at`: when, for the events that carry it. */
  trail: { id: number; sessionId: string; nodeId: string; at: number | null }[];
}

export const NONE: CourseProgress = { total: 0, done: [], started: [], at: null, lastAt: null };

/**
 * What counts is what they studied. Opening the tour isn't studying: its session counts once they finished a slide in it. And
 * the place to go on from is never the tour's while there is a session of their own, however long ago that was.
 */
export function progressFrom(all: ProgressInput): CourseProgress {
  const isTour = new Set(all.sessions.filter((s) => s.tour).map((s) => s.id));
  const finishedIn = new Set(all.places.filter((p) => p.done).map((p) => p.sessionId));
  const counts = ({ sessionId }: { sessionId: string }) => !isTour.has(sessionId) || finishedIn.has(sessionId);
  const input = { ...all, places: all.places.filter(counts), trail: all.trail.filter(counts) };
  const byId = new Map(input.nodes.map((n) => [n.id, n]));
  // A slide he made for them belongs to the teacher's slide it grew from.
  const slideOf = (nodeId: string): string | null => {
    let n = byId.get(nodeId);
    for (let hops = 0; n && hops < 50; hops++) {
      if (n.kind === "trunk") return n.slideId;
      n = n.parentId ? byId.get(n.parentId) : undefined;
    }
    return null;
  };
  const own = new Set(input.slideIds);
  const done = new Set<string>(), opened = new Set<string>();
  for (const p of input.places) {
    const n = byId.get(p.nodeId);
    if (!n || n.kind !== "trunk" || !n.slideId || !own.has(n.slideId)) continue;
    if (p.done) done.add(n.slideId);
    else opened.add(n.slideId);
  }
  let at: CourseProgress["at"] = null, lastAt: number | null = null;
  const inTour = (e: { sessionId: string }) => Number(isTour.has(e.sessionId));
  for (const e of [...input.trail].sort((a, b) => inTour(b) - inTour(a) || a.id - b.id)) {
    const slideId = slideOf(e.nodeId);
    if (!slideId || !own.has(slideId)) continue;
    at = { slideId, sessionId: e.sessionId };
    lastAt = e.at ?? lastAt;
    opened.add(slideId);
  }
  if (lastAt === null && at) lastAt = input.sessions.find((s) => s.id === at!.sessionId)?.createdAt ?? null;
  return {
    total: input.slideIds.length,
    done: input.slideIds.filter((id) => done.has(id)),
    started: input.slideIds.filter((id) => opened.has(id) && !done.has(id)),
    at,
    lastAt,
  };
}

/** Progress for each of these courses, read in a few queries. */
/** Only `who`'s own study sessions count (and the install's own, from before accounts: lib/account; `ownedBy` leaves those out). */
export async function progressOfAll(courseIds: string[], who: OwnerId = null, whose: typeof visibleTo = visibleTo): Promise<Record<string, CourseProgress>> {
  if (!courseIds.length) return {};
  const waiting = dueIn(courseIds, who, whose);
  waiting.catch(() => {}); // whoever waits for it below hears of it
  const allSlides = await db.select({ id: slides.id, courseId: slides.courseId, order: slides.order }).from(slides).where(inArray(slides.courseId, courseIds));
  const allSessions = await db.select({ id: sessions.id, courseId: sessions.courseId, createdAt: sessions.createdAt, tour: sessions.tour }).from(sessions).where(and(inArray(sessions.courseId, courseIds), whose(sessions.ownerId, who)));
  const sessionIds = allSessions.map((s) => s.id);
  const allNodes = sessionIds.length
    ? await db.select({ id: nodes.id, sessionId: nodes.sessionId, parentId: nodes.parentId, kind: nodes.kind, slideId: nodes.slideId }).from(nodes).where(inArray(nodes.sessionId, sessionIds))
    : [];
  const allPlaces = sessionIds.length ? await db.select({ sessionId: places.sessionId, nodeId: places.nodeId, done: places.done }).from(places).where(inArray(places.sessionId, sessionIds)) : [];
  const allTrail = sessionIds.length ? await db.select({ id: trail.id, sessionId: trail.sessionId, nodeId: trail.nodeId, event: trail.event }).from(trail).where(inArray(trail.sessionId, sessionIds)).orderBy(asc(trail.id)) : [];
  const out: Record<string, CourseProgress> = {};
  for (const courseId of courseIds) {
    const mine = new Set(allSessions.filter((s) => s.courseId === courseId).map((s) => s.id));
    out[courseId] = progressFrom({
      slideIds: allSlides.filter((s) => s.courseId === courseId).sort((a, b) => a.order - b.order).map((s) => s.id),
      sessions: allSessions.filter((s) => mine.has(s.id)),
      nodes: allNodes.filter((n) => mine.has(n.sessionId)),
      places: allPlaces.filter((p) => mine.has(p.sessionId)),
      trail: allTrail.filter((e) => mine.has(e.sessionId)).map((e) => ({ id: e.id, sessionId: e.sessionId, nodeId: e.nodeId, at: "at" in e.event ? e.event.at : null })),
    });
  }
  for (const [courseId, due] of Object.entries(await waiting)) out[courseId].due = due;
  return out;
}

export const progressOf = async (courseId: string, who: OwnerId = null, whose = visibleTo): Promise<CourseProgress> => (await progressOfAll([courseId], who, whose))[courseId] ?? NONE;

/** Whose lessons count in a course. A library course is one course for everyone, so in it only their own do: a lesson without
 *  an owner, from before accounts, would be every new visitor's to go on with. */
export const whoseIn = (course: { catalog: string | null }) => (course.catalog ? ownedBy : visibleTo);

/** The same for each of these courses, by its id. */
export async function progressIn(list: { id: string; catalog: string | null }[], who: OwnerId): Promise<Record<string, CourseProgress>> {
  const of = (whose: typeof visibleTo) => progressOfAll(list.filter((c) => whoseIn(c) === whose).map((c) => c.id), who, whose);
  return Object.assign({}, ...await Promise.all([of(ownedBy), of(visibleTo)]));
}
