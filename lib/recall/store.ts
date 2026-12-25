// What each person was asked and how it went: written where an answer comes in, read for his prompts, for the questions that
// come back, and for the page where they see and change it (docs/design/memory.md).
import { createHash } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { ownedBy, type OwnerId, type visibleTo } from "../account/owner";
import { boards, courses, db, first, nodes, recall, sessions, slides, type Executor, type Tx } from "../db";
import { lock } from "../db/shared";
import { newId } from "../ids";
import type { LessonStep, StepAct } from "../types";
import { DAY_MS, dayOf, gapAfter, LATER_MS, todays, WISHED } from "./schedule";
import type { AskedAt, Asking } from "./types";

export type RecallRow = typeof recall.$inferSelect;
type Option = Extract<StepAct, { type: "choose" }>["options"][number];

/** A question from outside a lesson: a quiz on a board, or a card with the backs of a few others as its wrong options. */
export interface Question {
  text: string;
  /** One is right. `reply` is what he says when it's picked: why it's right, or what that thinking misses. */
  options: Option[];
}

/** One answer. Every try is one, so a wrong one and then the right one are two calls. */
export interface GivenAnswer {
  /** A step of a lesson that asked something, or a question from anywhere else. */
  question: LessonStep | Question;
  /** What they picked, in its own words. */
  picked: string | null;
  right: boolean;
  /** 1 for the first answer this time. */
  nth: number;
  at: number;
  /** They said how sure they were before they saw whether it was right. */
  sure?: boolean;
  /** They had a hint, or asked him about it, before their first answer. */
  helped?: boolean;
  /** It was asked to see whether it stayed, on its own: not straight after it was explained. */
  again?: boolean;
  from: AskedAt;
}
/** Whose answer it was, and about what. */
export interface Whose { ownerId: OwnerId; courseId: string; /** The teacher's slide it belongs to. */ slideId: string | null }

/* ---------- the question, kept so that it can be asked again ---------- */

const flat = (text: string) => text.replace(/\s+/g, " ").trim();
const clip = (text: string, max: number) => {
  const t = flat(text);
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
};
const isStep = (q: LessonStep | Question): q is LessonStep => "say" in q;

/** The lines of a working, "(1) …", "(2) …" (lib/widgets/asked.ts): they make sense only all together and in their order. */
export const isNumbered = (options: Pick<Option, "label">[]): boolean => options.length > 0 && options.every((o, i) => o.label.startsWith(`(${i + 1}) `));

/** As a step that stands on its own: nothing it pointed at but the thing to tap. null: it asks nothing that can be judged. */
function keptStep(q: LessonStep | Question): LessonStep | null {
  const bare = { id: "", detour: false, move: "none", at: null, to: null, face: "curious" } as const;
  if (isStep(q) && q.check) {
    const { check, anchors, say } = q;
    return { ...bare, say, pace: "click", check, anchors: anchors.filter((a) => a.n === check.n) };
  }
  const all = isStep(q) ? (q.act?.type === "choose" ? q.act.options : []) : q.options;
  const options = all.map((o) => ({ label: clip(o.label, 80), right: o.right, reply: clip(o.reply || o.label, 240) })).filter((o) => o.label);
  const right = options.find((o) => o.right);
  const wrong = options.filter((o) => !o.right).slice(0, isNumbered(options) ? options.length : 3);
  const say = clip(isStep(q) ? q.say : q.text, 320);
  if (!say || !right || !wrong.length) return null;
  // In the order it was written, without what is too much for a step.
  return { ...bare, say, pace: "press", check: null, anchors: [], act: { type: "choose", options: options.filter((o) => o === right || wrong.includes(o)) } };
}

/** The right answer in its own words. */
export const answerOf = ({ act, check, anchors }: LessonStep): string =>
  (act?.type === "choose" ? act.options.find((o) => o.right)?.label : anchors.find((a) => a.n === check?.n)?.text) ?? "";

/** Without case and punctuation. Signs stay, because "3 + 4" isn't "3 × 4", and so do marks, which are vowels in Hindi or Thai. */
const letters = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{S}]+/gu, " ").trim();
const keyOf = ({ courseId, slideId }: Whose, step: LessonStep) =>
  createHash("sha256").update([courseId, slideId ?? "", letters(step.say), letters(answerOf(step))].join("\n")).digest("hex").slice(0, 32);

/* ---------- an answer comes in ---------- */

const SPOTS = ["sessionId", "nodeId", "lessonId", "stepId", "boardId", "thingId"] as const;
const samePlace = (a: AskedAt, b: AskedAt) => SPOTS.every((k) => (a[k] ?? null) === (b[k] ?? null));

/**
 * The askings with this answer in them, in the order they happened. A further try belongs to the time it was asked, and changes
 * nothing about its first answer. isNew: this is the latest time now. An answer from a page that was offline for a while can
 * come after newer ones: it's kept in its place, and what the newer ones say about the question holds.
 */
export function withAnswer(askings: Asking[], { picked, right, nth, at, sure, helped = false, again, from }: Omit<GivenAnswer, "question">): { askings: Asking[]; isNew: boolean } {
  const i = askings.findLastIndex((a) => samePlace(a.from, from) && Math.abs(at - a.at) < LATER_MS), same = askings[i];
  if (same && from.boardId) {
    // A widget forgets its tries when the page is loaded again, or it's opened alone: whatever number it gives this one, it's a
    // further try at the same question, and only the clock tells it from one that has been counted.
    if (at <= (same.lastAt ?? same.at)) return { askings, isNew: false };
    return { askings: askings.with(i, { ...same, tries: same.tries + 1, solved: same.solved || right, lastAt: at }), isNew: false };
  }
  if (same && (nth > 1 || at === same.at)) {
    if (nth <= same.tries) return { askings, isNew: false }; // the same answer once more
    return { askings: askings.with(i, { ...same, tries: nth, solved: same.solved || right }), isNew: false };
  }
  // The first answer never got here when this is a later one, but it can't have been right.
  const asking: Asking = { at, picked, right: right && nth === 1, tries: nth, solved: right, helped, ...(sure !== undefined && { sure }), ...(again && { again }), from };
  const place = askings.findLastIndex((a) => a.at <= at) + 1;
  return { askings: askings.toSpliced(place, 0, asking), isNew: place === askings.length };
}

/**
 * Whose session this is, and in which course. It can't change hands until the transaction ends: signing in moves a session
 * and its rows to the account, and what is written meanwhile would stay behind under the guest, who is gone.
 */
export const holdSession = (id: string, tx: Tx) =>
  first(tx.select({ ownerId: sessions.ownerId, courseId: sessions.courseId }).from(sessions).where(eq(sessions.id, id)).limit(1).for("share"));

/**
 * Writes one answer down: the row for this person and question is made or goes on, and when it comes back is set by the first
 * answer of each time. This is the one way in, for lessons, quizzes and boards. `rowId`: the row itself, when it was asked
 * from there. Returns the row's id, or null when the question can't be asked again (no right option, or nothing wrong to pick).
 */
export async function recordAnswer(whose: Whose, answer: GivenAnswer, { ex = db, rowId }: { ex?: Executor; rowId?: string } = {}): Promise<string | null> {
  const step = keptStep(answer.question);
  if (!step) return null;
  const key = keyOf(whose, step);
  // A clock that runs ahead would keep the question away until it's right.
  const given = { ...answer, at: Math.min(answer.at, Date.now()) };
  return ex.transaction(async (tx) => {
    const session = given.from.sessionId && await holdSession(given.from.sessionId, tx);
    const ownerId = session ? session.ownerId : whose.ownerId;
    await lock(tx, `recall:${ownerId ?? ""}`);
    const mine = ownedBy(recall.ownerId, ownerId);
    const row = await first(tx.select().from(recall).where(and(mine, rowId ? eq(recall.id, rowId) : eq(recall.key, key))).limit(1));
    if (rowId && !row) return null; // they removed it meanwhile
    const { askings, isNew } = withAnswer(row?.askings ?? [], given);
    const gap = isNew ? gapAfter(askings, row?.gap ?? null) : row!.gap;
    // Something they said they know stays away, unless it turns out that they don't.
    const isKnown = !!row && row.dueAt === null && given.right;
    const due = isNew ? { gap, lastAt: given.at, dueAt: isKnown ? null : given.at + gap * DAY_MS } : {};
    if (row) {
      await tx.update(recall).set({ askings, ...(!rowId && { step }), ...due }).where(eq(recall.id, row.id));
      return row.id;
    }
    const id = `r${newId("l").slice(1)}`;
    await tx.insert(recall).values({ id, ...whose, ownerId, key, step, askings, gap, lastAt: given.at, dueAt: given.at + gap * DAY_MS, createdAt: given.at });
    return id;
  });
}

/**
 * The same for something on a board: a question of a quiz, or a card. Whose it is follows from the board. For a card, `question`
 * has its front, with its back as the right option and the backs of up to three others of the set as the wrong ones
 * (`cardQuestion`).
 */
export async function recordBoardAnswer(boardId: string, thingId: string, given: Omit<GivenAnswer, "from">, ex: Executor = db): Promise<string | null> {
  const board = await first(ex.select({ sessionId: boards.sessionId, nodeId: boards.nodeId, ownerId: sessions.ownerId, courseId: sessions.courseId })
    .from(boards).innerJoin(sessions, eq(sessions.id, boards.sessionId)).where(eq(boards.id, boardId)).limit(1));
  if (!board) return null;
  const slideId = board.nodeId ? await slideOf(board.nodeId, ex) : null;
  return recordAnswer({ ownerId: board.ownerId, courseId: board.courseId, slideId }, { ...given, from: { sessionId: board.sessionId, boardId, thingId } }, { ex });
}

/** A card as a question. null when the set has no other back to pick from. */
export function cardQuestion(card: { front: string; back: string }, set: { front: string; back: string }[]): Question | null {
  const others = [...new Set(set.map((c) => flat(c.back)))].filter((b) => letters(b) !== letters(card.back)).slice(0, 3);
  // What he says to any of them is the back itself: the right answer, in the words of the card.
  const option = (label: string, right: boolean): Option => ({ label, right, reply: flat(card.back) });
  return others.length ? { text: flat(card.front), options: [option(flat(card.back), true), ...others.map((b) => option(b, false))] } : null;
}

/** The teacher's slide that this one is, or grew from. */
export async function slideOf(nodeId: string, ex: Executor = db): Promise<string | null> {
  let id: string | null = nodeId;
  for (let hops = 0; id && hops < 20; hops++) {
    const node: { kind: string; slideId: string | null; parentId: string | null } | undefined =
      await first(ex.select({ kind: nodes.kind, slideId: nodes.slideId, parentId: nodes.parentId }).from(nodes).where(eq(nodes.id, id)).limit(1));
    if (!node) return null;
    if (node.kind === "trunk") return node.slideId;
    id = node.parentId;
  }
  return null;
}

/* ---------- reading ---------- */

export interface KnownRow extends RecallRow { slide: { order: number; title: string } | null; course: string }

/** Everything this person was asked, in the order of their courses' slides; in one course when it's given. */
export async function recallOf(who: OwnerId, courseId?: string, ex: Executor = db): Promise<KnownRow[]> {
  const rows = await ex.select({ row: recall, order: slides.order, title: slides.title, course: courses.title }).from(recall)
    .innerJoin(courses, eq(courses.id, recall.courseId)).leftJoin(slides, eq(slides.id, recall.slideId))
    .where(and(ownedBy(recall.ownerId, who), courseId ? eq(recall.courseId, courseId) : undefined)).orderBy(asc(slides.order), asc(recall.seq));
  return rows.map(({ row, order, title, course }) => ({ ...row, course, slide: order === null ? null : { order, title: title ?? "" } }));
}

/** A thing to tap is only on its own slide. Everything else can be asked anywhere. */
export const isAnywhere = ({ act }: Pick<LessonStep, "act">): boolean => act?.type === "choose";

/**
 * How many questions he'll ask today in each of these courses, for the line on its card. Courses with none are left out. One
 * to tap isn't counted, because it's only asked when they open its slide.
 */
export async function dueIn(courseIds: string[], who: OwnerId, whose: typeof visibleTo = ownedBy, now = Date.now()): Promise<Record<string, number>> {
  if (!courseIds.length) return {};
  const rows = await db.select({
    courseId: recall.courseId, slideId: recall.slideId, askings: recall.askings, dueAt: recall.dueAt, lastAt: recall.lastAt, offeredAt: recall.offeredAt,
    anywhere: sql<boolean>`${recall.step}->'act'->>'type' = 'choose'`,
  }).from(recall).where(and(inArray(recall.courseId, courseIds), whose(recall.ownerId, who)));
  const day = dayOf(undefined, now);
  return Object.fromEntries(courseIds.flatMap((id) => {
    const n = todays(rows.filter((r) => r.courseId === id), day, { canAsk: (r) => r.anywhere }).length;
    return n ? [[id, n]] : [];
  }));
}

/** He has begun with these today, or they said not now. */
export async function markOffered(ids: string[], who: OwnerId, at: number, ex: Executor = db): Promise<void> {
  if (ids.length) await ex.update(recall).set({ offeredAt: at }).where(and(inArray(recall.id, ids), ownedBy(recall.ownerId, who)));
}

/* ---------- they put it right ---------- */

/** known: it isn't asked any more. again: it's the first thing to come the next time they open the course, also today. */
export async function sayAbout(id: string, who: OwnerId, what: "known" | "again"): Promise<boolean> {
  const set = what === "known" ? { dueAt: null } : { dueAt: WISHED, offeredAt: null, gap: 1 };
  return (await db.update(recall).set(set).where(and(eq(recall.id, id), ownedBy(recall.ownerId, who))).returning({ id: recall.id })).length > 0;
}

/** Gone for good, with how it went. */
export const removeRecall = async (id: string, who: OwnerId): Promise<boolean> =>
  (await db.delete(recall).where(and(eq(recall.id, id), ownedBy(recall.ownerId, who))).returning({ id: recall.id })).length > 0;

/**
 * When a guest signs in, or the first account takes the install's own: what `from` was asked is `to`'s from now on. A question
 * both were asked becomes one, with every time it was asked, and comes back as the newer of the two says. It keeps the id it
 * has for `from`: that's who is sitting here, maybe in the middle of answering it. Part of the sign-in's transaction, after
 * the sessions have moved (lib/account/people.ts).
 */
export async function moveRecall(from: OwnerId, to: string, tx: Tx): Promise<number> {
  const theirs = await tx.select().from(recall).where(ownedBy(recall.ownerId, from)).orderBy(asc(recall.seq));
  if (!theirs.length) return 0;
  const have = new Map((await tx.select().from(recall).where(eq(recall.ownerId, to))).map((r) => [r.key, r]));
  for (const row of theirs) {
    const same = have.get(row.key);
    if (!same) {
      await tx.update(recall).set({ ownerId: to }).where(eq(recall.id, row.id));
      continue;
    }
    const newer = row.lastAt > same.lastAt ? row : same;
    const askings = [...same.askings, ...row.askings].sort((a, b) => a.at - b.at);
    // One they said they know stays away, unless it turned out that they don't.
    const isKnown = (row.dueAt === null || same.dueAt === null) && !!askings.at(-1)?.right;
    await tx.delete(recall).where(eq(recall.id, same.id));
    await tx.update(recall).set({ ownerId: to, askings, gap: newer.gap, lastAt: newer.lastAt, dueAt: isKnown ? null : newer.dueAt, offeredAt: newer.offeredAt }).where(eq(recall.id, row.id));
  }
  return theirs.length;
}

/** The rows of the person and course a study session belongs to, for one query that starts from the session's id. */
export const ofSession = (sessionId: string) =>
  sql`EXISTS (SELECT 1 FROM ${sessions} WHERE ${sessions.id} = ${sessionId} AND ${sessions.courseId} = ${recall.courseId} AND ${sessions.ownerId} IS NOT DISTINCT FROM ${recall.ownerId})`;
