// Claude, through Anthropic's own API: what he thinks with unless MODEL_PROVIDER says otherwise. Sonnet does what the student
// hears, sees and works with; Haiku does the short work behind it, which has to be quick and is most of the calls.
//
// Three things are different from the format the rest of the app was built on (docs/design/model.md):
//   - The shape of a reply is said in the prompt, not held by the API. There, an object whose keys the shape leaves open comes
//     back as {} without an error, and that is every widget's `data`. It also gives each shape a cache of its own, and
//     nine tenths of most prompts are the course that all roles share. Every caller checks its reply anyway.
//   - The cache knows whole pieces only, and pays off only for what stays the same. So a session's prompt goes out in its parts
//     (lib/prompts/parts.ts), the ones that most calls share first.
//   - It thinks before it writes, and that counts as writing: the limits have room for it.
import Anthropic from "@anthropic-ai/sdk";
import type { CallOptions } from "../model";
import { partsOf } from "../prompts/parts";
import type { Trouble } from "../service";
import { waitOf, wordsOf, type Limits, type PerRole, type Piece, type Provider } from "./types";

const MODELS = { sonnet: "claude-sonnet-5-6", haiku: "claude-haiku-5-5" } as const;
interface Role extends Limits {
  model: keyof typeof MODELS;
  effort: "low" | "medium" | "high";
  /** The student waits for his first word. */
  isWaitedFor?: boolean;
}

// All that shares a session's prompt on one model has the same effort: another one is another cache.
const ROLES: PerRole<Role> = {
  /* what the student hears and sees */
  live: { model: "sonnet", effort: "low", maxTokens: 8_000, timeoutMs: 30_000, isWaitedFor: true },
  lesson: { model: "sonnet", effort: "low", maxTokens: 8_000, timeoutMs: 45_000, isWaitedFor: true },
  lesson_change: { model: "sonnet", effort: "low", maxTokens: 4_000, timeoutMs: 20_000, isWaitedFor: true },
  board: { model: "sonnet", effort: "low", maxTokens: 16_000, timeoutMs: 90_000, isWaitedFor: true },
  slide_builder: { model: "sonnet", effort: "low", maxTokens: 16_000, timeoutMs: 60_000 },
  repair: { model: "sonnet", effort: "low", maxTokens: 16_000, timeoutMs: 60_000 },
  map_plan: { model: "sonnet", effort: "medium", maxTokens: 16_000, timeoutMs: 100_000 },
  read_page: { model: "sonnet", effort: "low", maxTokens: 8_000, timeoutMs: 45_000 },
  map_slide: { model: "sonnet", effort: "medium", maxTokens: 16_000, timeoutMs: 60_000 },
  /* the short work behind it */
  router: { model: "haiku", effort: "low", maxTokens: 4_000, timeoutMs: 8_000 },
  answer: { model: "haiku", effort: "low", maxTokens: 4_000, timeoutMs: 15_000 },
  digest: { model: "haiku", effort: "low", maxTokens: 4_000, timeoutMs: 30_000 },
  course_summary: { model: "haiku", effort: "medium", maxTokens: 8_000, timeoutMs: 45_000 },
  // Puts a session's prompt in Sonnet's cache. Haiku reads the same prompt for a twentieth of the price, so it needs none.
  warmup: { model: "sonnet", effort: "low", maxTokens: 0, timeoutMs: 15_000 },
};
/** A widget has to work when it is there, and the student goes on with him while it is made: more thought, and more time. */
const CAREFUL = { effort: "medium", maxTokens: 32_000, timeoutMs: 150_000, isWaitedFor: false } as const;
const roleOf = ({ role, isCareful }: CallOptions): Role => ({
  ...ROLES[role], ...(isCareful && CAREFUL),
});

let client: Anthropic | undefined;
// Takes ANTHROPIC_API_KEY, or on your own computer the sign-in of Anthropic's command line. Retries are ours, so they can be logged.
const claude = () => (client ??= new Anthropic({ maxRetries: 0 }));

/* ---------- what goes out ---------- */

const text = (words: string): Anthropic.Beta.BetaTextBlockParam => ({ type: "text", text: words });
/** Everything up to here is kept that long, and as long again each time it is used. For an hour it costs 2 times a read without the cache, for five minutes 1.25 times, and then a twentieth. */
const kept = (words: string, ttl: "1h" | "5m"): Anthropic.Beta.BetaTextBlockParam => ({ ...text(words), cache_control: { type: "ephemeral", ttl } });

const shapeOf = (schema: Record<string, unknown>) => `

# The shape of your reply

Reply with one JSON object that fits this JSON Schema and with nothing else: no words before or after it, no code fence. Give every required key, also when its value is null or an empty list. Where the schema leaves an object open, its keys are the ones described above for that kind of thing, and it is never left empty.

${JSON.stringify(schema)}`;

/**
 * Sonnet 5.6 always thinks first, at the lowest effort for four seconds and more. These are Anthropic's own words against that
 * ("Prompting Claude Sonnet 5.6", Reduce thinking). Dec 25, the same 12 real requests with and without them: his first
 * sentence came after 1.9 s and not 6.6 for an answer, 3.0 and not 6.2 for a lesson, 1.5 and not 7.5 on a board, and what he said was as good.
 * Haiku without thinking takes 1 s, and told the student the very mistake the question was about.
 */
const AT_ONCE = `

Use absolutely minimal thinking, however long or hard the request is. Go on instinct and reply immediately. Even one line of thinking is a noticeable delay. The one exception is arithmetic that takes several steps: always work that out in your thinking, using only numbers. Your reply should still be complete.`;

/**
 * What most calls share comes first; a change in one piece makes all that follow it new. The student's own part and a board's
 * log change with nearly every call and are short (about 120 and 500 tokens, against 14,000 for the rules, 12,000 for a course
 * and 23,000 for the board's manual), so they come last and aren't kept. An hour for the rest: played through with our 1,009
 * recorded calls, the fixed part comes to 0.6 cents a call, with five minutes to 0.8, and without the cache to 5.9.
 */
function systemFor(opts: CallOptions): Anthropic.Beta.BetaTextBlockParam[] {
  const { system, schema } = opts, last = roleOf(opts).isWaitedFor ? AT_ONCE : "";
  const parts = partsOf(system), shape = schema ? shapeOf(schema) : "";
  if (!parts) return [kept(system, "5m"), ...(shape ? [kept(shape, "5m")] : []), ...(last ? [text(last)] : [])];
  const { rules, course, manual, own, log } = parts;
  return [...[rules, course, manual, shape].filter(Boolean).map((part) => kept(part, "1h")), text(own + log + last)];
}

function pictureOf(url: string): Anthropic.Beta.BetaImageBlockParam {
  const [, media, data] = /^data:(image\/(?:png|jpeg|gif|webp));base64,([\w+/=\s]+)$/.exec(url) ?? [];
  if (!data) throw new Error("the picture isn't a data: URL of a PNG, JPEG, GIF or WebP");
  return { type: "image", source: { type: "base64", media_type: media as Anthropic.Beta.BetaBase64ImageSource["media_type"], data } };
}

/* ---------- what comes back ---------- */

/**
 * Passes on a reply's JSON object and nothing around it: some callers read it as it is. The model writes the brackets itself, and
 * after a step with a question it now and then closes one more than it opened, with the rest of the lesson still to come (Dec 25:
 * 6 of 48 lessons). A bracket that doesn't fit the one that is open closes nothing, so it's left out, and the object goes on.
 */
export function onlyObject(): (chunk: string) => string {
  const open: ("}" | "]")[] = [];
  let isInString = false, isEscaped = false, isOver = false;
  return (chunk) => {
    let out = "";
    for (const ch of chunk) {
      if (isOver || (!open.length && ch !== "{")) continue;
      if (isEscaped) isEscaped = false;
      else if (isInString) [isEscaped, isInString] = [ch === "\\", ch !== '"'];
      else if (ch === '"') isInString = true;
      else if (ch === "{" || ch === "[") open.push(ch === "{" ? "}" : "]");
      else if (ch === "}" || ch === "]") {
        if (open.at(-1) !== ch) continue;
        open.pop();
        isOver = !open.length;
      }
      out += ch;
    }
    return out;
  };
}

const tokensOf = (u: Anthropic.Beta.BetaUsage) => {
  const cached = u.cache_read_input_tokens ?? 0;
  return {
    prompt: (u.input_tokens ?? 0) + cached + (u.cache_creation_input_tokens ?? 0), cached,
    savedHour: u.cache_creation?.ephemeral_1h_input_tokens ?? null, savedMinutes: u.cache_creation?.ephemeral_5m_input_tokens ?? null,
  };
};

/** Only reads the prompt into the cache. No room at all for an answer is how Claude is asked for that; it can't be streamed. */
async function* fill(opts: CallOptions, signal: AbortSignal): AsyncGenerator<Piece> {
  const { model, effort } = roleOf(opts);
  const { model: by, usage } = await claude().beta.messages.create({
    model: MODELS[model], max_tokens: 0, output_config: { effort }, system: systemFor(opts), messages: [{ role: "user", content: opts.user }],
  }, { signal });
  yield { model: by, tokens: { ...tokensOf(usage), written: 0 } };
}

async function* ask(opts: CallOptions, limits: Limits, signal: AbortSignal): AsyncGenerator<Piece> {
  const { model, effort } = roleOf(opts);
  if (opts.role === "warmup") return yield* fill(opts, signal);
  const stream = await claude().beta.messages.create({
    model: MODELS[model], max_tokens: limits.maxTokens, stream: true, output_config: { effort },
    system: systemFor(opts),
    messages: [{ role: "user", content: [...(opts.picture ? [pictureOf(opts.picture)] : []), text(opts.user)] }],
    // What Sonnet's safety check turns down by mistake is answered by the Sonnet before it, in the same call. Haiku has no such thing.
    ...(model === "sonnet" && { fallbacks: "default" as const, betas: ["server-side-fallback-2026-07-01"] }),
  }, { signal });
  const clean = opts.schema ? onlyObject() : (chunk: string) => chunk;
  const tokens = { prompt: null as number | null, cached: null as number | null, written: null as number | null, thought: null as number | null, savedHour: null as number | null, savedMinutes: null as number | null };
  for await (const e of stream) {
    if (e.type === "message_start") {
      Object.assign(tokens, tokensOf(e.message.usage));
      // Said at once, because a call that is stopped is paid for too.
      yield { model: e.message.model, tokens: { ...tokens } };
    } else if (e.type === "content_block_delta" && e.delta.type === "text_delta") {
      const words = clean(e.delta.text);
      if (words) yield { text: words };
    } else if (e.type === "message_delta") {
      tokens.written = e.usage.output_tokens;
      tokens.thought = e.usage.output_tokens_details?.thinking_tokens ?? null;
      const why = e.delta.stop_reason;
      yield { tokens, isFull: why === "max_tokens" || why === "model_context_window_exceeded" };
      // Not an outage: it's about this one request, so whoever asked treats it like an answer that can't be used.
      if (why === "refusal") throw new Error(`the model declined this${e.delta.stop_details?.type === "refusal" && e.delta.stop_details.category ? ` (${e.delta.stop_details.category})` : ""}`);
    }
  }
}

/** An error that comes in the middle of an answer has no status, only its name. */
const STATUS: Record<string, number> = { rate_limit_error: 429, overloaded_error: 529, api_error: 500, timeout_error: 504, billing_error: 402, authentication_error: 401, permission_error: 403, not_found_error: 404, invalid_request_error: 400 };

export const claudeApi: Provider = {
  limits: (opts) => roleOf(opts),
  effort: (opts) => roleOf(opts).effort,
  // The two have limits and outages of their own, and only Sonnet's stop him from speaking.
  isHim: (opts) => roleOf(opts).model === "sonnet",
  cacheKeys: 1,
  cacheMs: 60 * 60_000,
  ask,
  troubleOf(e): Trouble | null {
    if (e instanceof Anthropic.CredentialsError) return { status: 401, text: "ANTHROPIC_API_KEY is not set (see .env.example)" };
    if (!(e instanceof Anthropic.APIError)) return null;
    const words = wordsOf(e), status = e.status ?? STATUS[e.type ?? ""];
    // No credits left comes as a mistake in the request, and stands until somebody pays.
    return { status: status === 400 && /credit balance|usage limits?\b/i.test(words) ? 402 : status, text: words, retryAfterMs: waitOf(e) };
  },
};
