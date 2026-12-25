// Fireworks, and whatever speaks its format (the stand-in, scripts/stand-in-model.ts). MODEL_PROVIDER=fireworks turns it on.
import OpenAI from "openai";
import type { CallOptions } from "../model";
import { waitOf, wordsOf, type Limits, type PerRole, type Piece, type Provider } from "./types";

// "auto" is the Nexus router: it picks an open model per request. Our plan rejects pinned model ids (403).
const model = () => process.env.FIREWORKS_MODEL || "auto";
// Reasoning is off everywhere: it doubles latency and eats max_tokens before the answer starts.
const EFFORT = "none";

const LIMITS: PerRole<Limits & { temperature: number }> = {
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
  read_page: { maxTokens: 4_000, timeoutMs: 45_000, temperature: 0.3 },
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

const num = (v: unknown) => (v === undefined || v === null || Number.isNaN(Number(v)) ? null : Number(v));

async function* ask(opts: CallOptions, limits: Limits, signal: AbortSignal): AsyncGenerator<Piece> {
  const stream = await fw().chat.completions.create(
    {
      model: model(),
      messages: [{ role: "system", content: opts.system }, {
        role: "user",
        // The picture comes after the text, so the cached part of the prompt stays the same.
        content: opts.picture
          ? [{ type: "text", text: opts.user }, { type: "image_url", image_url: { url: opts.picture } }]
          : opts.user,
      }],
      stream: true,
      stream_options: { include_usage: true }, // without this, auto sends no usage at all
      max_tokens: limits.maxTokens,
      temperature: LIMITS[opts.role].temperature,
      reasoning_effort: EFFORT,
      prompt_cache_key: opts.affinityKey,
      ...(opts.schema && {
        response_format: { type: "json_schema" as const, json_schema: { name: opts.role, schema: opts.schema } },
      }),
      ...({ perf_metrics_in_response: true } as object), // Fireworks extension
    },
    { signal },
  );
  let usage: OpenAI.CompletionUsage | undefined;
  let perf: Record<string, unknown> = {};
  try {
    for await (const chunk of stream) {
      const ext = chunk as unknown as { perf_metrics?: Record<string, unknown>; fireworks_perf_metrics?: Record<string, unknown> };
      perf = ext.perf_metrics ?? ext.fireworks_perf_metrics ?? perf;
      usage = chunk.usage ?? usage;
      const text = chunk.choices[0]?.delta?.content ?? undefined;
      const end = chunk.choices[0]?.finish_reason;
      if (text || end || chunk.model) yield { model: chunk.model, ...(text && { text }), ...(end && { isFull: end === "length" }) };
    }
  } catch (e) {
    // What breaks here is the connection, and is said so.
    throw new OpenAI.APIConnectionError({ message: e instanceof Error ? e.message : undefined, cause: e instanceof Error ? e : undefined });
  }
  yield {
    tokens: {
      prompt: num(usage?.prompt_tokens), written: num(usage?.completion_tokens),
      cached: num(usage?.prompt_tokens_details?.cached_tokens ?? perf["cached-prompt-tokens"]),
    },
    server: { firstWordS: num(perf["server-time-to-first-token"]), allS: num(perf["server-processing-time"]) },
  };
}

export const fireworks: Provider = {
  limits: ({ role }) => LIMITS[role],
  effort: () => EFFORT,
  isHim: () => true,
  cacheKeys: 4,
  cacheMs: 10 * 60_000,
  ask,
  troubleOf: (e) => {
    const { status } = e as { status?: number };
    return e instanceof OpenAI.APIError || status !== undefined ? { status, text: wordsOf(e), retryAfterMs: waitOf(e) } : null;
  },
};
