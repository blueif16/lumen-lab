// What he is told about this learner in this course: what they got wrong and which wrong idea they picked, what they knew by
// themselves, what they asked on other visits. A short plain record made from `recall` and `events`, read again for every
// lesson and answer. It goes near the end of the user message, never into the cached prompt (docs/PRD.md, "Context layout").
import { desc, eq, sql } from "drizzle-orm";
import { db, events, nodes, recall, sessions, slides } from "../db";
import { oneLine } from "../prompts/build";
import { LATER_MS, standingOf } from "./schedule";
import { answerOf, ofSession, type RecallRow } from "./store";

const MAX = { wrong: 8, solid: 6, taught: 4, asked: 5 };
/** The latest this many are read. In a long course there are hundreds, and this goes with every question they ask. */
const LATEST = 60;

export type Told = Pick<RecallRow, "step" | "askings" | "dueAt" | "lastAt" | "slideId"> & { slide: number | null };
export interface AskedBefore { label: string; question: string }

/** Pure. "" when there is nothing to say yet. */
export function learnerText(rows: Told[], asked: AskedBefore[], now: number): string {
  const recent = [...rows].sort((a, b) => b.lastAt - a.lastAt);
  const standing = (r: Told) => standingOf(r);
  const about = (r: Told) => `${r.slide !== null ? `Slide ${r.slide}` : r.slideId ? "On a slide that isn't in the course any more" : "On a board"}, "${oneLine(r.step.say, 160)}"`;
  const wrong = recent.filter((r) => standing(r) === "shaky").slice(0, MAX.wrong).map((r) => {
    const miss = r.askings.findLast((a) => !a.right || a.helped)!;
    const when = now - miss.at < LATER_MS ? "Today" : "On an earlier day";
    const right = oneLine(answerOf(r.step), 80);
    const last = r.askings.at(-1)!;
    const since = miss === last ? "" : last.at - miss.at < LATER_MS ? " They got it right since, the same day." : " They got it right since, just after it was taught again.";
    if (miss.right) return `- ${about(r)} ${when} they got it right, "${right}", but only with help.`;
    const picked = miss.picked ? `their first answer was "${oneLine(miss.picked, 80)}"` : "their first answer was wrong";
    return `- ${about(r)} ${when} ${picked}. Right is "${right}"${miss.solved ? `, which they found at try ${miss.tries}` : ", and they went on without finding it"}.${since}`;
  });
  const line = (r: Told) => `- ${about(r)} They said "${oneLine(answerOf(r.step), 80)}".`;
  const solid = recent.filter((r) => standing(r) === "solid").slice(0, MAX.solid).map(line);
  const taught = recent.filter((r) => standing(r) === "new").slice(0, MAX.taught).map(line);
  const parts = [
    wrong.length && `Not sure yet, the latest first:\n${wrong.join("\n")}`,
    solid.length && `Knew it on a later day, without help:\n${solid.join("\n")}`,
    taught.length && `Right by themselves, but only just after it was taught, so it isn't sure that it stays:\n${taught.join("\n")}`,
    asked.length && `What they asked on earlier visits:\n${asked.map((a) => `- Slide ${a.label}: "${oneLine(a.question, 120)}"`).join("\n")}`,
  ].filter(Boolean);
  return parts.length ? `How this student is doing in this course, from their own answers. It's yours to use: go back to a wrong idea where this slide touches it, build on what is sure, and when they ask how they're doing or what they got wrong, tell them from here.\n\n${parts.join("\n\n")}` : "";
}

/** For the course and the owner of this session. Two queries, side by side. */
export async function learnerNote(sessionId: string, now = Date.now()): Promise<string> {
  const [rows, asked] = await Promise.all([
    db.select({ step: recall.step, askings: recall.askings, dueAt: recall.dueAt, lastAt: recall.lastAt, slideId: recall.slideId, slide: slides.order }).from(recall)
      .leftJoin(slides, eq(slides.id, recall.slideId)).where(ofSession(sessionId)).orderBy(desc(recall.lastAt)).limit(LATEST),
    // This session's own questions are on the session path already.
    db.select({ ask: events.ask, label: nodes.label }).from(events)
      .innerJoin(sessions, eq(sessions.id, events.sessionId)).innerJoin(nodes, eq(nodes.id, events.nodeId))
      .where(sql`${sessions.id} <> ${sessionId} AND EXISTS (SELECT 1 FROM ${sessions} AS me WHERE me.id = ${sessionId} AND me.course_id = ${sessions.courseId} AND me.owner_id IS NOT DISTINCT FROM ${sessions.ownerId})`)
      .orderBy(desc(events.createdAt), desc(events.seq)).limit(MAX.asked * 2),
  ]);
  return learnerText(rows, asked.flatMap(({ ask, label }) => (ask.question ? [{ label, question: ask.question }] : [])).slice(0, MAX.asked), now);
}
