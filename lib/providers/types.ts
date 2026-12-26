// What a company that runs a language model has to be able to do for lib/model.ts. Everything else (which role asks for what,
// trying again, outages, the call log) is the same whoever answers.
import type { CallOptions } from "../model";
import type { Trouble } from "../service";
import type { CallRole } from "../types";

/** What a role gets. maxTokens: with what the model thinks before it writes, where it does. timeoutMs: for the whole call. */
export interface Limits { maxTokens: number; timeoutMs: number }

/** One piece of an answer as it comes in. A piece without text says that it has begun, or how it went. */
export interface Piece {
  text?: string;
  /** The model that answers. */
  model?: string;
  /** It ended because there was no more room. */
  isFull?: boolean;
  /** prompt: all of it, with what came out of the cache. written: with what it thought. saved: what was put in the cache, for an hour
   *  and for five minutes, where the company says so. */
  tokens?: { prompt: number | null; cached: number | null; written: number | null; thought?: number | null; savedHour?: number | null; savedMinutes?: number | null };
  /** The provider's own times, in seconds, where it says them. */
  server?: { firstWordS: number | null; allS: number | null };
}

export interface Provider {
  limits: (opts: CallOptions) => Limits;
  /** How much it thinks before it answers, for the call log. */
  effort: (opts: CallOptions) => string;
  /** Under how many keys a session's prompt is put in the cache, to keep the one that answers fastest. */
  cacheKeys: number;
  /** How long the cache keeps a prompt that nobody uses. */
  cacheMs: number;
  /** Whether this call says that he is there: that it is the model the student waits for. */
  isHim: (opts: CallOptions) => boolean;
  /** One call. Throws the company's own errors; nothing is tried again here. */
  ask: (opts: CallOptions, limits: Limits, signal: AbortSignal) => AsyncIterable<Piece>;
  /** What an error says about the model as a service. null: nothing, it's a mistake in our own code and no outage. */
  troubleOf: (e: unknown) => Trouble | null;
}

/** For every role the same, or one role after the other. */
export type PerRole<T> = Record<CallRole, T>;

/** The seconds a "retry-after" header asks us to wait, in ms. */
export function waitOf(e: unknown): number | null {
  const wait = Number((e as { headers?: Headers }).headers?.get?.("retry-after") ?? NaN);
  return Number.isNaN(wait) ? null : wait * 1000;
}
/** An error's words without the status the SDKs put in front. */
export const wordsOf = (e: unknown) => (e as Error)?.message?.replace(/^\d{3} /, "");
