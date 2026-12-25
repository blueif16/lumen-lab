// The questions that come back, as a stream of steps like everything else he does (docs/TEACHING.md, "One stream of steps"):
// an aside on the slide they're on, one step for each question, with its own words from when it was first asked. No model is
// called, so it's there at once and also works while the model is away.
import { createHash } from "node:crypto";
import { currentLesson, placesIn, saveLesson } from "../agents/lesson-store";
import { readyNode, type SessionRow } from "../sessions";
import type { Lesson, LessonStep } from "../types";
import { dayOf, standingOf, todays } from "./schedule";
import { answerOf, isAnywhere, isNumbered, recallOf, slideOf, type KnownRow } from "./store";
import { RECALL, type CourseStanding, type RecallItem, type RecallRequest, type RecallStream } from "./types";

/** After the course, the ones they missed: still one at a time, and still not a wall. */
const MOST_END = 5;

const canAsk = (row: KnownRow, slideId: string | null) => isAnywhere(row.step) || (!!row.step.check && row.slideId === slideId);
const hash = (...parts: unknown[]) => createHash("sha256").update(parts.join("\n")).digest("hex");

/** The options in another order than last time, so that the place of the right one isn't what they remember. */
function asked(row: KnownRow, id: string): LessonStep {
  const { act } = row.step;
  if (act?.type !== "choose" || isNumbered(act.options)) return { ...row.step, id };
  const rank = (label: string) => hash(row.askings.length, label);
  return { ...row.step, id, act: { ...act, options: act.options.toSorted((a, b) => (rank(a.label) < rank(b.label) ? -1 : 1)) } };
}

/** Missed when they were last asked, and nothing right since: what the end of a course asks once more. */
const isOpen = (row: KnownRow) => standingOf(row) === "shaky" && !row.askings.at(-1)!.right;

/**
 * The questions for a returning learner, or the missed ones at the end of a course. null: there are none, or they've had
 * today's. Asking for them changes nothing: they count as brought once the first one is shown or they say not now
 * (./trail.ts), so a slow answer or a closed page costs them nothing. Until then it's the same stream every time, also in
 * two tabs at once.
 */
export async function bringBack(session: SessionRow, { nodeId, why, midnight }: RecallRequest, now = Date.now()): Promise<RecallStream | null> {
  const day = dayOf(midnight, now);
  const [node, all] = await Promise.all([readyNode(session.id, nodeId), recallOf(session.ownerId, session.courseId).then((rows) => rows.filter((r) => r.askings.length))]);
  if (!all.length) return null;
  const slideId = node.kind === "trunk" ? node.slideId : await slideOf(node.id);
  const rows = why === "end" ? all.filter((r) => isOpen(r) && canAsk(r, slideId)).slice(0, MOST_END)
    : todays(all, day, { canAsk: (r) => canAsk(r, slideId), here: slideId });
  if (!rows.length) return null;

  const [own, places] = await Promise.all([currentLesson(node.id), placesIn(session.id)]);
  const place = places.find((p) => p.nodeId === node.id);
  const after = own?.steps.find((s) => s.id === place?.stepId)?.id ?? null;
  const name = hash(session.id, node.id, why, day.from, ...rows.map((r) => `${r.id} ${r.askings.length} ${r.dueAt}`));
  const eventId = `${RECALL}${why}:${name.slice(0, 12)}`;
  const steps = rows.map((row) => ({ row, step: asked(row, `${row.id}.${name.slice(12, 16)}`) }));
  const lesson: Lesson = { id: `l_${name.slice(16, 28)}`, nodeId: node.id, aside: { eventId, after }, version: 1, status: "ready", steps: steps.map((s) => s.step) };
  await saveLesson(session.id, lesson, eventId);
  // On its own slide there's nothing to say about where a question is from.
  return { lesson, why, about: Object.fromEntries(steps.flatMap(({ row, step }) => (row.slide && row.slideId !== slideId ? [[step.id, row.slide]] : []))) };
}

/* ---------- what they see of it ---------- */

/** The question as it can be read alone: a working comes with its lines, each on its own. */
const readAlone = ({ say, act }: LessonStep): string => (act?.type === "choose" && isNumbered(act.options) ? [say, ...act.options.map((o) => o.label)].join("\n") : say);

export const toItem = (row: KnownRow): RecallItem => ({
  id: row.id, courseId: row.courseId, course: row.course, slide: row.slide, question: readAlone(row.step), answer: answerOf(row.step),
  picked: row.askings.findLast((a) => !a.right)?.picked ?? null, onSlide: !isAnywhere(row.step), standing: standingOf(row), lastAt: row.lastAt, dueAt: row.dueAt,
});

/** How they stand in this session's course, for its end. `again`: how many missed ones could be asked on this slide right now. */
export async function courseStanding(session: SessionRow, nodeId: string | null): Promise<CourseStanding> {
  const [rows, slideId] = await Promise.all([recallOf(session.ownerId, session.courseId), nodeId ? slideOf(nodeId) : null]);
  return { items: rows.map(toItem), again: Math.min(MOST_END, rows.filter((r) => isOpen(r) && canAsk(r, slideId)).length) };
}
