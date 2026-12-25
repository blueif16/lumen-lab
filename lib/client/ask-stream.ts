// POST an AskEvent and read the Server-Sent Events that come back on the same response.
// EventSource can't POST, so the body is parsed here by hand.
import type { AskEvent, AskStreamEvent, LessonRequest, LessonStreamEvent } from "../types";
import { look, noteNotNow } from "./away";

export interface SseMessage {
  event: string;
  data: string;
}

/** Feed it bytes split anywhere: between lines, between \r and \n, or in the middle of a character. */
export function createSseParser(onMessage: (m: SseMessage) => void) {
  const decoder = new TextDecoder();
  let buffer = "";
  let event = "";
  let data: string[] = [];

  const line = (text: string) => {
    if (text === "") {
      if (data.length) onMessage({ event: event || "message", data: data.join("\n") });
      event = "";
      data = [];
      return;
    }
    const colon = text.indexOf(":");
    if (colon === 0) return; // a comment, used as a heartbeat
    const field = colon < 0 ? text : text.slice(0, colon);
    const value = colon < 0 ? "" : text.slice(colon + 1).replace(/^ /, "");
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  };

  const drain = (final: boolean) => {
    for (;;) {
      const end = buffer.search(/[\r\n]/);
      if (end < 0) return;
      // A \r at the very end may be half of \r\n, so wait for the next chunk.
      if (buffer[end] === "\r" && end === buffer.length - 1 && !final) return;
      const width = buffer[end] === "\r" && buffer[end + 1] === "\n" ? 2 : 1;
      const text = buffer.slice(0, end);
      buffer = buffer.slice(end + width);
      line(text);
    }
  };

  return {
    push(chunk: Uint8Array) {
      buffer += decoder.decode(chunk, { stream: true });
      drain(false);
    },
    /** An event that was cut off before its blank line is dropped, as the SSE standard says. */
    end() {
      buffer += decoder.decode();
      drain(true);
      buffer = "";
      data = [];
    },
  };
}

const TYPES: Record<AskStreamEvent["type"], true> = {
  accepted: true,
  "answer.started": true, "answer.delta": true, "answer.done": true,
  "slide.started": true, "slide.ready": true, "slide.failed": true, "lesson.changed": true, "lesson.started": true, "lesson.step": true, "lesson.ready": true, "lesson.failed": true,
  error: true, done: true,
};

export function parseAskEvent(m: SseMessage): AskStreamEvent | null {
  try {
    const value: unknown = JSON.parse(m.data);
    if (typeof value !== "object" || value === null) return null;
    const type = (value as { type?: unknown }).type;
    return typeof type === "string" && Object.hasOwn(TYPES, type) ? (value as AskStreamEvent) : null;
  } catch {
    return null;
  }
}

/**
 * tooMany:  429, more than 10 questions in a minute, or, with `words` for them, all they may ask for now.
 * rejected: the server said no, or couldn't be reached, so nothing was started.
 * lost:     the connection broke after the server took the question. The work goes on there and is
 *           saved, so the caller should pick the results up from the session instead of asking again.
 */
export type AskErrorKind = "tooMany" | "rejected" | "lost";
export class AskError extends Error {
  constructor(readonly kind: AskErrorKind, message: string, readonly notNow?: NotNow) {
    super(message);
    this.name = "AskError";
  }
}

/** For the answer to begin: a server that has to start first takes a few seconds. */
const BEGIN_MS = 45_000;
/**
 * From then on the server says something at least every 2 s (lib/sessions.ts, BEAT_MS). Silence past this means that the
 * connection is dead, also when nobody closed it. On production 2 of 93 answers were saved and never came (Dec 21).
 */
const SILENCE_MS = 6000;

/** Hands on what comes in until the stream ends. Throws when the connection has died: it broke, or it went silent. */
export async function readAll(body: ReadableStream<Uint8Array>, push: (chunk: Uint8Array) => void, silenceMs = SILENCE_MS): Promise<void> {
  const reader = body.getReader();
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silence = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("The connection broke.")), silenceMs); });
    const { value, done } = await Promise.race([reader.read(), silence]).finally(() => clearTimeout(timer))
      .catch((e: unknown) => { void reader.cancel().catch(() => {}); throw e; });
    if (done) return;
    push(value);
  }
}

interface PostOptions {
  /** Says whether this was the last one. */
  onMessage: (m: SseMessage) => boolean;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  /** For both: until the answer begins, and between two signs of life. */
  silenceMs?: number;
}
/** What the server says to the student when they've used up what they may ask for now, and when they can ask again (NotToday, lib/budget.ts). */
export interface NotNow { words: string; opensAt: number }
export async function notNowOf(res: Response): Promise<NotNow | undefined> {
  if (res.status !== 429) return undefined;
  const body = (await res.json().catch(() => null)) as { error?: unknown; opensAt?: unknown } | null;
  return typeof body?.error === "string" && typeof body.opensAt === "number" ? { words: body.error, opensAt: body.opensAt } : undefined;
}
export const notNowWords = async (res: Response): Promise<string | undefined> => (await notNowOf(res))?.words;

/**
 * POSTs, and reads the events until the last one. Resolves to the status and whether that one came, with `notNow` when the
 * server said why not now. Throws when the connection breaks.
 */
export async function postForEvents(url: string, body: unknown, { onMessage, signal, fetch: send = fetch, silenceMs }: PostOptions): Promise<{ status: number; finished: boolean; notNow?: NotNow }> {
  const abort = new AbortController();
  const stop = () => abort.abort();
  signal?.addEventListener("abort", stop);
  if (signal?.aborted) stop();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = (next = silenceMs ?? SILENCE_MS) => {
    clearTimeout(timer);
    timer = setTimeout(stop, next);
  };
  try {
    heard(silenceMs ?? BEGIN_MS);
    const res = await send(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify(body),
      signal: abort.signal,
    });
    if (!res.ok || !res.body) return { status: res.ok ? 502 : res.status, finished: false, notNow: await notNowOf(res) };
    heard();
    let finished = false;
    const parser = createSseParser((m) => { if (!finished) finished = onMessage(m); });
    const reader = res.body.getReader();
    while (!finished) {
      const { value, done: closed } = await reader.read();
      if (closed) {
        parser.end();
        break;
      }
      heard();
      parser.push(value);
    }
    void reader.cancel().catch(() => {});
    return { status: res.status, finished };
  } finally {
    signal?.removeEventListener("abort", stop);
    clearTimeout(timer);
  }
}

export interface AskStreamOptions {
  onEvent: (e: AskStreamEvent) => void;
  /** Stops listening. The server finishes the work all the same. */
  signal?: AbortSignal;
  fetch?: typeof fetch;
  silenceMs?: number;
}

/** That something didn't work. */
const FAILURES: ReadonlySet<AskStreamEvent["type"]> = new Set(["error", "lesson.failed", "slide.failed"]);

/**
 * Resolves after `done`. Anything else throws an AskError. A failure, and what comes after it, is handed on once it's known
 * whether he can think at all (./away.ts), because that decides what is said about it.
 */
export async function streamAsk(sessionId: string, ask: AskEvent, { onEvent, ...options }: AskStreamOptions): Promise<void> {
  let accepted = false;
  let held: Promise<void> | null = null;
  const fail = (why: string) => new AskError(accepted ? "lost" : "rejected", why);
  const onMessage = (m: SseMessage) => {
    const e = parseAskEvent(m);
    if (!e) return false;
    if (e.type === "accepted") accepted = true;
    if (held || FAILURES.has(e.type)) held = (held ?? look().then(() => {})).then(() => onEvent(e));
    else onEvent(e);
    return e.type === "done";
  };
  const { status, finished, notNow } = await postForEvents(`/api/sessions/${encodeURIComponent(sessionId)}/ask`, ask, { ...options, onMessage })
    .catch(async (err: unknown) => {
      if (!accepted && !options.signal?.aborted) await look();
      throw fail(err instanceof Error ? err.message : String(err));
    });
  await held;
  if (status === 429) throw new AskError("tooMany", "Too many questions", notNow);
  if (status >= 400) {
    await look();
    throw new AskError("rejected", `The server answered ${status}`);
  }
  if (!finished) throw fail("The connection closed before the work was finished");
}

/* ---------- lessons ---------- */

const LESSON_TYPES: Record<LessonStreamEvent["type"], true> = { "lesson.started": true, "lesson.step": true, "lesson.ready": true, "lesson.failed": true };
export function parseLessonEvent(m: SseMessage): LessonStreamEvent | null {
  try {
    const value = JSON.parse(m.data) as LessonStreamEvent | null;
    return value && Object.hasOwn(LESSON_TYPES, value.type) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Resolves once the lesson is there or has failed. Throws when it broke off. `final`: trying again won't help, because the
 * server has understood the request and won't do it.
 */
export class LessonError extends Error {
  constructor(readonly final: boolean, message: string) {
    super(message);
    this.name = "LessonError";
  }
}
/** As with a question, a failure is told once it's known whether he can think at all. */
export async function streamLesson(sessionId: string, request: LessonRequest, { onEvent, ...options }: Omit<AskStreamOptions, "onEvent"> & { onEvent: (e: LessonStreamEvent) => void }): Promise<void> {
  let failure: LessonStreamEvent | null = null;
  const onMessage = (m: SseMessage) => {
    const e = parseLessonEvent(m);
    if (!e) return false;
    if (e.type === "lesson.failed") failure = e;
    else onEvent(e);
    return e.type === "lesson.ready" || e.type === "lesson.failed";
  };
  const { status, finished, notNow } = await postForEvents(`/api/sessions/${encodeURIComponent(sessionId)}/lessons`, request, { ...options, onMessage })
    .catch(async (err: unknown) => {
      if (!options.signal?.aborted) await look();
      throw err;
    });
  if (notNow) {
    noteNotNow(request.nodeId, notNow.words);
    throw new LessonError(true, "Not now");
  }
  if (failure || !finished) await look();
  if (failure) onEvent(failure);
  if (status >= 400) throw new LessonError(status < 500 && status !== 429, `The server answered ${status}`);
  if (!finished) throw new LessonError(false, "The connection closed before the lesson was finished");
}
