import { describe, expect, it } from "vitest";
import { AskError, createSseParser, parseAskEvent, streamAsk, type SseMessage } from "../../lib/client/ask-stream";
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
});
