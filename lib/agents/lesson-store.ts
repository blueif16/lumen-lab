// Lessons, places and the trail in SQLite. Every version of a lesson stays, so an older script can still be read next to what
// the student did with it.
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db, first, lessons, places, trail } from "../db";
import type { AskEvent, Lesson, LessonPlace, LessonStep, TrailEvent, TrailRequest } from "../types";

const toLesson = ({ id, nodeId, version, status, steps, aside }: typeof lessons.$inferSelect): Lesson =>
  ({ id, nodeId, ...(aside && { aside }), version, status, steps });

/** The newest version of this slide's own lesson. */
export async function currentLesson(nodeId: string): Promise<Lesson | null> {
  const row = await first(db.select().from(lessons).where(and(eq(lessons.nodeId, nodeId), isNull(lessons.aside))).orderBy(desc(sql`rowid`)).limit(1));
  return row ? toLesson(row) : null;
}

/** The answers given on this slide, oldest first. */
const asidesOn = async (nodeId: string): Promise<Lesson[]> =>
  (await db.select().from(lessons).where(and(eq(lessons.nodeId, nodeId), isNotNull(lessons.aside))).orderBy(asc(sql`rowid`))).map(toLesson);

/** A step of one of this session's lessons or answers, from the newest version that has it. A step never changes under its id. */
export async function stepIn(sessionId: string, lessonId: string, stepId: string): Promise<{ nodeId: string; step: LessonStep } | null> {
  const rows = await db.select().from(lessons).where(and(eq(lessons.id, lessonId), eq(lessons.sessionId, sessionId))).orderBy(desc(lessons.version));
  for (const row of rows) {
    const step = row.steps.find((x) => x.id === stepId);
    if (step) return { nodeId: row.nodeId, step };
  }
  return null;
}

/** Each slide's own lesson, and every aside. */
export async function currentLessons(sessionId: string): Promise<Lesson[]> {
  const rows = await db.select().from(lessons).where(eq(lessons.sessionId, sessionId)).orderBy(asc(sql`rowid`));
  return [...new Map(rows.map((r) => [r.aside ? r.id : r.nodeId, toLesson(r)])).values()];
}

/** `cause`: the question that changed it, or the game that was played. */
export async function saveLesson(sessionId: string, { id, nodeId, version, status, steps, aside }: Lesson, cause: string | null = null) {
  await db.insert(lessons).values({ id, version, sessionId, nodeId, status, steps, aside, eventId: cause, createdAt: Date.now() })
    .onConflictDoUpdate({ target: [lessons.id, lessons.version], set: { status, steps } });
}

/** Whether any version of this lesson came from `cause`. */
export const changedBy = async (lessonId: string, cause: string): Promise<boolean> =>
  !!(await first(db.select({ v: lessons.version }).from(lessons).where(and(eq(lessons.id, lessonId), eq(lessons.eventId, cause))).limit(1)));

/** Numbers for new steps. One that was ever used in this lesson, in any version, is never used again. */
export async function stepIds(lessonId: string, aside = false): Promise<() => string> {
  const prefix = aside ? `${lessonId}.` : "s";
  const used = (await db.select({ steps: lessons.steps }).from(lessons).where(eq(lessons.id, lessonId)))
    .flatMap((v) => v.steps.map((s) => Number(s.id.match(/\d+$/)?.[0] ?? 0)));
  let last = Math.max(0, ...used);
  return () => `${prefix}${++last}`;
}

/* ---------- where the student is, and what they did ---------- */

export const placesIn = async (sessionId: string): Promise<LessonPlace[]> =>
  db.select({ nodeId: places.nodeId, lessonId: places.lessonId, stepId: places.stepId, done: places.done }).from(places)
    .where(eq(places.sessionId, sessionId));

/**
 * The page sends this again until it gets through, so what is here already isn't written twice. Rows about a slide that isn't
 * in this session are left out instead of refused: one bad row would hold back everything after it for good. `isHere` runs
 * inside the transaction, which better-sqlite3 runs synchronously, so it is synchronous too.
 */
export async function recordTrail(sessionId: string, isHere: (nodeId: string) => boolean, { events, place }: TrailRequest) {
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

const trailOf = async (sessionId: string, nodeId: string): Promise<{ id: number; event: TrailEvent }[]> =>
  db.select({ id: trail.id, event: trail.event }).from(trail)
    .where(and(eq(trail.sessionId, sessionId), eq(trail.nodeId, nodeId))).orderBy(asc(trail.id));

/** Ids of the steps of this lesson that the student has had in front of them. */
export async function seenSteps(sessionId: string, lesson: Lesson): Promise<Set<string>> {
  const place = (await placesIn(sessionId)).find((p) => p.lessonId === lesson.id);
  const shown = (await trailOf(sessionId, lesson.nodeId)).flatMap(({ event: e }) => ("lessonId" in e && e.lessonId === lesson.id ? [e.stepId] : []));
  return new Set([...shown, ...(place ? [place.stepId] : [])]);
}

/** A step the student has had, and what they did when it asked them something. */
export type SeenStep = LessonStep & { did?: string };
export interface SoFar {
  /** The slide's own lesson, as far as it's written. */
  lesson: Lesson | null;
  /** The step of that lesson where they are, also while they're on an answer beside it. null: it hasn't begun. */
  after: string | null;
  /** The step they're on, in the lesson or in an answer. */
  current: SeenStep | null;
  /** What the companion has said on this slide, lesson and answers together, in the order it first came up. Without `current`. */
  before: SeenStep[];
  /** Steps of the lesson they haven't had yet. */
  ahead: LessonStep[];
}

/** Where a question finds the student. `at` is where the page says they are: the trail may not have got that far. */
export async function soFar(sessionId: string, nodeId: string, at: AskEvent["lesson"]): Promise<SoFar> {
  const lesson = await currentLesson(nodeId);
  const streams = [...(lesson ? [lesson] : []), ...(await asidesOn(nodeId))];
  const find = (id: string) => streams.flatMap((l) => l.steps).find((s) => s.id === id);
  const did = new Map<string, string>(), shown = new Set<string>();
  for (const { event: e } of await trailOf(sessionId, nodeId)) {
    if (e.type === "step") shown.add(e.stepId);
    if (e.type === "tapped") did.set(e.stepId, e.right ? "they tapped the right thing" : "they tapped something else");
    const act = e.type === "chose" ? find(e.stepId)?.act : undefined;
    if (e.type === "chose" && act?.type === "choose") did.set(e.stepId, `they picked "${act.options[e.option]?.label}", which is ${e.right ? "right" : "wrong"}`);
  }
  const seen = (step: LessonStep): SeenStep => ({ ...step, ...(did.has(step.id) && { did: did.get(step.id) }) });
  const stream = at && streams.find((l) => l.id === at.lessonId);
  const current = stream?.steps.find((s) => s.id === at!.stepId) ?? null;
  return {
    lesson, current: current && seen(current), after: current && stream ? (stream.aside ? stream.aside.after : current.id) : null,
    before: [...shown].filter((id) => id !== current?.id).flatMap((id) => find(id) ?? []).map(seen),
    ahead: lesson?.steps.filter((s) => s.id !== current?.id && !shown.has(s.id)) ?? [],
  };
}

export type Played = Extract<TrailEvent, { type: "played" }>["play"];

/** Every move of the last finished round of the quiz or game on this slide. null while none is finished. */
export async function lastRound(sessionId: string, nodeId: string): Promise<{ id: number; plays: Played[] } | null> {
  const plays = (await trailOf(sessionId, nodeId)).flatMap(({ id, event }) => (event.type === "played" ? [{ id, play: event.play }] : []));
  const end = plays.findLastIndex((p) => p.play.done);
  if (end < 0) return null;
  const start = plays.slice(0, end).findLastIndex((p) => p.play.done) + 1;
  return { id: plays[end].id, plays: plays.slice(start, end + 1).map((p) => p.play) };
}
