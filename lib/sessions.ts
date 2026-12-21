// Study sessions: the branch tree in SQLite, and the session path (P2) that goes into prompts.
import { copy } from "./copy";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { canSee, visibleTo, type OwnerId } from "./account/owner";
import { shelve } from "./account/shelf";
import { currentLessons, placesIn } from "./agents/lesson-store";
import { answers, courses, db, events, lessons, nodes, sessions, slides } from "./db";
import { callModel } from "./fireworks";
import { newId } from "./ids";
import { getPack, latestPack } from "./ingest/pack";
import { childLabel } from "./labels";
import { getPrefsSync, learningOfSync } from "./prefs";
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

// Route bundles and hot reloads can load this module more than once, so per-process state lives on globalThis.
interface State { recovered: boolean; asks: Map<string, number[]>; warm: Map<string, { at: number; done: Promise<void> }> }
const state: State = ((globalThis as unknown as { __learneaseSessions?: State })
  .__learneaseSessions ??= { recovered: false, asks: new Map(), warm: new Map() });

/**
 * Whatever was still being made when the server stopped can't finish any more. Marks it failed, so it can be retried.
 * A lesson keeps the steps it had, as it does when its call breaks off.
 */
export function recoverInterrupted() {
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

export function getSession(id: string): SessionRow {
  recoverInterrupted();
  const row = db.select().from(sessions).where(eq(sessions.id, id)).get();
  if (!row) throw new HttpError(404, "This study session doesn't exist.");
  return row;
}

/** A study session `who` may open: their own, or the install's own. Anyone else's is as if it didn't exist. */
export function ownSession(id: string, who: OwnerId): SessionRow {
  const row = getSession(id);
  if (!canSee(row.ownerId, who)) throw new HttpError(404, "This study session doesn't exist.");
  return row;
}

export function getNode(id: string): NodeRow {
  recoverInterrupted();
  const row = db.select().from(nodes).where(eq(nodes.id, id)).get();
  if (!row) throw new HttpError(404, "This slide doesn't exist.");
  return row;
}

export const isInSession = (sessionId: string, nodeId: string): boolean =>
  !!db.select({ id: nodes.id }).from(nodes).where(and(eq(nodes.id, nodeId), eq(nodes.sessionId, sessionId))).get();

/** A slide of this session that can be worked on. */
export function readyNode(sessionId: string, nodeId: string): NodeRow {
  const node = getNode(nodeId);
  if (node.sessionId !== sessionId) throw new HttpError(404, "This slide isn't part of this study session.");
  if (node.status !== "ready") throw new HttpError(409, "This slide isn't ready yet.");
  return node;
}

export function getAnswer(id: string): AnswerRow {
  recoverInterrupted();
  const row = db.select().from(answers).where(eq(answers.id, id)).get();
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

export function treeNode(id: string): TreeNode {
  const own = db.select().from(answers).where(eq(answers.nodeId, id)).orderBy(asc(answers.createdAt)).all();
  return toTreeNode(getNode(id), own.map(toAnswer));
}

export function updateNode(id: string, set: Partial<NodeRow>): TreeNode {
  db.update(nodes).set(set).where(eq(nodes.id, id)).run();
  return treeNode(id);
}

export const affinityKey = (s: SessionRow, n = s.cacheKey) => `${s.courseId}:${s.id}${n ? `:${n}` : ""}`;
/**
 * Every role's system prompt in a session: the lesson, answers, slides, boards and their jobs. Built again for every call, so
 * a change in how the owner likes to learn counts from the next one.
 */
export const systemFor = (s: SessionRow) =>
  buildSystem({ sessionId: s.id, courseId: s.courseId, packVersion: s.packVersion, p2: s.p2, learning: learningOfSync(s.ownerId) });

/** SQLite does the joining, so two agents that finish together both get their line in. */
export function appendPath(sessionId: string, line: string) {
  db.update(sessions).set({ p2: sql`${sessions.p2} || ${line}` }).where(eq(sessions.id, sessionId)).run();
}

/** Takes back the last line that says exactly this. What comes before it stays in the cache, and that is nearly everything. */
export function takeFromPath(sessionId: string, line: string) {
  const { p2 } = getSession(sessionId);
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
export function addBranch(b: NewBranch, inSameTransaction?: (node: NodeRow) => void): TreeNode {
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

function packFor(courseId: string, version?: number) {
  const pack = version ? getPack(courseId, version) : latestPack(courseId);
  if (!pack) throw new HttpError(409, "This course isn't ready yet. Wait until its slides are done.");
  return pack;
}

/** One trunk node for every ready slide that doesn't have one yet. */
function addTrunk(sessionId: string, courseId: string) {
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
  const call = { role: "warmup" as const, system: systemFor(session), user: "ROLE: warmup", packVersion: session.packVersion };
  const time = async (n: number) => {
    const once = () => callModel({ ...call, affinityKey: affinityKey(session, n) });
    await once(); // fills the cache, so it says little about the key
    return { n, ms: (await once()).record.totalMs };
  };
  const done = Promise.allSettled(Array.from({ length: CACHE_KEYS }, (_, n) => time(n))).then((tried) => {
    const worked = tried.flatMap((t) => (t.status === "fulfilled" ? [t.value] : []));
    for (const t of tried) if (t.status === "rejected") console.error("prompt warm-up failed:", (t.reason as Error).message);
    if (!worked.length) return;
    const best = worked.reduce((a, b) => (b.ms < a.ms ? b : a));
    db.update(sessions).set({ cacheKey: best.n }).where(eq(sessions.id, session.id)).run();
  });
  state.warm.set(session.id, { at: Date.now(), done });
}
/** For tests: settles when the warm-up is over. */
export const warmedUp = (sessionId: string) => state.warm.get(sessionId)?.done;

/** The session is `who`'s. Studying a catalog course also puts it in their collection. */
export function createSession(courseId: string, who: OwnerId = null): SessionView {
  recoverInterrupted();
  const course = db.select({ ownerId: courses.ownerId, catalog: courses.catalog }).from(courses).where(eq(courses.id, courseId)).get();
  if (!course || !canSee(course.ownerId, who)) throw new HttpError(404, "This course doesn't exist.");
  const pack = packFor(courseId);
  const session = db.insert(sessions)
    .values({ id: newId("s"), courseId, packVersion: pack.version, p2: "", createdAt: Date.now(), ownerId: who }).returning().get();
  if (course.catalog && who) shelve(courseId, who);
  addTrunk(session.id, courseId);
  warmUp(session);
  return sessionView(session.id);
}

export function refreshSession(id: string): SessionView {
  const session = getSession(id);
  const { version } = packFor(session.courseId);
  addTrunk(id, session.courseId);
  if (version !== session.packVersion) {
    db.update(sessions).set({ packVersion: version }).where(eq(sessions.id, id)).run();
    warmUp(getSession(id));
  }
  return sessionView(id);
}

/** `who`'s study sessions in this course, newest first. */
export function listSessions(courseId: string, who: OwnerId = null) {
  return db.select({ id: sessions.id, createdAt: sessions.createdAt }).from(sessions)
    .where(and(eq(sessions.courseId, courseId), visibleTo(sessions.ownerId, who))).orderBy(desc(sessions.createdAt), desc(sql`rowid`)).all();
}

function savedAsks(sessionId: string): SavedAsk[] {
  return db.select().from(events).where(eq(events.sessionId, sessionId)).orderBy(asc(events.createdAt), asc(sql`rowid`)).all()
    .map(({ id, nodeId, ask, createdAt }) => ({
      eventId: id, nodeId, source: ask.source, preset: ask.preset, question: ask.question, selection: ask.selection, createdAt,
    }));
}

/** Only new slides are the student's to take. The same slides written up for a newer kit are simply used from now on. */
function upToDate(session: SessionRow): { session: SessionRow; newSlides: boolean } {
  const latest = packFor(session.courseId);
  if (latest.version === session.packVersion) {
    if (Date.now() - (state.warm.get(session.id)?.at ?? 0) > WARM_MS) warmUp(session);
    return { session, newSlides: false };
  }
  const own = packFor(session.courseId, session.packVersion);
  if (latest.json.records.length > own.json.records.length) return { session, newSlides: true };
  db.update(sessions).set({ packVersion: latest.version }).where(eq(sessions.id, session.id)).run();
  const moved = getSession(session.id);
  warmUp(moved);
  return { session: moved, newSlides: false };
}

export function sessionView(id: string): SessionView {
  const { session, newSlides } = upToDate(getSession(id));
  const course = db.select().from(courses).where(eq(courses.id, session.courseId)).get();
  if (!course) throw new HttpError(404, "This course doesn't exist.");
  const pack = packFor(session.courseId, session.packVersion);

  const html = new Map(db.select({ id: slides.id, html: slides.html }).from(slides)
    .where(eq(slides.courseId, session.courseId)).all().map((s) => [s.id, s.html]));
  const byNode = new Map<string, Answer[]>();
  for (const a of db.select().from(answers).where(eq(answers.sessionId, id)).orderBy(asc(answers.createdAt)).all()) {
    byNode.set(a.nodeId, [...(byNode.get(a.nodeId) ?? []), toAnswer(a)]);
  }
  const rows = db.select().from(nodes).where(eq(nodes.sessionId, id)).orderBy(asc(nodes.order)).all();
  return {
    id, courseId: course.id, courseTitle: course.title, packVersion: session.packVersion,
    updateAvailable: newSlides,
    tokens: pack.json.style,
    nodes: [...rows.filter((n) => n.kind === "trunk"), ...rows.filter((n) => n.kind === "branch")]
      .map((n) => ({ ...toTreeNode(n, byNode.get(n.id)), ...(n.slideId && { html: html.get(n.slideId) ?? "" }) })),
    asks: savedAsks(id), lessons: currentLessons(id), places: placesIn(id), prefs: getPrefsSync(session.ownerId),
  };
}
