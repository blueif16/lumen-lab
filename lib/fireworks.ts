// The only place that talks to Fireworks. Server-side only.
import OpenAI from "openai";
import { calls, db } from "./db";
import { newId } from "./ids";
import { asking, failed, isAway, known, ServiceError, worked, worthRetrying, type Trouble } from "./service";
import { current, mark, note } from "./timing";
import type { CallRecord, CallRole } from "./types";

// "auto" is the Nexus router: it picks an open model per request. Our plan rejects pinned model ids (403).
const MODEL = process.env.FIREWORKS_MODEL || "auto";
// Reasoning is off everywhere: it doubles latency and eats max_tokens before the answer starts.
const EFFORT = "none";

const LIMITS: Record<CallRole, { maxTokens: number; timeoutMs: number; temperature: number }> = {
  router: { maxTokens: 900, timeoutMs: 8_000, temperature: 0 },
  answer: { maxTokens: 600, timeoutMs: 15_000, temperature: 0.4 },
  slide_builder: { maxTokens: 5_000, timeoutMs: 20_000, temperature: 0.4 },
  repair: { maxTokens: 5_000, timeoutMs: 20_000, temperature: 0.2 },
  digest: { maxTokens: 700, timeoutMs: 20_000, temperature: 0.2 },
  course_summary: { maxTokens: 2_000, timeoutMs: 30_000, temperature: 0.2 },
  live: { maxTokens: 2_500, timeoutMs: 15_000, temperature: 0.3 },
  lesson: { maxTokens: 1_600, timeoutMs: 15_000, temperature: 0.4 },
  lesson_change: { maxTokens: 900, timeoutMs: 12_000, temperature: 0.3 },
  warmup: { maxTokens: 1, timeoutMs: 15_000, temperature: 0 },
  map_plan: { maxTokens: 4_000, timeoutMs: 45_000, temperature: 0.3 },
  map_slide: { maxTokens: 5_000, timeoutMs: 30_000, temperature: 0.4 },
  // A turn may write a lab's script among its items.
  board: { maxTokens: 8_000, timeoutMs: 45_000, temperature: 0.4 },
};

let client: OpenAI | undefined;
function fw() {
  const apiKey = process.env.FIREWORKS_API_KEY;
  // As the provider would say it: without a key the answer is no until somebody sets one.
  if (!apiKey) throw Object.assign(new Error("FIREWORKS_API_KEY is not set (see .env.example)"), { status: 401 });
  return (client ??= new OpenAI({
    apiKey,
    baseURL: process.env.FIREWORKS_BASE_URL || "https://api.fireworks.ai/inference/v1",
    maxRetries: 0, // retries are ours, so they can be logged
  }));
}

export interface CallOptions {
  role: CallRole;
  /** P0 + P1 + P2. Must be byte-identical across calls that should share the cache. */
  system: string;
  /** `ROLE: <name>` line plus the task. */
  user: string;
  /** A data: URL, sent after the text so the cached part of the prompt stays the same. */
  picture?: string | null;
  /** `${courseId}:${sessionId}`, or `${courseId}:ingest` during ingestion. */
  affinityKey: string;
  /** JSON schema for structured output (use z.toJSONSchema). */
  schema?: Record<string, unknown>;
  onDelta?: (text: string) => void;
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

const num = (v: unknown) => (v === undefined || v === null || Number.isNaN(Number(v)) ? null : Number(v));
const CHECK_TIMEOUT_MS = 5_000;
/** While the model is known not to answer, the first word of a call gets this long instead of all of its time. The page has stopped waiting by then. */
const DOUBTFUL_MS = 8_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Its answer, piece by piece. What breaks here is the connection, and is said so. */
async function* pieces<T>(stream: AsyncIterable<T>): AsyncGenerator<T> {
  try {
    yield* stream;
  } catch (e) {
    throw new OpenAI.APIConnectionError({ message: e instanceof Error ? e.message : undefined, cause: e instanceof Error ? e : undefined });
  }
}

/** What an error says about the model as a service. null: nothing, it's a mistake in our own code and no outage. */
const troubleOf = (e: unknown): Trouble | null => {
  const { status, headers } = e as { status?: number; headers?: Headers };
  if (!(e instanceof OpenAI.APIError) && status === undefined) return null;
  const wait = Number(headers?.get?.("retry-after") ?? NaN);
  return { status, text: (e as Error)?.message?.replace(/^\d{3} /, ""), retryAfterMs: Number.isNaN(wait) ? null : wait * 1000 };
};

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
      if (attempt > 0 || emitted || opts.check || !worthRetrying("model", trouble)) throw theirs ?? e;
      await sleep(300 + Math.random() * 200);
    }
  }
}

async function attemptCall(opts: CallOptions, retries: number, isDoubtful: boolean, onAnswer: () => void): Promise<CallResult> {
  const limit = LIMITS[opts.role];
  const over = new AbortController(), timeout = over.signal;
  const timers = [setTimeout(() => over.abort(), opts.check ? CHECK_TIMEOUT_MS : limit.timeoutMs)];
  if (isDoubtful) timers.push(setTimeout(() => { if (ttft === null) over.abort(); }, DOUBTFUL_MS));
  const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;
  const heard = asking("model");
  const t0 = performance.now(), began = Date.now();
  const timing = current();
  let ttft: number | null = null;
  let text = "", servedModel = "", finish = "";
  let usage: OpenAI.CompletionUsage | undefined;
  let perf: Record<string, unknown> = {};

  const finishRecord = (status: CallRecord["status"], error: string | null): CallRecord => {
    const totalMs = performance.now() - t0;
    const completionTokens = num(usage?.completion_tokens);
    const record: CallRecord = {
      id: newId("call"), createdAt: Date.now(), eventId: opts.eventId ?? null, role: opts.role,
      nodeKey: opts.nodeKey ?? null, servedModel, affinityKey: opts.affinityKey, packVersion: opts.packVersion ?? null,
      promptTokens: num(usage?.prompt_tokens),
      cachedPromptTokens: num(usage?.prompt_tokens_details?.cached_tokens ?? perf["cached-prompt-tokens"]),
      completionTokens, clientTtftMs: ttft, serverTtftS: num(perf["server-time-to-first-token"]), totalMs,
      serverProcessingS: num(perf["server-processing-time"]),
      outputTps: completionTokens && ttft !== null && totalMs > ttft ? completionTokens / ((totalMs - ttft) / 1000) : null,
      reasoningEffort: EFFORT, retries, status, error,
    };
    // The request's timing (lib/timing.ts): each call's time, its wait for the first word, Fireworks' own part of that wait,
    // and how much of the prompt was cached.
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
    const stream = await fw().chat.completions.create(
      {
        model: MODEL,
        messages: [{ role: "system", content: opts.system }, {
          role: "user",
          content: opts.picture
            ? [{ type: "text", text: opts.user }, { type: "image_url", image_url: { url: opts.picture } }]
            : opts.user,
        }],
        stream: true,
        stream_options: { include_usage: true }, // without this, auto sends no usage at all
        max_tokens: limit.maxTokens,
        temperature: limit.temperature,
        reasoning_effort: EFFORT,
        prompt_cache_key: opts.affinityKey,
        ...(opts.schema && {
          response_format: { type: "json_schema" as const, json_schema: { name: opts.role, schema: opts.schema } },
        }),
        ...({ perf_metrics_in_response: true } as object), // Fireworks extension
      },
      { signal },
    );
    for await (const chunk of pieces(stream)) {
      servedModel ||= chunk.model;
      const ext = chunk as unknown as { perf_metrics?: Record<string, unknown>; fireworks_perf_metrics?: Record<string, unknown> };
      perf = ext.perf_metrics ?? ext.fireworks_perf_metrics ?? perf;
      usage = chunk.usage ?? usage;
      finish = chunk.choices[0]?.finish_reason ?? finish;
      const delta = chunk.choices[0]?.delta?.content;
      if (!delta) continue;
      if (ttft === null) { ttft = performance.now() - t0; mark("model", timing); heard(); onAnswer(); }
      text += delta;
      opts.onDelta?.(delta);
    }
    if (timeout.aborted) throw new OpenAI.APIConnectionTimeoutError({ message: "timed out" });
    worked("model", began, ttft ?? undefined);
    return { text, record: finishRecord(finish === "length" && opts.role !== "warmup" ? "truncated" : "ok", null) };
  } catch (e) {
    finishRecord(timeout.aborted ? "timeout" : "error", String((e as Error).message ?? e).slice(0, 500));
    throw e;
  } finally {
    heard();
    for (const timer of timers) clearTimeout(timer);
  }
}
