// The questions that come back, as a stream of steps like everything else he does (docs/TEACHING.md, "One stream of steps"):
// an aside on the slide they're on, one step for each question, with its own words from when it was first asked. No model is
// called, so it's there at once and also works while the model is away.
import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, recall } from "../db";
import { locked } from "../db/shared";
import { newId } from "../ids";
import { currentLesson, placesIn, saveLesson } from "../agents/lesson-store";
import { readyNode, type SessionRow } from "../sessions";
import type { Lesson, LessonStep } from "../types";
import { choose, dayOf, isDue, MOST_BACK, standingOf } from "./schedule";
import { answerOf, recallOf, slideOf, type KnownRow } from "./store";
import { RECALL, type CourseStanding, type RecallItem, type RecallRequest, type RecallStream } from "./types";

/** After the course, the ones they missed: still one at a time, and still not a wall. */
const MOST_END = 5;

/** A thing to tap is only on its own slide. Everything else can be asked anywhere. */
const canAsk = (row: KnownRow, slideId: string | null) => row.step.act?.type === "choose" || (!!row.step.check && row.slideId === slideId);

/** The options in another order than last time, so that the place of the right one isn't what they remember. */
function asked(row: KnownRow): LessonStep {
  const { act } = row.step;
  const id = `${row.id}.${newId("l").slice(-4)}`;
  if (act?.type !== "choose") return { ...row.step, id };
  const rank = (label: string) => createHash("sha256").update(`${row.askings.length} ${label}`).digest("hex");
  return { ...row.step, id, act: { ...act, options: act.options.toSorted((a, b) => (rank(a.label) < rank(b.label) ? -1 : 1)) } };
}

/** Missed when they were last asked, and nothing right since: what the end of a course asks once more. */
const isOpen = (row: KnownRow) => standingOf(row) === "shaky" && !row.askings.at(-1)!.right;

/**
 * The questions for a returning learner, or the missed ones at the end of a course. null: there are none, or they've had
 * today's. Coming back brings them once a day in each course, whatever they do with them: skipped is skipped.
 */
export async function bringBack(session: SessionRow, { nodeId, why, midnight }: RecallRequest, now = Date.now()): Promise<RecallStream | null> {
  const node = await readyNode(session.id, nodeId);
  const day = dayOf(midnight, now);
  const slideId = await slideOf(node.id);
  // Two tabs opened at once don't both bring them.
  const rows = await locked(`recall:${session.ownerId ?? ""}`, async (tx) => {
    const all = (await recallOf(session.ownerId, session.courseId, tx)).filter((r) => r.askings.length);
    if (why === "end") return all.filter((r) => isOpen(r) && canAsk(r, slideId)).slice(0, MOST_END);
    if (all.some((r) => r.offeredAt !== null && r.offeredAt >= day.from)) return [];
    // The first time it's two: a short start that they can win.
    const most = all.some((r) => r.offeredAt !== null) ? MOST_BACK : MOST_BACK - 1;
    const due = choose(all.filter((r) => isDue(r, day) && canAsk(r, slideId)), most);
    if (due.length) await tx.update(recall).set({ offeredAt: now }).where(inArray(recall.id, due.map((r) => r.id)));
    return due;
  });
  if (!rows.length) return null;

  const [own, places] = await Promise.all([currentLesson(node.id), placesIn(session.id)]);
  const place = places.find((p) => p.nodeId === node.id);
  const after = own?.steps.find((s) => s.id === place?.stepId)?.id ?? null;
  const eventId = `${RECALL}${newId("e")}`;
  const steps = rows.map((row) => ({ row, step: asked(row) }));
  const lesson: Lesson = { id: newId("l"), nodeId: node.id, aside: { eventId, after }, version: 1, status: "ready", steps: steps.map((s) => s.step) };
  await saveLesson(session.id, lesson, eventId);
  return { lesson, why, about: Object.fromEntries(steps.flatMap(({ row, step }) => (row.slide ? [[step.id, row.slide]] : []))) };
}

/* ---------- what they see of it ---------- */

export const toItem = (row: KnownRow): RecallItem => ({
  id: row.id, courseId: row.courseId, course: row.course, slide: row.slide, question: row.step.say, answer: answerOf(row.step),
  picked: row.askings.findLast((a) => !a.right)?.picked ?? null, standing: standingOf(row), lastAt: row.lastAt, dueAt: row.dueAt,
});

/** How they stand in this session's course, for its end. `again`: how many missed ones could be asked on this slide right now. */
export async function courseStanding(session: SessionRow, nodeId: string | null): Promise<CourseStanding> {
  const [rows, slideId] = await Promise.all([recallOf(session.ownerId, session.courseId), nodeId ? slideOf(nodeId) : null]);
  return { items: rows.map(toItem), again: Math.min(MOST_END, rows.filter((r) => isOpen(r) && canAsk(r, slideId)).length) };
}

/** How many questions wait in each of these courses today: for "3 to go over" beside a course. */
export async function dueIn(courseIds: string[], who: string | null, now = Date.now()): Promise<Record<string, number>> {
  if (!courseIds.length) return {};
  const mine = await db.select({ courseId: recall.courseId, dueAt: recall.dueAt, lastAt: recall.lastAt, offeredAt: recall.offeredAt }).from(recall)
    .where(and(inArray(recall.courseId, courseIds), who ? eq(recall.ownerId, who) : undefined));
  const day = dayOf(undefined, now), out: Record<string, number> = {};
  for (const r of mine) if (isDue({ ...r, offeredAt: null }, day)) out[r.courseId] = (out[r.courseId] ?? 0) + 1;
  return out;
}
