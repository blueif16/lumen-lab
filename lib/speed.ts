// How fast it was, from what the app writes down about every question and every model call. The overlay, the speed page and
// the benchmark all read their numbers here, so they can't disagree.
import { and, asc, desc, eq, gte, isNotNull } from "drizzle-orm";
import { calls, db, events, first, nodes } from "./db";
import type { CallRole, EventTimings, Preset } from "./types";

export interface Spread {
  n: number;
  /** Half are at most this. */
  p50: number | null;
  /** Nine in ten are at most this. */
  p90: number | null;
}
type Maybe = number | null | undefined;

export function spread(values: Maybe[]): Spread {
  const sorted = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  const at = (share: number) => (sorted.length ? sorted[Math.ceil(share * sorted.length) - 1] : null);
  return { n: sorted.length, p50: at(0.5), p90: at(0.9) };
}

/* ---------- questions ---------- */

type EventRow = typeof events.$inferSelect;
type NodeRow = typeof nodes.$inferSelect;
type CallRow = typeof calls.$inferSelect;

/**
 * When the student first had something to look at. A slide counts once it is on screen, which is after its check in the
 * browser. Questions from before that was recorded count from when the slide left the server.
 */
export function firstSeen(t: EventTimings, slides: Pick<NodeRow, "shownMs">[]): number | null {
  const shown = slides.flatMap((s) => s.shownMs ?? []);
  const times = [...(t.firstAnswerMs === null ? [] : [t.firstAnswerMs]), ...shown];
  return times.length ? Math.min(...times) : t.firstVisibleMs;
}

interface Asked { event: EventRow & { timings: EventTimings }; slides: NodeRow[] }

async function finished(where: ReturnType<typeof eq>): Promise<Asked[]> {
  const rows = await db.select().from(events).where(and(where, isNotNull(events.timings))).orderBy(asc(events.createdAt));
  const bySession = new Map<string, NodeRow[]>();
  for (const sessionId of new Set(rows.map((e) => e.sessionId))) {
    bySession.set(sessionId, await db.select().from(nodes).where(and(eq(nodes.sessionId, sessionId), isNotNull(nodes.eventId))));
  }
  const slidesOf = (e: EventRow) => bySession.get(e.sessionId)!.filter((n) => n.eventId === e.id && n.status !== "pending");
  return rows.map((e) => ({ event: e as Asked["event"], slides: slidesOf(e) }));
}

export interface QuestionSpeed {
  /** Only questions the router had to plan. A button alone needs no plan. */
  plan: Spread;
  firstSeen: Spread;
  slideShown: Spread;
  /** Slides that came out as designed: not failed, and not the plain version that stands in for a broken one. */
  slides: { n: number; good: number; repaired: number };
}

function questionSpeed(asked: Asked[]): QuestionSpeed {
  const slides = asked.flatMap((a) => a.slides);
  return {
    plan: spread(asked.filter(({ event }) => !["preset", "direct"].includes(event.timings.planSource)).map(({ event }) => event.timings.routerMs)),
    firstSeen: spread(asked.map(({ event, slides }) => firstSeen(event.timings, slides))),
    slideShown: spread(slides.map((s) => s.shownMs)),
    slides: {
      n: slides.length, good: slides.filter((s) => s.status === "ready" && !s.fallback).length, repaired: slides.filter((s) => s.repairs > 0).length,
    },
  };
}

/* ---------- the last question, call by call ---------- */

export interface CallBar {
  id: string;
  role: CallRole;
  /** A slide's label, such as "4.a". */
  slide: string | null;
  model: string;
  /** In ms from the moment the server got the question. */
  start: number;
  firstWord: number | null;
  end: number;
  tokens: number | null;
  tokensPerSecond: number | null;
  /** Share of the prompt that was already in the cache. */
  cached: number | null;
  failed: boolean;
}

export interface SessionSpeed extends QuestionSpeed {
  questions: number;
  last: {
    question: string | null;
    preset: Preset | null;
    running: boolean;
    bars: CallBar[];
    firstSeen: number | null;
    /** When the last of its slides was on screen. */
    slideShown: number | null;
  } | null;
}

const share = (cached: Maybe, all: Maybe) => (typeof cached === "number" && all ? cached / all : null);

function bar(c: CallRow, askedAt: number): CallBar {
  const start = Math.max(0, c.createdAt - c.totalMs - askedAt); // a call is written down when it ends
  return {
    id: c.id, role: c.role, slide: c.role === "slide_builder" || c.role === "repair" ? c.nodeKey : null, model: c.servedModel,
    start, firstWord: c.clientTtftMs === null ? null : start + c.clientTtftMs, end: start + c.totalMs,
    tokens: c.completionTokens, tokensPerSecond: c.outputTps, cached: share(c.cachedPromptTokens, c.promptTokens), failed: c.status !== "ok",
  };
}

export async function sessionSpeed(sessionId: string): Promise<SessionSpeed> {
  const asked = await finished(eq(events.sessionId, sessionId));
  const last = await first(db.select().from(events).where(eq(events.sessionId, sessionId)).orderBy(desc(events.createdAt)).limit(1));
  const own = asked.find((a) => a.event.id === last?.id);
  const shown = own?.slides.flatMap((s) => s.shownMs ?? []) ?? [];
  return {
    ...questionSpeed(asked), questions: asked.length,
    last: last ? {
      question: last.ask.question, preset: last.ask.preset, running: !own,
      bars: (await db.select().from(calls).where(eq(calls.eventId, last.id))).map((c) => bar(c, last.createdAt)).sort((a, b) => a.start - b.start),
      firstSeen: own ? firstSeen(own.event.timings, own.slides) : null,
      slideShown: shown.length ? Math.max(...shown) : null,
    } : null,
  };
}

/* ---------- everything since a moment ---------- */

export interface CallGroup {
  name: string;
  calls: number;
  failed: number;
  firstWord: Spread;
  total: Spread;
  tokensPerSecond: Spread;
  /** Share of all prompt tokens that came from the cache. */
  cached: number | null;
}

/** The order of the work, which is also the order to read the table in. */
// "router" and "answer" are from before "live" did the work of both.
const ROLES: CallRole[] = ["live", "router", "answer", "slide_builder", "repair", "lesson", "lesson_change", "warmup", "digest", "course_summary", "map_plan", "read_page", "map_slide", "board"];

function group(name: string, rows: CallRow[]): CallGroup {
  const ok = rows.filter((c) => c.status === "ok");
  const counted = ok.filter((c) => c.cachedPromptTokens !== null && c.promptTokens);
  const sum = (of: "cachedPromptTokens" | "promptTokens") => counted.reduce((n, c) => n + c[of]!, 0);
  return {
    name, calls: rows.length, failed: rows.length - ok.length,
    firstWord: spread(ok.map((c) => c.clientTtftMs)), total: spread(ok.map((c) => c.totalMs)), tokensPerSecond: spread(ok.map((c) => c.outputTps)),
    cached: share(sum("cachedPromptTokens"), sum("promptTokens")),
  };
}

export interface SpeedReport extends QuestionSpeed { questions: number; byRole: (CallGroup & { name: CallRole })[]; byModel: CallGroup[] }

export async function speedReport(since = 0): Promise<SpeedReport> {
  const asked = await finished(gte(events.createdAt, since));
  const rows = await db.select().from(calls).where(gte(calls.createdAt, since));
  const models = [...new Set(rows.map((c) => c.servedModel))].filter(Boolean); // a call that never got through has no model
  return {
    ...questionSpeed(asked), questions: asked.length,
    byRole: ROLES.map((role) => ({ ...group(role, rows.filter((c) => c.role === role)), name: role })).filter((g) => g.calls),
    byModel: models.map((m) => group(m, rows.filter((c) => c.servedModel === m))).sort((a, b) => b.calls - a.calls),
  };
}

/** What the PRD asks for, as the number half of all questions should stay under. */
export const TARGETS = { plan: 1000, firstSeen: 1500, slideShown: 5000, goodSlides: 0.95 } as const;
