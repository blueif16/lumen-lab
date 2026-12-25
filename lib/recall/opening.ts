// The next lesson takes up the last answer. It is written while the student is still on the slide before, so that nobody waits
// for it, and that is before they answer there. So its body is written early, as always, and when they get something wrong,
// the page asks for that lesson once more: then one step is written that takes their wrong idea up, and goes in front. That
// call is small and runs while they read why it was wrong and hear the last step. When it isn't done in time, or fails, the
// lesson begins as it was written. The measured times are in docs/design/memory.md.
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { db, first, lessons, nodes, preparedLessons, trail } from "../db";
import { withLease } from "../db/shared";
import { isGame } from "../formats";
import { aboutSlide } from "../agents/teacher";
import { playable } from "../agents/acts";
import { writeSteps, type NewStep } from "../agents/lesson";
import { changedBy, currentLesson, saveLesson, seenSteps, stepIds } from "../agents/lesson-store";
import { openingUser, type Missed } from "../prompts/build";
import { affinityKey, systemFor, type NodeRow, type SessionRow } from "../sessions";
import type { Lesson, LessonStep, Target, TrailEvent } from "../types";
import { answerOf } from "./store";
import { isOpening } from "./types";

/** By then they've been on the next slide for a while, or it isn't coming. */
const LATE_MS = 8000;

type Answered = Extract<TrailEvent, { type: "chose" | "tapped" }>;

/** The last question of the slide before that they got wrong at the first try. `at`: when. */
async function missedBefore(node: NodeRow): Promise<{ missed: Missed; at: number; cause: string } | null> {
  if (node.kind !== "trunk") return null;
  const before = await first(db.select().from(nodes)
    .where(and(eq(nodes.sessionId, node.sessionId), eq(nodes.kind, "trunk"), lt(nodes.order, node.order))).orderBy(desc(nodes.order)).limit(1));
  const lesson = before && await currentLesson(before.id);
  if (!before || !lesson) return null;
  const answers = (await db.select({ event: trail.event }).from(trail).where(and(eq(trail.sessionId, node.sessionId), eq(trail.nodeId, before.id))).orderBy(trail.id))
    .flatMap(({ event: e }) => ((e.type === "chose" || e.type === "tapped") && e.lessonId === lesson.id ? [e as Answered] : []));
  const firsts = answers.filter((e, i) => answers.findIndex((x) => x.stepId === e.stepId) === i);
  const miss = firsts.findLast((e) => !e.right);
  const step = miss && lesson.steps.find((s) => s.id === miss.stepId);
  if (!miss || !step) return null;
  const option = miss.type === "chose" && step.act?.type === "choose" ? step.act.options[miss.option] : null;
  return {
    at: miss.at, cause: `missed:${before.id}:${miss.stepId}`,
    missed: {
      label: before.label, title: before.title, question: step.say, picked: option?.label ?? null, right: answerOf(step),
      reply: option?.reply ?? step.check?.wrong ?? null, solved: answers.some((e) => e.stepId === miss.stepId && e.right),
    },
  };
}

/** The lesson was made ready before anybody came, so it can't have heard of any answer, whenever it was put on this slide. */
async function wasPrepared(node: NodeRow, lesson: Lesson): Promise<boolean> {
  const row = node.slideId ? await first(db.select({ steps: preparedLessons.steps }).from(preparedLessons).where(eq(preparedLessons.slideId, node.slideId)).limit(1)) : undefined;
  return !!row?.steps?.length && row.steps[0].say === lesson.steps[0]?.say;
}

/** What there is to take up on this slide, or null: nothing was missed, they've begun here already, or the lesson knows it. */
export async function toTakeUp(node: NodeRow): Promise<{ missed: Missed; cause: string; lesson: Lesson } | null> {
  if (isGame(node.template)) return null;
  const lesson = await currentLesson(node.id);
  if (lesson?.status !== "ready" || !lesson.steps.length) return null; // one that isn't written yet is told by learnerNote
  const found = await missedBefore(node);
  if (!found || await changedBy(lesson.id, found.cause) || (await seenSteps(node.sessionId, lesson)).size) return null;
  const [begun] = await db.select({ at: lessons.createdAt }).from(lessons).where(eq(lessons.id, lesson.id)).orderBy(sql`${lessons.version}`).limit(1);
  return begun.at < found.at || await wasPrepared(node, lesson) ? { ...found, lesson } : null;
}

/** Writes the step and puts it in front, as a new version of the lesson. Never rejects: without it the lesson stays as it was. */
export async function takeUp(session: SessionRow, node: NodeRow, targets: Target[], { missed, cause, lesson }: NonNullable<Awaited<ReturnType<typeof toTakeUp>>>): Promise<void> {
  try {
    await withLease(`lesson:${node.id}`, async () => {
      const [system, about] = await Promise.all([systemFor(session), aboutSlide(node)]);
      const written: NewStep[] = [];
      const user = openingUser({ ...about, targets, missed, first: lesson.steps.find((s) => !isOpening(s.id))!.say });
      await writeSteps({ system, affinityKey: affinityKey(session), packVersion: session.packVersion, signal: AbortSignal.timeout(LATE_MS) }, { role: "lesson_change", user, rules: { targets, playing: false }, label: node.label, max: 1 }, (s) => written.push(s));
      const step = written.at(-1);
      const now = await currentLesson(node.id);
      // They may have gone on meanwhile, or the lesson may have been changed.
      if (!step || !now || now.id !== lesson.id || now.version !== lesson.version || (await seenSteps(session.id, now)).size) return;
      const id = `o${(await stepIds(now.id))().slice(1)}`;
      // It only says something: a question here would stand between them and the lesson.
      const opening: LessonStep = { id, detour: false, ...(await playable({ ...step, act: step.act?.type === "draw" ? step.act : undefined, check: null, pace: "press" }, { isOn: () => true })) };
      await saveLesson(session.id, { ...now, version: now.version + 1, steps: [opening, ...now.steps.filter((s) => !isOpening(s.id))] }, cause);
    });
  } catch (e) {
    console.error(`the opening of slide ${node.label} failed:`, e);
  }
}
