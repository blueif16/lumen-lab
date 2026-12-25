// Lessons, places and the trail in the database. Every version of a lesson stays, so an older script can still be read next to what
// the student did with it.
import { and, asc, desc, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { answers, db, first, lessons, nodes, places, trail, type Executor } from "../db";
import { lock } from "../db/shared";
import { isGame } from "../formats";
import { learnerNote } from "../recall/learner";
import { learnFrom } from "../recall/trail";
import { brokeOffStep } from "../teaching/broke-off";
import type { AskEvent, Lesson, LessonPlace, LessonStep, TrailEvent, TrailRequest } from "../types";

const toLesson = ({ id, nodeId, version, status, steps, aside }: typeof lessons.$inferSelect): Lesson =>
  ({ id, nodeId, ...(aside && { aside }), version, status, steps });

/** The newest version of this slide's own lesson. */
export async function currentLesson(nodeId: string): Promise<Lesson | null> {
  const row = await first(db.select().from(lessons).where(and(eq(lessons.nodeId, nodeId), isNull(lessons.aside))).orderBy(desc(lessons.seq)).limit(1));
  return row ? toLesson(row) : null;
}

/** The answers given on this slide, oldest first. */
const asidesOn = async (nodeId: string): Promise<Lesson[]> =>
  (await db.select().from(lessons).where(and(eq(lessons.nodeId, nodeId), isNotNull(lessons.aside))).orderBy(asc(lessons.seq))).map(toLesson);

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
  const rows = await db.select().from(lessons).where(eq(lessons.sessionId, sessionId)).orderBy(asc(lessons.seq));
  return [...new Map(rows.map((r) => [r.aside ? r.id : r.nodeId, toLesson(r)])).values()];
}

/** `cause`: the question that changed it, or the game that was played. `ex`: a transaction it is part of. */
export async function saveLesson(sessionId: string, { id, nodeId, version, status, steps, aside }: Lesson, cause: string | null = null, ex: Executor = db) {
  await ex.insert(lessons).values({ id, version, sessionId, nodeId, status, steps, aside, eventId: cause, createdAt: Date.now() })
    .onConflictDoUpdate({ target: [lessons.id, lessons.version], set: { status, steps } });
}

/**
 * Lessons and answers that were begun before `before` and that nobody writes any more, because their server stopped. What came
 * of one stays, and at the end of a lesson he says that he was cut off. Without a step it has failed.
 */
export async function endStuck(before: number) {
  const stuck = await db.select({ lesson: lessons, html: nodes.html, template: nodes.template }).from(lessons).innerJoin(nodes, eq(nodes.id, lessons.nodeId))
    .where(and(eq(lessons.status, "writing"), lt(lessons.createdAt, before)));
  for (const { lesson: { id, version, steps, aside }, html, template } of stuck) {
    const says = steps.length > 0 && !aside && !isGame(template);
    const closing = says ? [{ ...brokeOffStep(steps.map((s) => s.say), html), id: (await stepIds(id))(), detour: false } as LessonStep] : [];
    await db.update(lessons).set({ status: steps.length ? "ready" : "failed", steps: [...steps, ...closing] })
      .where(and(eq(lessons.id, id), eq(lessons.version, version), eq(lessons.status, "writing")));
  }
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
 * The page sends this again until it gets through, so what is here already isn't written twice: the session's trail is
 * written by one request at a time, which looks first. Rows about a slide that isn't in this session are left out instead of
 * refused: one bad row would hold back everything after it for good.
 */
export async function recordTrail(sessionId: string, isHere: (nodeId: string) => Promise<boolean>, { events, place }: TrailRequest) {
  const asked = [...new Set([...events.map((e) => e.nodeId), ...(place ? [place.nodeId] : [])])];
  const here = new Set((await Promise.all(asked.map(async (id) => ((await isHere(id)) ? [id] : [])))).flat());
  await db.transaction(async (tx) => {
    await lock(tx, `trail:${sessionId}`);
    for (const event of events) {
      if (!here.has(event.nodeId)) continue;
      // json has no `=`: the same event is the same text, as it was written (the page sends the same object again).
      const same = and(eq(trail.sessionId, sessionId), eq(trail.nodeId, event.nodeId), sql`${trail.event}::text = ${JSON.stringify(event)}`);
      if (await first(tx.select({ id: trail.id }).from(trail).where(same).limit(1))) continue;
      await tx.insert(trail).values({ sessionId, nodeId: event.nodeId, event });
      // An answer is also kept as what this person knows. If that goes wrong, the move is still saved: it would be sent for ever.
      await tx.transaction((sp) => learnFrom(sessionId, event, sp)).catch((e) => console.error("an answer couldn't be kept:", e));
    }
    if (place && here.has(place.nodeId)) {
      const { lessonId, stepId, done } = place;
      await tx.insert(places).values({ sessionId, ...place })
        .onConflictDoUpdate({ target: [places.sessionId, places.nodeId], set: { lessonId, stepId, done } });
    }
  });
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

/** A step the student has had, and what they did when it asked them something. `wrong`: he has taken it back since. */
export type SeenStep = LessonStep & { did?: string; wrong?: true };
export interface SoFar {
  /** The slide's own lesson, as far as it's written. */
  lesson: Lesson | null;
  /** The step of that lesson where they are, also while they're on an answer beside it. null: it hasn't begun. */
  after: string | null;
  /** The step they're on, in the lesson or in an answer. */
  current: SeenStep | null;
  /** What the companion has said on this slide, lesson and answers together, in the order it first came up. Without `current`, and without what he had wrong. */
  before: SeenStep[];
  /** Steps of the lesson they haven't had yet. */
  ahead: LessonStep[];
  /** How they're doing in this course, for the prompt (lib/recall/learner.ts). "" or missing: nothing to say yet. */
  learner?: string;
}

/** Where a question finds the student. `at` is where the page says they are: the trail may not have got that far. */
export async function soFar(sessionId: string, nodeId: string, at: AskEvent["lesson"]): Promise<SoFar> {
  const [versions, asides, transcripts, moves, learner] = await Promise.all([
    db.select().from(lessons).where(and(eq(lessons.nodeId, nodeId), isNull(lessons.aside))).orderBy(desc(lessons.seq)),
    asidesOn(nodeId), db.select({ eventId: answers.eventId, text: answers.text }).from(answers).where(and(eq(answers.sessionId, sessionId), eq(answers.nodeId, nodeId))),
    trailOf(sessionId, nodeId),
    // He can answer without it.
    learnerNote(sessionId).catch((e) => { console.error("what the student knows couldn't be read:", e); return ""; }),
  ]);
  const lesson = versions[0] ? toLesson(versions[0]) : null;
  const streams = [...(lesson ? [lesson] : []), ...asides];
  // The page keeps a step that an answer has made needless until that answer was heard to its end (`spared` in
  // lib/lesson/loop.ts). Here it's only in the versions from before.
  const had = versions.filter((v) => v.id === lesson?.id).flatMap((v) => v.steps);
  const find = (id: string) => [...streams.flatMap((l) => l.steps), ...had].find((s) => s.id === id);
  // What he took back isn't in the answer's transcript any more (./aside.ts).
  const stands = new Map(transcripts.map((t) => [t.eventId, `\n\n${t.text}\n\n`]));
  const wrong = new Set(asides.flatMap((l) => {
    const text = stands.get(l.aside!.eventId);
    return text === undefined ? [] : l.steps.filter((s) => !text.includes(`\n\n${s.say}\n\n`)).map((s) => s.id);
  }));
  const did = new Map<string, string[]>(), shown = new Set<string>();
  for (const { event: e } of moves) {
    if (e.type === "step") shown.add(e.stepId);
    if (e.type === "tapped") did.set(e.stepId, [...(did.get(e.stepId) ?? []), e.right ? "tapped the right thing" : "tapped something else"]);
    const act = e.type === "chose" ? find(e.stepId)?.act : undefined;
    if (e.type === "chose" && act?.type === "choose") did.set(e.stepId, [...(did.get(e.stepId) ?? []), `picked "${act.options[e.option]?.label}", which is ${e.right ? "right" : "wrong"}`]);
  }
  // Every answer they gave, not only the last: the first one shows what they thought.
  const seen = (step: LessonStep): SeenStep => ({ ...step, ...(did.has(step.id) && { did: `they ${did.get(step.id)!.join(", then ")}` }) });
  const stream = at && streams.find((l) => l.id === at.lessonId);
  const current = (stream && !stream.aside ? had : stream?.steps)?.find((s) => s.id === at!.stepId) ?? null;
  return {
    lesson, current: current && { ...seen(current), ...(wrong.has(current.id) && { wrong: true as const }) }, after: current && stream ? (stream.aside ? stream.aside.after : current.id) : null,
    before: [...shown].filter((id) => id !== current?.id && !wrong.has(id)).flatMap((id) => find(id) ?? []).map(seen),
    ahead: lesson?.steps.filter((s) => s.id !== current?.id && !shown.has(s.id)) ?? [], learner,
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
