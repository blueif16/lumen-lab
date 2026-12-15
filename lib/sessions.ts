// Study sessions: the branch tree in SQLite, and the session path (P2) that goes into prompts.
import { copy } from "./copy";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { answers, courses, db, events, nodes, sessions, slides } from "./db";
import { callModel } from "./fireworks";
import { newId } from "./ids";
import { getPack } from "./ingest/pack";
import { childLabel } from "./labels";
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

// Route bundles and hot reloads can load this module more than once, so per-process state lives on globalThis.
const state = ((globalThis as unknown as { __learneaseSessions?: { recovered: boolean; asks: Map<string, number[]> } })
  .__learneaseSessions ??= { recovered: false, asks: new Map<string, number[]>() });

/** Whatever was still being made when the server stopped can't finish any more. Marks it failed, so it can be retried. */
export function recoverInterrupted() {
  if (state.recovered) return;
  state.recovered = true;
  db.transaction((tx) => {
    tx.update(nodes).set({ status: "failed", error: "interrupted" }).where(eq(nodes.status, "pending")).run();
    tx.update(answers).set({ status: "failed" }).where(eq(answers.status, "streaming")).run();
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

export function getNode(id: string): NodeRow {
  recoverInterrupted();
  const row = db.select().from(nodes).where(eq(nodes.id, id)).get();
  if (!row) throw new HttpError(404, "This slide doesn't exist.");
  return row;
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
  const { brief, ...node } = row;
  void brief; // written for the builder, not for the student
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

export const affinityKey = (s: SessionRow) => `${s.courseId}:${s.id}`;
export const systemFor = (s: SessionRow) =>
  buildSystem({ sessionId: s.id, courseId: s.courseId, packVersion: s.packVersion, p2: s.p2 });

/** SQLite does the joining, so two agents that finish together both get their line in. */
export function appendPath(sessionId: string, line: string) {
  db.update(sessions).set({ p2: sql`${sessions.p2} || ${line}` }).where(eq(sessions.id, sessionId)).run();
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
  const pack = getPack(courseId, version);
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

/** Puts the session's prompt into the cache before the first question. Nobody waits for it, and it may fail. */
function warmUp(session: SessionRow) {
  void callModel({
    role: "warmup", system: systemFor(session), user: "ROLE: warmup", affinityKey: affinityKey(session),
    packVersion: session.packVersion,
  }).catch((e) => console.error("prompt warm-up failed:", (e as Error).message));
}

export function createSession(courseId: string): SessionView {
  recoverInterrupted();
  if (!db.select({ id: courses.id }).from(courses).where(eq(courses.id, courseId)).get()) {
    throw new HttpError(404, "This course doesn't exist.");
  }
  const pack = packFor(courseId);
  const session = db.insert(sessions)
    .values({ id: newId("s"), courseId, packVersion: pack.version, p2: "", createdAt: Date.now() }).returning().get();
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

export function listSessions(courseId: string) {
  return db.select({ id: sessions.id, createdAt: sessions.createdAt }).from(sessions)
    .where(eq(sessions.courseId, courseId)).orderBy(desc(sessions.createdAt), desc(sql`rowid`)).all();
}

function savedAsks(sessionId: string): SavedAsk[] {
  return db.select().from(events).where(eq(events.sessionId, sessionId)).orderBy(asc(events.createdAt), asc(sql`rowid`)).all()
    .map(({ id, nodeId, ask, createdAt }) => ({
      eventId: id, nodeId, source: ask.source, preset: ask.preset, question: ask.question, selection: ask.selection, createdAt,
    }));
}

export function sessionView(id: string): SessionView {
  const session = getSession(id);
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
    updateAvailable: course.latestPackVersion > session.packVersion,
    tokens: pack.json.style,
    nodes: [...rows.filter((n) => n.kind === "trunk"), ...rows.filter((n) => n.kind === "branch")]
      .map((n) => ({ ...toTreeNode(n, byNode.get(n.id)), ...(n.slideId && { html: html.get(n.slideId) ?? "" }) })),
    asks: savedAsks(id),
  };
}
