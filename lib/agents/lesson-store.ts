// Lessons, places and the trail in SQLite. Every version of a lesson stays, so an older script can still be read next to what
// the student did with it.
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db, lessons, places, trail } from "../db";
import type { Lesson, LessonPlace, TrailEvent, TrailRequest } from "../types";

const toLesson = ({ id, nodeId, version, status, steps, aside }: typeof lessons.$inferSelect): Lesson =>
  ({ id, nodeId, ...(aside && { aside }), version, status, steps });

/** The newest version of this slide's own lesson. */
export function currentLesson(nodeId: string): Lesson | null {
  const row = db.select().from(lessons).where(and(eq(lessons.nodeId, nodeId), isNull(lessons.aside))).orderBy(desc(sql`rowid`)).limit(1).get();
  return row ? toLesson(row) : null;
}

/** Each slide's own lesson, and every aside. */
export function currentLessons(sessionId: string): Lesson[] {
  const rows = db.select().from(lessons).where(eq(lessons.sessionId, sessionId)).orderBy(asc(sql`rowid`)).all();
  return [...new Map(rows.map((r) => [r.aside ? r.id : r.nodeId, toLesson(r)])).values()];
}

/** `cause`: the question that changed it, or the game that was played. */
export function saveLesson(sessionId: string, { id, nodeId, version, status, steps, aside }: Lesson, cause: string | null = null) {
  db.insert(lessons).values({ id, version, sessionId, nodeId, status, steps, aside, eventId: cause, createdAt: Date.now() })
    .onConflictDoUpdate({ target: [lessons.id, lessons.version], set: { status, steps } }).run();
}

/** Whether any version of this lesson came from `cause`. */
export const changedBy = (lessonId: string, cause: string): boolean =>
  !!db.select({ v: lessons.version }).from(lessons).where(and(eq(lessons.id, lessonId), eq(lessons.eventId, cause))).get();

/** Numbers for new steps. One that was ever used in this lesson, in any version, is never used again. */
export function stepIds(lessonId: string, aside = false): () => string {
  const prefix = aside ? `${lessonId}.` : "s";
  const used = db.select({ steps: lessons.steps }).from(lessons).where(eq(lessons.id, lessonId)).all()
    .flatMap((v) => v.steps.map((s) => Number(s.id.match(/\d+$/)?.[0] ?? 0)));
  let last = Math.max(0, ...used);
  return () => `${prefix}${++last}`;
}

/* ---------- where the student is, and what they did ---------- */

export const placesIn = (sessionId: string): LessonPlace[] =>
  db.select({ nodeId: places.nodeId, lessonId: places.lessonId, stepId: places.stepId, done: places.done }).from(places)
    .where(eq(places.sessionId, sessionId)).all();

/**
 * The page sends this again until it gets through, so what is here already isn't written twice. Rows about a slide that isn't
 * in this session are left out instead of refused: one bad row would hold back everything after it for good.
 */
export function recordTrail(sessionId: string, isHere: (nodeId: string) => boolean, { events, place }: TrailRequest) {
  db.transaction((tx) => {
    for (const event of events) {
      if (!isHere(event.nodeId)) continue;
      const same = and(eq(trail.sessionId, sessionId), eq(trail.nodeId, event.nodeId), eq(trail.event, event));
      if (!tx.select({ id: trail.id }).from(trail).where(same).get()) tx.insert(trail).values({ sessionId, nodeId: event.nodeId, event }).run();
    }
    if (place && isHere(place.nodeId)) {
      const { lessonId, stepId, done } = place;
      tx.insert(places).values({ sessionId, ...place })
        .onConflictDoUpdate({ target: [places.sessionId, places.nodeId], set: { lessonId, stepId, done } }).run();
    }
  }, { behavior: "immediate" });
}

const trailOf = (sessionId: string, nodeId: string): { id: number; event: TrailEvent }[] =>
  db.select({ id: trail.id, event: trail.event }).from(trail)
    .where(and(eq(trail.sessionId, sessionId), eq(trail.nodeId, nodeId))).orderBy(asc(trail.id)).all();

/** Ids of the steps of this lesson that the student has had in front of them. */
export function seenSteps(sessionId: string, lesson: Lesson): Set<string> {
  const place = placesIn(sessionId).find((p) => p.lessonId === lesson.id);
  const shown = trailOf(sessionId, lesson.nodeId).flatMap(({ event: e }) => ("lessonId" in e && e.lessonId === lesson.id ? [e.stepId] : []));
  return new Set([...shown, ...(place ? [place.stepId] : [])]);
}

export type Played = Extract<TrailEvent, { type: "played" }>["play"];

/** Every move of the last finished round of the quiz or game on this slide. null while none is finished. */
export function lastRound(sessionId: string, nodeId: string): { id: number; plays: Played[] } | null {
  const plays = trailOf(sessionId, nodeId).flatMap(({ id, event }) => (event.type === "played" ? [{ id, play: event.play }] : []));
  const end = plays.findLastIndex((p) => p.play.done);
  if (end < 0) return null;
  const start = plays.slice(0, end).findLastIndex((p) => p.play.done) + 1;
  return { id: plays[end].id, plays: plays.slice(start, end + 1).map((p) => p.play) };
}
