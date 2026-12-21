// Study sessions: the branch tree in SQLite, and the session path (P2) that goes into prompts.
import { copy } from "./copy";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { canSee, visibleTo, type OwnerId } from "./account/owner";
import { shelve } from "./account/shelf";
import { currentLessons, placesIn } from "./agents/lesson-store";
import { answers, courses, db, events, first, lessons, nodes, sessions, slides } from "./db";
import { callModel } from "./fireworks";
import { newId } from "./ids";
import { getPack, latestPack } from "./ingest/pack";
import { childLabel } from "./labels";
import { getPrefs, learningOf } from "./prefs";
import { buildSystem } from "./prompts/build";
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
 * Server-Sent Events, for work that outlives its request. If the student leaves, `send` throws: whoever calls it ignores
 * that, and the work is still finished and saved.
 */
export function eventStream<E extends { type: string }>(start: (send: (e: E) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  const send = (e: E) => controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
  start(send).then(() => controller.close()).catch(() => {});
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
interface State { recovered: boolean; asks: Map<string, number[]>; warm: Map<string, { at: number; done: Promise<void> }> }
const state: State = ((globalThis as unknown as { __learneaseSessions?: State })
  .__learneaseSessions ??= { recovered: false, asks: new Map(), warm: new Map() });

// Getting a session, a slide and taking a line off the session path also run inside forget's transaction
// (lib/orchestrator.ts), which better-sqlite3 runs synchronously: those have a *Sync twin that the Postgres swap replaces
// with the transaction. Everything else awaits.

/**
 * Whatever was still being made when the server stopped can't finish any more. Marks it failed, so it can be retried.
 * A lesson keeps the steps it had, as it does when its call breaks off.
 */
export const recoverInterrupted = async () => recoverInterruptedSync();
function recoverInterruptedSync() {
  if (state.recovered) return;
  state.recovered = true;
  db.transaction((tx) => {
    tx.update(nodes).set({ status: "failed", error: "interrupted" }).where(eq(nodes.status, "pending")).run();
    tx.update(answers).set({ status: "failed" }).where(eq(answers.status, "streaming")).run();
    tx.update(lessons).set({ status: sql`iif(json_array_length(${lessons.steps}) > 0, 'ready', 'failed')` }).where(eq(lessons.status, "writing")).run();
  });
}

const ASKS_PER_MINUTE = 10;
/** Counts this ask, or returns false when the session has used up its minute. */
export function takeAskSlot(sessionId: string, now = Date.now()): boolean {
  const recent = (state.asks.get(sessionId) ?? []).filter((t) => now - t < 60_000);
  const free = recent.length < ASKS_PER_MINUTE;
  if (free) recent.push(now);
  state.asks.set(sessionId, recent);
  return free;
}

/* ---------- rows ---------- */

export type SessionRow = typeof sessions.$inferSelect;
export type NodeRow = typeof nodes.$inferSelect;
export type AnswerRow = typeof answers.$inferSelect;

const sessionRow = (id: string) => db.select().from(sessions).where(eq(sessions.id, id)).limit(1);
const NO_SESSION = "This study session doesn't exist.";
export async function getSession(id: string): Promise<SessionRow> {
  await recoverInterrupted();
  const row = await first(sessionRow(id));
  if (!row) throw new HttpError(404, NO_SESSION);
  return row;
}
export function getSessionSync(id: string): SessionRow {
  recoverInterruptedSync();
  const row = sessionRow(id).get();
  if (!row) throw new HttpError(404, NO_SESSION);
  return row;
}

/** A study session `who` may open: their own, or the install's own. Anyone else's is as if it didn't exist. */
export async function ownSession(id: string, who: OwnerId): Promise<SessionRow> {
  const row = await getSession(id);
  if (!canSee(row.ownerId, who)) throw new HttpError(404, NO_SESSION);
  return row;
}

const nodeRow = (id: string) => db.select().from(nodes).where(eq(nodes.id, id)).limit(1);
const NO_NODE = "This slide doesn't exist.";
export async function getNode(id: string): Promise<NodeRow> {
  await recoverInterrupted();
  const row = await first(nodeRow(id));
  if (!row) throw new HttpError(404, NO_NODE);
  return row;
}
export function getNodeSync(id: string): NodeRow {
  recoverInterruptedSync();
  const row = nodeRow(id).get();
  if (!row) throw new HttpError(404, NO_NODE);
  return row;
}

const inSession = (sessionId: string, nodeId: string) =>
  db.select({ id: nodes.id }).from(nodes).where(and(eq(nodes.id, nodeId), eq(nodes.sessionId, sessionId))).limit(1);
export const isInSession = async (sessionId: string, nodeId: string): Promise<boolean> => !!(await first(inSession(sessionId, nodeId)));
/** The same, for the trail's transaction (lib/agents/lesson-store.ts, recordTrail). */
export const isInSessionSync = (sessionId: string, nodeId: string): boolean => !!inSession(sessionId, nodeId).get();

/** A slide of this session that can be worked on. */
export async function readyNode(sessionId: string, nodeId: string): Promise<NodeRow> {
  const node = await getNode(nodeId);
  if (node.sessionId !== sessionId) throw new HttpError(404, "This slide isn't part of this study session.");
  if (node.status !== "ready") throw new HttpError(409, "This slide isn't ready yet.");
  return node;
}

export async function getAnswer(id: string): Promise<AnswerRow> {
  await recoverInterrupted();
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
  const { brief, shownMs, ...node } = row;
  void [brief, shownMs]; // written for the builder and the speed page, not for the student
  return { ...node, answers: nodeAnswers };
}

export async function treeNode(id: string): Promise<TreeNode> {
  const own = await db.select().from(answers).where(eq(answers.nodeId, id)).orderBy(asc(answers.createdAt));
  return toTreeNode(await getNode(id), own.map(toAnswer));
}

export async function updateNode(id: string, set: Partial<NodeRow>): Promise<TreeNode> {
  await db.update(nodes).set(set).where(eq(nodes.id, id));
  return treeNode(id);
}

export const affinityKey = (s: SessionRow, n = s.cacheKey) => `${s.courseId}:${s.id}${n ? `:${n}` : ""}`;
/**
 * Every role's system prompt in a session: the lesson, answers, slides, boards and their jobs. Built again for every call, so
 * a change in how the owner likes to learn counts from the next one.
 */
export const systemFor = async (s: SessionRow): Promise<string> =>
  buildSystem({ sessionId: s.id, courseId: s.courseId, packVersion: s.packVersion, p2: s.p2, learning: await learningOf(s.ownerId) });

/** The database does the joining, so two agents that finish together both get their line in. */
export async function appendPath(sessionId: string, line: string) {
  await db.update(sessions).set({ p2: sql`${sessions.p2} || ${line}` }).where(eq(sessions.id, sessionId));
}

/**
 * Takes back the last line that says exactly this. What comes before it stays in the cache, and that is nearly everything.
 * Synchronous: forget's transaction does it (lib/orchestrator.ts).
 */
export function takeFromPathSync(sessionId: string, line: string) {
  const { p2 } = getSessionSync(sessionId);
  const at = p2.lastIndexOf(line);
  if (at >= 0) db.update(sessions).set({ p2: p2.slice(0, at) + p2.slice(at + line.length) }).where(eq(sessions.id, sessionId)).run();
}

export interface NewBranch {
  sessionId: string;
  parent: NodeRow;
  title: string;
  brief: string;
  template: TemplateName | null;
  eventId: string | null;
}

/** Takes the next free letter or number under the parent. better-sqlite3 is synchronous, so two asks can't get the same one. */
export async function addBranch(b: NewBranch, inSameTransaction?: (node: NodeRow) => void): Promise<TreeNode> {
  return db.transaction((tx) => {
    const last = tx.select({ order: sql<number>`coalesce(max(${nodes.order}), 0)` }).from(nodes)
      .where(and(eq(nodes.sessionId, b.sessionId), eq(nodes.parentId, b.parent.id))).get()!.order;
    const row = tx.insert(nodes).values({
      id: newId("n"), sessionId: b.sessionId, parentId: b.parent.id, kind: "branch", slideId: null,
      label: childLabel(b.parent.label, last + 1), order: last + 1, title: b.title, status: "pending",
      eventId: b.eventId, template: b.template, brief: b.brief,
    }).returning().get();
    inSameTransaction?.(row);
    return toTreeNode(row);
  }, { behavior: "immediate" });
}

/* ---------- sessions ---------- */

async function packFor(courseId: string, version?: number) {
  const pack = version ? await getPack(courseId, version) : await latestPack(courseId);
  if (!pack) throw new HttpError(409, "This course isn't ready yet. Wait until its slides are done.");
  return pack;
}

/** One trunk node for every ready slide that doesn't have one yet. */
async function addTrunk(sessionId: string, courseId: string) {
  db.transaction((tx) => {
    const have = new Set(tx.select({ slideId: nodes.slideId }).from(nodes)
      .where(and(eq(nodes.sessionId, sessionId), eq(nodes.kind, "trunk"))).all().map((n) => n.slideId));
    const ready = tx.select().from(slides)
      .where(and(eq(slides.courseId, courseId), eq(slides.status, "ready"))).orderBy(asc(slides.order)).all();
    for (const s of ready) {
      if (have.has(s.id)) continue;
      tx.insert(nodes).values({
        id: newId("n"), sessionId, parentId: null, kind: "trunk", slideId: s.id, label: String(s.order), order: s.order,
        title: s.title || s.digest?.title || "", status: "ready", summary: s.digest?.summary ?? "",
      }).run();
    }
  }, { behavior: "immediate" });
}

/** The benchmark sets this to compare. */
const CACHE_KEYS = Number(process.env.LEARNEASE_CACHE_KEYS) || 4;
/** After this long the provider may have dropped the prompt, so a session that is opened again is warmed up again. */
const WARM_MS = 10 * 60_000;

/**
 * Puts the session's prompt into the cache before the first question, under a few keys, and keeps the key that answers
 * fastest. A key decides which machine gets the calls, and about half of them are twice as far away: measured Dec 15 over
 * 16 keys, the first word took 0.7 s or 1.4 s, and a key kept its speed.
 * Nobody waits for this, and it may fail.
 */
function warmUp(session: SessionRow) {
  const done = (async () => {
    const call = { role: "warmup" as const, system: await systemFor(session), user: "ROLE: warmup", packVersion: session.packVersion };
    const time = async (n: number) => {
      const once = () => callModel({ ...call, affinityKey: affinityKey(session, n) });
      await once(); // fills the cache, so it says little about the key
      return { n, ms: (await once()).record.totalMs };
    };
    const tried = await Promise.allSettled(Array.from({ length: CACHE_KEYS }, (_, n) => time(n)));
    const worked = tried.flatMap((t) => (t.status === "fulfilled" ? [t.value] : []));
    for (const t of tried) if (t.status === "rejected") console.error("prompt warm-up failed:", (t.reason as Error).message);
    if (!worked.length) return;
    const best = worked.reduce((a, b) => (b.ms < a.ms ? b : a));
    await db.update(sessions).set({ cacheKey: best.n }).where(eq(sessions.id, session.id));
  })();
  state.warm.set(session.id, { at: Date.now(), done });
}
/** For tests: settles when the warm-up is over. */
export const warmedUp = (sessionId: string) => state.warm.get(sessionId)?.done;

/** The session is `who`'s. Studying a catalog course also puts it in their collection. */
export async function createSession(courseId: string, who: OwnerId = null): Promise<SessionView> {
  await recoverInterrupted();
  const course = await first(db.select({ ownerId: courses.ownerId, catalog: courses.catalog }).from(courses).where(eq(courses.id, courseId)).limit(1));
  if (!course || !canSee(course.ownerId, who)) throw new HttpError(404, "This course doesn't exist.");
  const pack = await packFor(courseId);
  const [session] = await db.insert(sessions)
    .values({ id: newId("s"), courseId, packVersion: pack.version, p2: "", createdAt: Date.now(), ownerId: who }).returning();
  if (course.catalog && who) await shelve(courseId, who);
  await addTrunk(session.id, courseId);
  warmUp(session);
  return sessionView(session.id);
}

export async function refreshSession(id: string): Promise<SessionView> {
  const session = await getSession(id);
  const { version } = await packFor(session.courseId);
  await addTrunk(id, session.courseId);
  if (version !== session.packVersion) {
    await db.update(sessions).set({ packVersion: version }).where(eq(sessions.id, id));
    warmUp(await getSession(id));
  }
  return sessionView(id);
}

/** `who`'s study sessions in this course, newest first. */
export async function listSessions(courseId: string, who: OwnerId = null) {
  return db.select({ id: sessions.id, createdAt: sessions.createdAt }).from(sessions)
    .where(and(eq(sessions.courseId, courseId), visibleTo(sessions.ownerId, who))).orderBy(desc(sessions.createdAt), desc(sql`rowid`));
}

async function savedAsks(sessionId: string): Promise<SavedAsk[]> {
  return (await db.select().from(events).where(eq(events.sessionId, sessionId)).orderBy(asc(events.createdAt), asc(sql`rowid`)))
    .map(({ id, nodeId, ask, createdAt }) => ({
      eventId: id, nodeId, source: ask.source, preset: ask.preset, question: ask.question, selection: ask.selection, createdAt,
    }));
}

/** Only new slides are the student's to take. The same slides written up for a newer kit are simply used from now on. */
async function upToDate(session: SessionRow): Promise<{ session: SessionRow; newSlides: boolean }> {
  const latest = await packFor(session.courseId);
  if (latest.version === session.packVersion) {
    if (Date.now() - (state.warm.get(session.id)?.at ?? 0) > WARM_MS) warmUp(session);
    return { session, newSlides: false };
  }
  const own = await packFor(session.courseId, session.packVersion);
  if (latest.json.records.length > own.json.records.length) return { session, newSlides: true };
  await db.update(sessions).set({ packVersion: latest.version }).where(eq(sessions.id, session.id));
  const moved = await getSession(session.id);
  warmUp(moved);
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
  return {
    id, courseId: course.id, courseTitle: course.title, packVersion: session.packVersion,
    updateAvailable: newSlides,
    tokens: pack.json.style,
    nodes: [...rows.filter((n) => n.kind === "trunk"), ...rows.filter((n) => n.kind === "branch")]
      .map((n) => ({ ...toTreeNode(n, byNode.get(n.id)), ...(n.slideId && { html: html.get(n.slideId) ?? "" }) })),
    asks: await savedAsks(id), lessons: await currentLessons(id), places: await placesIn(id), prefs: await getPrefs(session.ownerId),
  };
}
