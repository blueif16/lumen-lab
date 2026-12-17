// POST an AskEvent and read the Server-Sent Events that come back on the same response.
// EventSource can't POST, so the body is parsed here by hand.
import type { AskEvent, AskStreamEvent } from "../types";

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
  accepted: true, status: true, plan: true,
  "answer.started": true, "answer.delta": true, "answer.done": true,
  "slide.started": true, "slide.ready": true, "slide.failed": true, "lesson.changed": true,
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
 * tooMany:  429, more than 10 questions in a minute.
 * rejected: the server said no, or couldn't be reached, so nothing was started.
 * lost:     the connection broke after the server took the question. The work goes on there and is
 *           saved, so the caller should pick the results up from the session instead of asking again.
 */
export type AskErrorKind = "tooMany" | "rejected" | "lost";
export class AskError extends Error {
  constructor(readonly kind: AskErrorKind, message: string) {
    super(message);
    this.name = "AskError";
  }
}

/** Longer than any model timeout plus its retry. Silence past this means the connection is dead. */
const SILENCE_MS = 45_000;

export interface AskStreamOptions {
  onEvent: (e: AskStreamEvent) => void;
  /** Stops listening. The server finishes the work all the same. */
  signal?: AbortSignal;
  fetch?: typeof fetch;
  silenceMs?: number;
}

/** Resolves after `done`. Anything else throws an AskError. */
export async function streamAsk(sessionId: string, ask: AskEvent, options: AskStreamOptions): Promise<void> {
  const { onEvent, signal, fetch: send = fetch, silenceMs = SILENCE_MS } = options;
  const abort = new AbortController();
  const stop = () => abort.abort();
  signal?.addEventListener("abort", stop);
  let accepted = false;
  let done = false;
  const fail = (why: string) => new AskError(accepted ? "lost" : "rejected", why);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(stop, silenceMs);
  };

  try {
    heard();
    const res = await send(`/api/sessions/${encodeURIComponent(sessionId)}/ask`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify(ask),
      signal: abort.signal,
    });
    if (res.status === 429) throw new AskError("tooMany", "Too many questions in one minute");
    if (!res.ok || !res.body) throw new AskError("rejected", `The server answered ${res.status}`);

    const parser = createSseParser((m) => {
      const e = parseAskEvent(m);
      if (!e || done) return;
      if (e.type === "accepted") accepted = true;
      if (e.type === "done") done = true;
      onEvent(e);
    });
    const reader = res.body.getReader();
    while (!done) {
      const { value, done: closed } = await reader.read();
      if (closed) {
        parser.end();
        break;
      }
      heard();
      parser.push(value);
    }
    if (!done) throw fail("The connection closed before the work was finished");
    void reader.cancel().catch(() => {});
  } catch (err) {
    if (err instanceof AskError) throw err;
    throw fail(err instanceof Error ? err.message : String(err));
  } finally {
    signal?.removeEventListener("abort", stop);
    clearTimeout(timer);
  }
}
