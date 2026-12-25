// From the trail to what someone knows: every move that was an answer is written down as one (lib/recall/store.ts). The trail
// is the only place answers in the lesson, in the questions that come back and in a quiz arrive at, so nothing else has to
// think of it.
import { and, asc, desc, eq } from "drizzle-orm";
import { first, lessons, nodes, slides, trail, type Tx } from "../db";
import type { TrailEvent } from "../types";
import { questionWith } from "./quiz";
import { LATER_MS } from "./schedule";
import { holdSession, markOffered, recordAnswer, slideOf } from "./store";
import { bringsBack, rowIdIn } from "./types";

type Pick = Extract<TrailEvent, { type: "chose" | "tapped" }>;
const isPick = (e: TrailEvent): e is Pick => e.type === "chose" || e.type === "tapped";

/** Writes down the answer in this move, if it is one. The move is in the trail already. */
export async function learnFrom(sessionId: string, event: TrailEvent, tx: Tx): Promise<void> {
  if (event.type === "played") return fromQuiz(sessionId, event, tx);
  if (isPick(event)) return fromStep(sessionId, event, tx);
  if (rowIdIn(event.stepId)) return offered(sessionId, event, tx);
}

const whose = async (sessionId: string, tx: Tx) => (await holdSession(sessionId, tx))!;

/**
 * The questions that came back have begun, or they were turned away ("left"). Only now is it known that they were offered:
 * the server sends them before anybody has seen them, and they can come too late, or to a page that is closed already.
 */
async function offered(sessionId: string, { lessonId, at }: Extract<TrailEvent, { type: "step" | "left" }>, tx: Tx) {
  const row = await first(tx.select({ steps: lessons.steps, aside: lessons.aside }).from(lessons).where(and(eq(lessons.id, lessonId), eq(lessons.sessionId, sessionId))).limit(1));
  if (!bringsBack(row)) return;
  const { ownerId } = await whose(sessionId, tx);
  await markOffered(row!.steps.flatMap((s) => rowIdIn(s.id) ?? []), ownerId, Math.min(at, Date.now()), tx);
}

async function fromStep(sessionId: string, event: Pick, tx: Tx) {
  const { nodeId, lessonId, stepId, at, right } = event;
  const versions = await tx.select({ steps: lessons.steps }).from(lessons).where(and(eq(lessons.id, lessonId), eq(lessons.sessionId, sessionId))).orderBy(desc(lessons.version));
  const step = versions.flatMap((v) => v.steps).find((s) => s.id === stepId);
  if (!step) return;
  const moves = (await tx.select({ event: trail.event }).from(trail).where(and(eq(trail.sessionId, sessionId), eq(trail.nodeId, nodeId))).orderBy(asc(trail.id)))
    .map((r) => r.event).filter((e) => e.at <= at);
  const isHere = (e: TrailEvent) => "stepId" in e && e.lessonId === lessonId && e.stepId === stepId;
  // This time: their answers to it until now, back to where a night lies between two of them.
  let nth = 0, start = at;
  for (const e of moves.filter((e) => isPick(e) && isHere(e)).reverse()) {
    if (start - e.at >= LATER_MS) break;
    nth++;
    start = e.at;
  }
  const rowId = rowIdIn(stepId);
  // Anything else he showed them on this slide between asking and their first answer: they asked him, or went back to look.
  // Another of the questions that came back tells them nothing about this one.
  const tells = (e: TrailEvent) => e.type === "step" && !isHere(e) && !(rowId && rowIdIn(e.stepId));
  const until = moves.filter((e) => e.at <= start);
  const asked = until.findIndex((e) => e.type === "step" && isHere(e) && start - e.at < LATER_MS);
  const helped = asked >= 0 && until.slice(asked + 1).some(tells);
  const act = event.type === "chose" && step.act?.type === "choose" ? step.act : null;
  await recordAnswer({ ...(await whose(sessionId, tx)), slideId: await slideOf(nodeId, tx) }, {
    question: step, picked: act && event.type === "chose" ? act.options[event.option]?.label ?? null : null, right, nth: Math.max(1, nth), at, helped,
    ...(rowId && { again: true }), from: { sessionId, nodeId, lessonId, stepId },
  }, { ex: tx, ...(rowId && { rowId }) });
}

async function fromQuiz(sessionId: string, { nodeId, at, play }: Extract<TrailEvent, { type: "played" }>, tx: Tx) {
  const node = await first(tx.select({ html: nodes.html, slideId: nodes.slideId }).from(nodes).where(eq(nodes.id, nodeId)).limit(1));
  const html = node?.html || (node?.slideId && (await first(tx.select({ html: slides.html }).from(slides).where(eq(slides.id, node.slideId)).limit(1)))?.html);
  const question = html ? questionWith(html, play.item, play.right) : null;
  if (!question) return; // a card game: what went wrong there is gone through on the spot
  await recordAnswer({ ...(await whose(sessionId, tx)), slideId: await slideOf(nodeId, tx) },
    { question, picked: play.item, right: play.right, nth: play.tries, at, from: { sessionId, nodeId } }, { ex: tx });
}
