// Study sessions: the branch tree in the database, and the session path (P2) that goes into prompts.
import { copy } from "./copy";
import { and, asc, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { canSee, type OwnerId } from "./account/owner";
import { shelve } from "./account/shelf";
import { currentLessons, endStuck, placesIn } from "./agents/lesson-store";
import { answers, courses, db, events, first, nodes, sessions, slides, trail, type Executor, type Tx } from "./db";
import { dropOldLeases, takeLease, takeTry } from "./db/shared";
import { callModel } from "./model";
import { provider } from "./providers";
import { newId } from "./ids";
import { launch, runsSettled } from "./jobs/run";
import { warmRun } from "./sessions-flow";
import { getPack, latestPack } from "./ingest/pack";
import { childLabel } from "./labels";
import { getPrefs, learningOf } from "./prefs";
import { whoseIn } from "./progress";
import { buildSystem } from "./prompts/build";
import { readMap } from "./roadmap/store";
import type { Answer, ApiError, SavedAsk, SessionView, TemplateName, TreeNode } from "./types";

/** An error the route can answer with. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Runs a route's work and turns what it throws into an `ApiError` response. */
export async function respond(run: () => unknown | Promise<unknown>): Promise<Response> {
  try {
    const result = await run();
    return result instanceof Response ? result : Response.json(result);
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message } satisfies ApiError, { status: e.status });
    console.error(e);
    return Response.json({ error: copy.error.unexpected } satisfies ApiError, { status: 500 });
  }
}

/**
 * How often a stream says that it's still there while there is nothing to tell: a comment, which every reader skips. The page
 * takes a longer silence for a dead connection (lib/client/ask-stream.ts, SILENCE_MS). Until Dec 22 nothing was sent while
 * the model was thinking, so a page whose connection had died waited 45 s for an answer that was saved after two.
 */
export const BEAT_MS = 2000;
const BEAT = new TextEncoder().encode(": still here\n\n");

/**
 * Server-Sent Events, for work that outlives its request. If the student leaves, `send` throws: whoever calls it ignores
 * that, and the work is still finished and saved.
 */
export function eventStream<E extends { type: string }>(start: (send: (e: E) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const beat = setInterval(() => { try { controller.enqueue(BEAT); } catch { clearInterval(beat); } }, BEAT_MS);
  const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; }, cancel() { clearInterval(beat); } });
  const send = (e: E) => controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
  start(send).then(() => controller.close()).catch(() => {}).finally(() => clearInterval(beat));
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform", // no-transform: compression would hold the events back
      "X-Accel-Buffering": "no",
    },
  });
}

/**
 * The same for work whose checks read the database first: `start` throws an HttpError before it sends anything, and then
 * that is the answer instead of a stream.
 */
export async function checkedStream<E extends { type: string }>(start: (send: (e: E) => void) => Promise<{ finished: Promise<void> }>): Promise<Response> {
  let begun!: Promise<{ finished: Promise<void> }>;
  const response = eventStream<E>((send) => (begun = start(send)).then((run) => run.finished));
  await begun;
  return response;
}

// Route bundles and hot reloads can load this module more than once, so per-process state lives on globalThis.
interface State { swept: number; warm: Map<string, number> }
const state: State = ((globalThis as unknown as { __learneaseSessions?: State })
  .__learneaseSessions ??= { swept: 0, warm: new Map() });

/** Work not written for this long was cut off: longer than any request may run (vercel.json gives the longest 300 s). */
export const STALE_MS = 15 * 60_000;
const SWEEP_EVERY_MS = 60_000;

/**
 * Whatever was being made and hasn't been written for STALE_MS was cut off (its server stopped, or its request ran out of
 * time): it is marked failed, so it can be retried. A lesson keeps the steps it had, as it does when its call breaks off.
 * Work another server is still on is newer than that, so it is left alone. Each server looks at most once a minute.
 */
export async function failStale(now = Date.now()) {
  if (now - state.swept < SWEEP_EVERY_MS) return;
  state.swept = now;
  const before = now - STALE_MS;
  await db.transaction(async (tx) => {
    await tx.update(nodes).set({ status: "failed", error: "interrupted", updatedAt: now })
      .where(and(eq(nodes.status, "pending"), or(isNull(nodes.updatedAt), lt(nodes.updatedAt, before))));
    await tx.update(answers).set({ status: "failed" }).where(and(eq(answers.status, "streaming"), lt(answers.createdAt, before)));
  });
  await endStuck(before);
  await dropOldLeases(now);
}

const ASKS_PER_MINUTE = 10;
/** Counts this ask, or says no when the session has used up its minute. Counted in Postgres, so across servers. */
export const takeAskSlot = (sessionId: string, now = Date.now()): Promise<boolean> => takeTry(`ask:${sessionId}`, ASKS_PER_MINUTE, 60_000, now);

/* ---------- rows ---------- */

export type SessionRow = typeof sessions.$inferSelect;
export type NodeRow = typeof nodes.$inferSelect;
export type AnswerRow = typeof answers.$inferSelect;

const NO_SESSION = "This study session doesn't exist.";
export async function getSession(id: string): Promise<SessionRow> {
  await failStale();
  const row = await first(db.select().from(sessions).where(eq(sessions.id, id)).limit(1));
  if (!row) throw new HttpError(404, NO_SESSION);
  return row;
}

/** A study session `who` may open: their own, or the install's own. Anyone else's is as if it didn't exist. */
export async function ownSession(id: string, who: OwnerId): Promise<SessionRow> {
  const row = await getSession(id);
  if (!canSee(row.ownerId, who)) throw new HttpError(404, NO_SESSION);
  return row;
}

const NO_NODE = "This slide doesn't exist.";
export async function getNode(id: string, ex: Executor = db): Promise<NodeRow> {
  if (ex === db) await failStale(); // not from inside a transaction, which holds rows the sweep may want
  const row = await first(ex.select().from(nodes).where(eq(nodes.id, id)).limit(1));
  if (!row) throw new HttpError(404, NO_NODE);
  return row;
}

export const isInSession = async (sessionId: string, nodeId: string): Promise<boolean> =>
  !!(await first(db.select({ id: nodes.id }).from(nodes).where(and(eq(nodes.id, nodeId), eq(nodes.sessionId, sessionId))).limit(1)));

/** A slide of this session that can be worked on. */
export async function readyNode(sessionId: string, nodeId: string): Promise<NodeRow> {
  const node = await getNode(nodeId);
  if (node.sessionId !== sessionId) throw new HttpError(404, "This slide isn't part of this study session.");
  if (node.status !== "ready") throw new HttpError(409, "This slide isn't ready yet.");
  return node;
}

export async function getAnswer(id: string): Promise<AnswerRow> {
  await failStale();
  const row = await first(db.select().from(answers).where(eq(answers.id, id)).limit(1));
  if (!row) throw new HttpError(404, "This answer doesn't exist.");
  return row;
}

export function toAnswer(row: AnswerRow): Answer {
  const { sessionId, ...answer } = row;
  void sessionId; // known to the client already
  return answer;
}

export function toTreeNode(row: NodeRow, nodeAnswers: Answer[] = []): TreeNode {
  const { brief, shownMs, updatedAt, ...node } = row;
  void [brief, shownMs, updatedAt]; // written for the builder, the speed page and the sweep, not for the student
  return { ...node, answers: nodeAnswers };
}

export async function treeNode(id: string): Promise<TreeNode> {
  const own = await db.select().from(answers).where(eq(answers.nodeId, id)).orderBy(asc(answers.createdAt));
  return toTreeNode(await getNode(id), own.map(toAnswer));
}

export async function updateNode(id: string, set: Partial<NodeRow>, ex: Executor = db): Promise<TreeNode> {
  await ex.update(nodes).set({ ...set, updatedAt: Date.now() }).where(eq(nodes.id, id));
  return ex === db ? treeNode(id) : toTreeNode(await getNode(id, ex), (await ex.select().from(answers).where(eq(answers.nodeId, id)).orderBy(asc(answers.createdAt))).map(toAnswer));
}

/**
 * Saves what came of a question only while it is still asked: `save` runs in a transaction that holds the question's row, so
 * taking the question back (forget, lib/orchestrator.ts) waits for it, or it finds the row gone and saves nothing
 * (undefined). This holds across servers, where the question's calls can't be stopped from here.
 */
export const whileAsked = <T>(eventId: string, save: (tx: Tx) => Promise<T>): Promise<T | undefined> =>
  db.transaction(async (tx) => {
    const [asked] = await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for("key share");
    return asked ? save(tx) : undefined;
  });

export const affinityKey = (s: SessionRow, n = s.cacheKey) => `${s.courseId}:${s.id}${n ? `:${n}` : ""}`;
/**
 * Every role's system prompt in a session: the lesson, answers, slides, boards and their jobs. Built again for every call, so
 * a change in how the owner likes to learn counts from the next one.
 */
export const systemFor = async (s: SessionRow): Promise<string> =>
  buildSystem({ sessionId: s.id, courseId: s.courseId, packVersion: s.packVersion, p2: s.p2, learning: await learningOf(s.ownerId) });

/** The database does the joining, so two agents that finish together both get their line in. */
export async function appendPath(sessionId: string, line: string, ex: Executor = db) {
  await ex.update(sessions).set({ p2: sql`${sessions.p2} || ${line}` }).where(eq(sessions.id, sessionId));
}

/**
 * Takes back the last line that says exactly this. What comes before it stays in the cache, and that is nearly everything.
 * Forget's transaction does it (lib/orchestrator.ts): the session's row is held, so a line added at the same time waits.
 */
export async function takeFromPath(sessionId: string, line: string, ex: Executor) {
  const [row] = await ex.select({ p2: sessions.p2 }).from(sessions).where(eq(sessions.id, sessionId)).for("update");
  if (!row) throw new HttpError(404, NO_SESSION);
  const at = row.p2.lastIndexOf(line);
  if (at >= 0) await ex.update(sessions).set({ p2: row.p2.slice(0, at) + row.p2.slice(at + line.length) }).where(eq(sessions.id, sessionId));
}

export interface NewBranch {
  sessionId: string;
  parent: NodeRow;
  title: string;
  brief: string;
  template: TemplateName | null;
  eventId: string | null;
}

/**
 * Takes the next free letter or number under the parent. The parent's row is held until this is saved, so two asks on the
 * same slide take turns and can't get the same one. `ex`: a transaction it is part of.
 */
export async function addBranch(b: NewBranch, ex: Executor = db): Promise<TreeNode> {
  return ex.transaction(async (tx) => {
    await tx.select({ id: nodes.id }).from(nodes).where(eq(nodes.id, b.parent.id)).for("update");
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${nodes.order}), 0)::int` }).from(nodes)
      .where(and(eq(nodes.sessionId, b.sessionId), eq(nodes.parentId, b.parent.id)));
    const [row] = await tx.insert(nodes).values({
      id: newId("n"), sessionId: b.sessionId, parentId: b.parent.id, kind: "branch", slideId: null,
      label: childLabel(b.parent.label, last + 1), order: last + 1, title: b.title, status: "pending",
      eventId: b.eventId, template: b.template, brief: b.brief, updatedAt: Date.now(),
    }).returning();
    return toTreeNode(row);
  });
}

/* ---------- sessions ---------- */

async function packFor(courseId: string, version?: number) {
  const pack = version ? await getPack(courseId, version) : await latestPack(courseId);
  if (!pack) throw new HttpError(409, "This course isn't ready yet. Wait until its slides are done.");
  return pack;
}

/** One trunk node for every ready slide that doesn't have one yet. The session's row is held, so two at once add them once. */
async function addTrunk(sessionId: string, courseId: string) {
  await db.transaction(async (tx) => {
    await tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.id, sessionId)).for("update");
    const have = new Set((await tx.select({ slideId: nodes.slideId }).from(nodes)
      .where(and(eq(nodes.sessionId, sessionId), eq(nodes.kind, "trunk")))).map((n) => n.slideId));
    const ready = await tx.select().from(slides)
      .where(and(eq(slides.courseId, courseId), eq(slides.status, "ready"))).orderBy(asc(slides.order));
    const now = Date.now();
    const added = ready.filter((s) => !have.has(s.id)).map((s) => ({
      id: newId("n"), sessionId, parentId: null, kind: "trunk" as const, slideId: s.id, label: String(s.order), order: s.order,
      title: s.title || s.digest?.title || "", status: "ready" as const, summary: s.digest?.summary ?? "", updatedAt: now,
    }));
    if (added.length) await tx.insert(nodes).values(added);
  });
}

/** The benchmark sets LEARNEASE_CACHE_KEYS to compare. */
const cacheKeys = () => Number(process.env.LEARNEASE_CACHE_KEYS) || provider().cacheKeys;

/**
 * Puts the session's prompt into the cache before the first question. Claude has one cache for all our calls. On Fireworks it
 * goes in under a few keys, and the key that answers fastest is kept: a key decides which machine gets the calls, and about
 * half of them are twice as far away. Measured Dec 15 over 16 keys, the first word took 0.7 s or 1.4 s, and a key kept its speed.
 * Nobody waits for this, and it may fail. It is a Workflow run of one step (./sessions-flow.ts, 5 to 6 events), so it is
 * done also when the request that started it has long answered; a session is warmed up at most once while the provider keeps it, by whichever
 * server takes its lease first.
 */
async function warmUp(session: SessionRow) {
  state.warm.set(session.id, Date.now());
  try {
    if (!(await takeLease(`warm:${session.id}`, provider().cacheMs))) return;
    await launch(warmRun, [session.id]);
  } catch (e) {
    console.error("prompt warm-up couldn't be started:", (e as Error).message);
  }
}

/**
 * The warm-up's step: tries the keys and keeps the fastest on the session. The first key that answers is kept at once: a key
 * also decides which model the router gives us, and a new session's first lesson starts before all keys are tried. Until
 * Dec 21 it went out on key 0 whatever that was: on production 5 of the last 13 got a slower model, and for 4 of them a
 * key on the usual one had already answered.
 */
export async function warmSession(sessionId: string) {
  const session = await first(db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1));
  if (!session) return;
  const call = { role: "warmup" as const, system: await systemFor(session), user: "ROLE: warmup", packVersion: session.packVersion };
  const keep = (n: number) => db.update(sessions).set({ cacheKey: n }).where(eq(sessions.id, session.id));
  if (cacheKeys() === 1) return void await callModel({ ...call, affinityKey: affinityKey(session) }).catch((e: Error) => console.error("prompt warm-up failed:", e.message));
  let kept: number | null = null;
  const time = async (n: number) => {
    const once = () => callModel({ ...call, affinityKey: affinityKey(session, n) });
    await once(); // fills the cache, so it says little about the key
    if (kept === null) await keep(kept = n);
    return { n, ms: (await once()).record.totalMs };
  };
  const tried = await Promise.allSettled(Array.from({ length: cacheKeys() }, (_, n) => time(n)));
  const worked = tried.flatMap((t) => (t.status === "fulfilled" ? [t.value] : []));
  for (const t of tried) if (t.status === "rejected") console.error("prompt warm-up failed:", (t.reason as Error).message);
  if (!worked.length) return;
  const best = worked.reduce((a, b) => (b.ms < a.ms ? b : a));
  if (best.n !== kept) await keep(best.n);
}
/** For tests: settles when the warm-ups started here are over. */
export const warmedUp = async (sessionId: string) => {
  void sessionId;
  await runsSettled();
};

/** The session is `who`'s. Studying a catalog course also puts it in their collection. `tour`: it's for the tour (lib/progress.ts says what that means). */
export async function createSession(courseId: string, who: OwnerId = null, tour = false): Promise<SessionView> {
  await failStale();
  const course = await first(db.select({ ownerId: courses.ownerId, catalog: courses.catalog }).from(courses).where(eq(courses.id, courseId)).limit(1));
  if (!course || !canSee(course.ownerId, who)) throw new HttpError(404, "This course doesn't exist.");
  const pack = await packFor(courseId);
  const [session] = await db.insert(sessions)
    .values({ id: newId("s"), courseId, packVersion: pack.version, p2: "", createdAt: Date.now(), ownerId: who, tour }).returning();
  if (course.catalog && who) await shelve(courseId, who);
  await addTrunk(session.id, courseId);
  await warmUp(session);
  return sessionView(session.id);
}

export async function refreshSession(id: string): Promise<SessionView> {
  const session = await getSession(id);
  const { version } = await packFor(session.courseId);
  await addTrunk(id, session.courseId);
  if (version !== session.packVersion) {
    await db.update(sessions).set({ packVersion: version }).where(eq(sessions.id, id));
    await warmUp(await getSession(id));
  }
  return sessionView(id);
}

/** `who`'s study sessions in this course, newest first. Without the tour's: those aren't where they go on studying. */
export async function listSessions(courseId: string, who: OwnerId = null) {
  const course = await first(db.select({ catalog: courses.catalog }).from(courses).where(eq(courses.id, courseId)).limit(1));
  if (!course) return [];
  return db.select({ id: sessions.id, createdAt: sessions.createdAt }).from(sessions)
    .where(and(eq(sessions.courseId, courseId), eq(sessions.tour, false), whoseIn(course)(sessions.ownerId, who))).orderBy(desc(sessions.createdAt), desc(sessions.seq));
}

async function savedAsks(sessionId: string): Promise<SavedAsk[]> {
  return (await db.select().from(events).where(eq(events.sessionId, sessionId)).orderBy(asc(events.createdAt), asc(events.seq)))
    .map(({ id, nodeId, ask, createdAt }) => ({
      eventId: id, nodeId, source: ask.source, preset: ask.preset, question: ask.question, selection: ask.selection, createdAt,
    }));
}

/** Only new slides are the student's to take. The same slides written up for a newer kit are simply used from now on. */
async function upToDate(session: SessionRow): Promise<{ session: SessionRow; newSlides: boolean }> {
  const latest = await packFor(session.courseId);
  if (latest.version === session.packVersion) {
    if (Date.now() - (state.warm.get(session.id) ?? 0) > provider().cacheMs) await warmUp(session);
    return { session, newSlides: false };
  }
  const own = await packFor(session.courseId, session.packVersion);
  if (latest.json.records.length > own.json.records.length) return { session, newSlides: true };
  await db.update(sessions).set({ packVersion: latest.version }).where(eq(sessions.id, session.id));
  const moved = await getSession(session.id);
  await warmUp(moved);
  return { session: moved, newSlides: false };
}

export async function sessionView(id: string): Promise<SessionView> {
  const { session, newSlides } = await upToDate(await getSession(id));
  const course = await first(db.select().from(courses).where(eq(courses.id, session.courseId)).limit(1));
  if (!course) throw new HttpError(404, "This course doesn't exist.");
  const pack = await packFor(session.courseId, session.packVersion);

  const html = new Map((await db.select({ id: slides.id, html: slides.html }).from(slides)
    .where(eq(slides.courseId, session.courseId))).map((s) => [s.id, s.html]));
  const byNode = new Map<string, Answer[]>();
  for (const a of await db.select().from(answers).where(eq(answers.sessionId, id)).orderBy(asc(answers.createdAt))) {
    byNode.set(a.nodeId, [...(byNode.get(a.nodeId) ?? []), toAnswer(a)]);
  }
  const rows = await db.select().from(nodes).where(eq(nodes.sessionId, id)).orderBy(asc(nodes.order));
  const map = await readMap(course.id);
  const last = await first(db.select({ nodeId: trail.nodeId }).from(trail).where(eq(trail.sessionId, id)).orderBy(desc(trail.id)).limit(1));
  return {
    id, courseId: course.id, courseTitle: course.title, packVersion: session.packVersion,
    updateAvailable: newSlides,
    tokens: pack.json.style,
    ...(map?.status === "ready" && { units: map.units.map(({ n, title, status, opensAt, slideIds }) => ({ n, title, status, opensAt, slideIds })) }),
    nodes: [...rows.filter((n) => n.kind === "trunk"), ...rows.filter((n) => n.kind === "branch")]
      .map((n) => ({ ...toTreeNode(n, byNode.get(n.id)), ...(n.slideId && { html: html.get(n.slideId) ?? "" }) })),
    asks: await savedAsks(id), lessons: await currentLessons(id), places: await placesIn(id), ...(last && { last: last.nodeId }), prefs: await getPrefs(session.ownerId),
  };
}
