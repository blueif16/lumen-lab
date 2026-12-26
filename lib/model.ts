// The one way to the language model. Which company runs it is MODEL_PROVIDER's to say: Claude (lib/providers/claude.ts) unless it
// is "fireworks" (lib/providers/fireworks.ts). What a role asks for, what it gets back, trying again, outages and the call log
// are the same for both. Server-side only.
import { calls, db } from "./db";
import { newId } from "./ids";
import { provider } from "./providers";
import type { Piece } from "./providers/types";
import { asking, failed, isAway, known, ServiceError, worked, worthRetrying, type Trouble } from "./service";
import { current, mark, note } from "./timing";
import type { CallRecord, CallRole } from "./types";

export interface CallOptions {
  role: CallRole;
  /** P0 + P1 + P2. Must be byte-identical across calls that should share the cache. */
  system: string;
  /** `ROLE: <name>` line plus the task. */
  user: string;
  /** A data: URL. */
  picture?: string | null;
  /** `${courseId}:${sessionId}`, or `${courseId}:ingest` during ingestion. */
  affinityKey: string;
  /** JSON schema for structured output (use z.toJSONSchema). */
  schema?: Record<string, unknown>;
  onDelta?: (text: string) => void;
  /** The model has begun to answer. Its first word may come seconds later: some think first. */
  onBegin?: () => void;
  /** What it writes has to work and nobody is waiting for its first word: it may think longer. */
  isCareful?: boolean;
  signal?: AbortSignal;
  eventId?: string;
  nodeKey?: string;
  packVersion?: number;
  /** Made only to find out whether the model works (lib/service.ts): asked once, and given up on soon. */
  check?: boolean;
}
export interface CallResult {
  text: string;
  record: CallRecord;
}

const CHECK_TIMEOUT_MS = 5_000;
/** While the model is known not to answer, a call gets this long to begin instead of all of its time. The page has stopped waiting by then. */
const DOUBTFUL_MS = 8_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Its time was up. */
class TimedOut extends Error {
  constructor(readonly hadBegun: boolean) { super("timed out"); }
}
const troubleOf = (e: unknown): Trouble | null => (e instanceof TimedOut ? { text: e.message } : provider().troubleOf(e));

/**
 * Streams one call. Retries once on 429, 5xx, timeouts and network errors, but never after text has been passed to onDelta,
 * and never where it can't help: when the plan is over, or while the model is known to be away (lib/service.ts). An error
 * that is the model's fault and not the request's is a ServiceError.
 */
export async function callModel(opts: CallOptions): Promise<CallResult> {
  // Filling the cache of a model that isn't there helps nobody.
  const away = known("model");
  if (opts.role === "warmup" && !opts.check && isAway(away)) throw new ServiceError("model", away, undefined, "not asked: it is away", false);
  for (let attempt = 0; ; attempt++) {
    let emitted = false, answered = false;
    try {
      return await attemptCall(opts, attempt, known("model") === "unreachable", () => { answered = true; emitted = !!opts.onDelta; });
    } catch (e) {
      // Whoever asked took it back.
      if (opts.signal?.aborted) throw e;
      const trouble = troubleOf(e);
      if (!trouble) throw e;
      // It had begun to answer, so it's there.
      const theirs = answered ? null : await failed("model", trouble, { cause: e, sure: opts.check });
      // What had begun and didn't get to its end in all that time wouldn't the second time either.
      if (attempt > 0 || emitted || opts.check || (e instanceof TimedOut && e.hadBegun) || !worthRetrying("model", trouble)) throw theirs ?? e;
      await sleep(300 + Math.random() * 200);
    }
  }
}

async function attemptCall(opts: CallOptions, retries: number, isDoubtful: boolean, onAnswer: () => void): Promise<CallResult> {
  const by = provider(), limits = by.limits(opts);
  const over = new AbortController(), timeout = over.signal;
  const timers = [setTimeout(() => over.abort(), opts.check ? CHECK_TIMEOUT_MS : limits.timeoutMs)];
  if (isDoubtful) timers.push(setTimeout(() => { if (beganMs === null) over.abort(); }, DOUBTFUL_MS));
  const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;
  const heard = asking("model");
  const t0 = performance.now(), began = Date.now();
  const timing = current();
  // Until it began to answer, and until the first word of the answer.
  let beganMs: number | null = null, ttft: number | null = null;
  let text = "", servedModel = "", isFull = false;
  let tokens: Piece["tokens"], server: Piece["server"];

  const finishRecord = (status: CallRecord["status"], error: string | null): CallRecord => {
    const totalMs = performance.now() - t0;
    const written = tokens?.written ?? null;
    const record: CallRecord = {
      id: newId("call"), createdAt: Date.now(), eventId: opts.eventId ?? null, role: opts.role,
      nodeKey: opts.nodeKey ?? null, servedModel, affinityKey: opts.affinityKey, packVersion: opts.packVersion ?? null,
      promptTokens: tokens?.prompt ?? null, cachedPromptTokens: tokens?.cached ?? null, completionTokens: written,
      savedHourTokens: tokens?.savedHour ?? null, savedMinutesTokens: tokens?.savedMinutes ?? null,
      clientTtftMs: ttft, serverTtftS: server?.firstWordS ?? null, totalMs, serverProcessingS: server?.allS ?? null,
      outputTps: written && ttft !== null && totalMs > ttft ? (written - (tokens?.thought ?? 0)) / ((totalMs - ttft) / 1000) : null,
      reasoningEffort: by.effort(opts), retries, status, error,
    };
    // The request's timing (lib/timing.ts): each call's time, its wait for the first word, the provider's own part of that
    // wait where it says so, and how much of the prompt was cached.
    note("model", totalMs, true, timing);
    if (ttft !== null) note("model.ttft", ttft, true, timing);
    if (record.serverTtftS !== null) note("model.gpu", record.serverTtftS * 1000, true, timing);
    if (record.promptTokens) note("model.cached%", (100 * (record.cachedPromptTokens ?? 0)) / record.promptTokens, true, timing);
    const save = async () => {
      try { await db.insert(calls).values(record); } catch (e) { console.error("telemetry write failed", e); }
    };
    setImmediate(() => void save());
    return record;
  };

  try {
    for await (const piece of by.ask(opts, limits, signal)) {
      servedModel ||= piece.model ?? "";
      isFull = piece.isFull ?? isFull;
      tokens = piece.tokens ?? tokens;
      server = piece.server ?? server;
      if (beganMs === null) { beganMs = performance.now() - t0; heard(); opts.onBegin?.(); }
      if (!piece.text) continue;
      if (ttft === null) { ttft = performance.now() - t0; mark("model", timing); onAnswer(); }
      text += piece.text;
      opts.onDelta?.(piece.text);
    }
    // Stopped in the middle, an answer just ends, and half of it isn't one.
    opts.signal?.throwIfAborted();
    if (timeout.aborted) throw new TimedOut(beganMs !== null);
    if (by.isHim(opts)) worked("model", began, beganMs ?? undefined);
    return { text, record: finishRecord(isFull && opts.role !== "warmup" ? "truncated" : "ok", null) };
  } catch (e) {
    finishRecord(timeout.aborted ? "timeout" : "error", String((e as Error).message ?? e).slice(0, 500));
    // Stopped in the middle, the SDKs say only that it was stopped.
    throw timeout.aborted && !opts.signal?.aborted ? new TimedOut(beganMs !== null) : e;
  } finally {
    heard();
    for (const timer of timers) clearTimeout(timer);
  }
}
