import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskError, createSseParser, parseAskEvent, streamAsk, type SseMessage, readAll } from "../../lib/client/ask-stream";
import type { AskStreamEvent } from "../../lib/types";
import { askOn } from "./fixtures";

const bytes = (s: string) => new TextEncoder().encode(s);
const wire = (e: AskStreamEvent) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`;

function parse(chunks: Uint8Array[]): SseMessage[] {
  const out: SseMessage[] = [];
  const parser = createSseParser((m) => out.push(m));
  for (const c of chunks) parser.push(c);
  parser.end();
  return out;
}

const events: AskStreamEvent[] = [
  { type: "accepted", eventId: "e1" },
  { type: "lesson.failed", nodeId: "正在回答 · Answering 🧠" },
  { type: "answer.delta", answerId: "a", text: "Größe → 梯度消失 👩‍🏫\n\nline two" },
  { type: "done", eventId: "e1" },
];
const expected = events.map((e) => ({ event: e.type, data: JSON.stringify(e) }));

describe("the SSE parser", () => {
  const body = bytes(events.map(wire).join(""));

  it("gives the same events wherever the body is cut in two, even inside a character", () => {
    for (let i = 0; i <= body.length; i++) expect(parse([body.slice(0, i), body.slice(i)])).toEqual(expected);
  });

  it.each([1, 2, 3, 5, 7, 64])("gives the same events in chunks of %i bytes", (size) => {
    const chunks = [];
    for (let i = 0; i < body.length; i += size) chunks.push(body.slice(i, i + size));
    expect(parse(chunks)).toEqual(expected);
  });

  it("reads \\r\\n and \\r line endings, cut anywhere", () => {
    for (const ending of ["\r\n", "\r"]) {
      const other = bytes(events.map(wire).join("").replaceAll("\n", ending));
      for (let i = 0; i <= other.length; i++) expect(parse([other.slice(0, i), other.slice(i)])).toEqual(expected);
    }
  });

  it("joins data lines, skips comments and unknown fields, and drops an event that was cut off", () => {
    const text = ": keep-alive\n\nid: 7\nevent: x\ndata: one\ndata:two\ndata\n\n:\n\ndata: {\"half\":";
    expect(parse([bytes(text)])).toEqual([{ event: "x", data: "one\ntwo\n" }]);
  });
});

it("ignores events it doesn't know and data that isn't an event", () => {
  expect(parseAskEvent({ event: "x", data: '{"type":"done","eventId":"e"}' })).toEqual({ type: "done", eventId: "e" });
  for (const data of ["", "{", "null", "3", '{"type":"toString"}', '{"type":"later"}', "[]"]) {
    expect(parseAskEvent({ event: "x", data })).toBeNull();
  }
});

describe("asking", () => {
  const body = (chunks: string[], end: "close" | "error" | "hang" = "close") => new ReadableStream<Uint8Array>({
    start(c) {
      for (const x of chunks) c.enqueue(bytes(x));
      if (end === "close") c.close();
      if (end === "error") c.error(new TypeError("network error"));
    },
  });
  const run = async (respond: (init: RequestInit) => Promise<Response>, silenceMs?: number) => {
    const seen: string[] = [];
    const error = await streamAsk("s 1", askOn("n4"), {
      onEvent: (e) => seen.push(e.type), silenceMs,
      fetch: ((_url: string, init: RequestInit) => respond(init)) as typeof fetch,
    }).then(() => null, (e: unknown) => e);
    return { seen, kind: error && (error as AskError).kind, error };
  };

  it("finishes on done, even when the server leaves the connection open", async () => {
    const r = await run(async () => new Response(body(events.map(wire), "hang")));
    expect(r).toMatchObject({ error: null, seen: ["accepted", "lesson.failed", "answer.delta", "done"] });
  });

  it("tells a 429 from other refusals", async () => {
    expect((await run(async () => new Response("{}", { status: 429 }))).kind).toBe("tooMany");
    expect((await run(async () => new Response("{}", { status: 409 }))).kind).toBe("rejected");
    expect((await run(async () => { throw new TypeError("Failed to fetch"); })).kind).toBe("rejected");
  });

  it("says lost, not rejected, once the server has accepted the question", async () => {
    expect((await run(async () => new Response(body([wire(events[0])])))).kind).toBe("lost");
    expect((await run(async () => new Response(body([])))).kind).toBe("rejected");
    const broken = new ReadableStream<Uint8Array>({
      pull(c) {
        if (this.sent) c.error(new TypeError("network error"));
        else { this.sent = true; c.enqueue(bytes(wire(events[0]))); }
      },
    } as UnderlyingDefaultSource<Uint8Array> & { sent?: boolean });
    expect((await run(async () => new Response(broken))).kind).toBe("lost");
  });

  it("gives up on a connection that has gone silent", async () => {
    const r = await run(async (init) => {
      const stream = body([wire(events[0])], "hang");
      const reader = stream.getReader();
      return new Response(new ReadableStream<Uint8Array>({
        async start(c) {
          init.signal!.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
          c.enqueue((await reader.read()).value!);
        },
      }));
    }, 30);
    expect(r.kind).toBe("lost");
  });

  describe("while the server thinks", () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    /** Sends what it's told to, at that second, and is never closed. */
    const timed = (init: RequestInit, plan: [seconds: number, text: string][]) => new Response(new ReadableStream<Uint8Array>({
      start(c) {
        init.signal!.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
        for (const [at, text] of plan) setTimeout(() => { if (!init.signal!.aborted) c.enqueue(bytes(text)); }, at * 1000);
      },
    }));
    const beats = (n: number): [number, string][] => Array.from({ length: n }, (_, i) => [2 * (i + 1), ": still here\n\n"]);
    const ends = async (asked: ReturnType<typeof run>) => {
      const t0 = Date.now();
      let r: Awaited<typeof asked> | null = null;
      void asked.then((x) => { r = x; });
      while (!r && Date.now() - t0 < 60_000) await vi.advanceTimersByTimeAsync(100);
      return { ...r!, after: Math.round((Date.now() - t0) / 1000) };
    };

    it("waits as long as it takes when the server says that it's still there", async () => {
      const r = await ends(run(async (init) => timed(init, [[0, wire(events[0])], ...beats(14), [29, wire(events.at(-1)!)]])));
      expect(r).toMatchObject({ error: null, seen: ["accepted", "done"], after: 29 });
    });

    it("says lost 6 s after the last sign of life, though nobody closed the connection", async () => {
      expect(await ends(run(async (init) => timed(init, [[0, wire(events[0])], ...beats(2)])))).toMatchObject({ kind: "lost", after: 10 });
    });

    it("gives a server that has to start first longer than that", async () => {
      const r = await ends(run(async (init) => { await new Promise((next) => setTimeout(next, 15_000)); return timed(init, [[0, wire(events[0])], [1, wire(events.at(-1)!)]]); }));
      expect(r).toMatchObject({ error: null, after: 16 });
    });
  });
});

describe("reading a stream to its end (the board)", () => {
  it("throws when it goes silent or breaks, and ends when it's closed", async () => {
    const got: number[] = [];
    const push = (x: Uint8Array) => void got.push(x.length);
    const stream = (then: (c: ReadableStreamDefaultController<Uint8Array>) => void) => new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes("abc")); then(c); } });
    await expect(readAll(stream(() => {}), push, 20)).rejects.toThrow("The connection broke.");
    await expect(readAll(stream((c) => c.error(new TypeError("network error"))), push, 20)).rejects.toThrow("network error");
    await expect(readAll(stream((c) => c.close()), push, 20)).resolves.toBeUndefined();
    expect(got).toEqual([3, 3]);
  });
});
