// Claude behind the same callModel(): what goes out, what comes back, and what its errors mean. Against a pretend Anthropic on this machine.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

type Sent = { model: string; max_tokens: number; output_config: { effort: string }; system: { text: string; cache_control?: unknown }[]; messages: { content: { type: string; text?: string; source?: unknown }[] }[]; [k: string]: unknown };
let sent: Sent[] = [], answer: { status: number; body?: unknown; parts?: string[]; stop?: string; breaks?: string };
let server: Server;
beforeAll(async () => {
  server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    sent.push(JSON.parse(raw));
    if (answer.status !== 200) return void res.writeHead(answer.status, { "content-type": "application/json" }).end(JSON.stringify(answer.body));
    if (!sent.at(-1)!.stream) return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "m", type: "message", role: "assistant", content: [], model: sent.at(-1)!.model, stop_reason: "max_tokens", usage: { input_tokens: 1, cache_creation_input_tokens: 99, output_tokens: 0 } }));
    res.writeHead(200, { "content-type": "text/event-stream" });
    const say = (type: string, more: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`);
    say("message_start", { message: { id: "m", type: "message", role: "assistant", content: [], model: sent.at(-1)!.model, usage: { input_tokens: 10, cache_read_input_tokens: 80, cache_creation_input_tokens: 10, cache_creation: { ephemeral_1h_input_tokens: 7, ephemeral_5m_input_tokens: 3 }, output_tokens: 1 } } });
    say("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
    say("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "x" } });
    say("content_block_stop", { index: 0 });
    say("content_block_start", { index: 1, content_block: { type: "text", text: "" } });
    for (const text of answer.parts ?? []) say("content_block_delta", { index: 1, delta: { type: "text_delta", text } });
    if (answer.breaks) return void (say("error", { error: { type: answer.breaks, message: "Overloaded" } }), res.end());
    say("content_block_stop", { index: 1 });
    say("message_delta", { delta: { stop_reason: answer.stop ?? "end_turn", stop_details: answer.stop === "refusal" ? { type: "refusal", category: "bio" } : null }, usage: { output_tokens: 30, output_tokens_details: { thinking_tokens: 20 } } });
    say("message_stop", {});
    res.end();
  });
  await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
  vi.stubEnv("MODEL_PROVIDER", "");
  vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
});
afterAll(() => { server.close(); vi.unstubAllEnvs(); });

const { callModel } = await import("../../lib/model");
const service = await import("../../lib/service");
const { assembleSystem } = await import("../../lib/prompts/build");
const { boardSystem } = await import("../../lib/prompts/board");
const { LEARNING_HEADING } = await import("../../lib/learning");
beforeEach(() => {
  [sent, answer] = [[], { status: 200, parts: ["Hel", "lo"] }];
  service.forgetServices();
  for (const m of ["log", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
const ask = (over: Partial<Parameters<typeof callModel>[0]> = {}) => callModel({ role: "live", system: "s", user: "u", affinityKey: "k", ...over });

it("Sonnet or Haiku by the job, no temperature, and the picture as Claude takes it", async () => {
  const heard: string[] = [];
  const { text, record } = await ask({ onBegin: () => heard.push("begun"), onDelta: (t) => heard.push(t) });
  await ask({ role: "router", picture: "data:image/png;base64,AAAA" });
  expect([text, heard]).toEqual(["Hello", ["begun", "Hel", "lo"]]);
  expect(record).toMatchObject({ status: "ok", servedModel: "claude-sonnet-5-6", promptTokens: 100, cachedPromptTokens: 80, savedHourTokens: 7, savedMinutesTokens: 3, completionTokens: 30, reasoningEffort: "low" });
  expect(sent.map((s) => [s.model, s.fallbacks])).toEqual([["claude-sonnet-5-6", "default"], ["claude-haiku-5-5", undefined]]);
  expect(sent[0]).not.toHaveProperty("temperature");
  expect(sent[1].messages[0].content).toEqual([{ type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }, { type: "text", text: "u" }]);
});

it("what calls share comes first and is kept, for every job alike; the student's own part and the board's log come last", async () => {
  const learning = `${LEARNING_HEADING}\n\nSlowly.`, schema = { type: "object", properties: { a: {} } };
  const session = (path: string) => assembleSystem("The pack.", path, learning);
  await ask({ role: "warmup", system: session("- A line.\n") });
  await ask({ role: "lesson", system: session("- A line.\n"), schema });
  await ask({ role: "board", system: boardSystem(session("- A line.\n"), "- A turn.\n"), schema });
  await ask({ role: "board", system: boardSystem(session("- A line.\n- Another.\n"), "- A turn.\n- And one.\n"), schema });
  const [warm, lesson, board, later] = sent.map((s) => s.system);
  expect(sent[0]).toMatchObject({ max_tokens: 0 });
  expect(sent[0]).not.toHaveProperty("stream");
  expect(warm[1].text).toBe("\n\n# Course pack\n\nThe pack.");
  for (const other of [lesson, board]) expect(other.slice(0, 2)).toEqual(warm.slice(0, 2));
  expect(later.slice(0, 4)).toEqual(board.slice(0, 4)); // a longer path and log leave all that is kept as it was
  expect(board.map((b) => !!b.cache_control)).toEqual([true, true, true, true, false]);
  expect(later[4].text).toMatch(/^\n\n# How this student[^]*Slowly[^]*# Session path[^]*Another\.[^]*On the board so far[^]*And one\.\n\n\nUse absolutely minimal thinking/);
  // Nothing is lost on the way.
  const whole = boardSystem(session("- A line.\n"), "- A turn.\n");
  expect(board.filter((b) => !b.text.includes("The shape of your reply")).reduce((n, b) => n + b.text.split("\n\nUse absolutely")[0].length, 0)).toBe(whole.length);
});

it("of a reply in a shape only the JSON is passed on, whatever stands around it", async () => {
  answer.parts = ["Here it is:\n```json\n{\"a\": \"}\\\"", "{\", \"b\": {}}", "\n```\nDone {x}"];
  let streamed = "";
  const { text } = await ask({ schema: { type: "object" }, onDelta: (t) => { streamed += t; } });
  expect(JSON.parse(text)).toEqual({ a: '}"{', b: {} });
  expect(streamed).toBe(text);
});

it("no room left is a cut-off answer; a refusal is a failed call and no outage", async () => {
  answer.stop = "max_tokens";
  expect((await ask()).record.status).toBe("truncated");
  answer.stop = "refusal";
  const e = await ask().catch((x: unknown) => x as Error);
  expect([(e as Error).message, service.awayFrom(e), sent.length]).toEqual(["the model declined this (bio)", null, 2]);
});

it("an answer its caller stopped in the middle is no answer, and nobody is asked again", async () => {
  const stop = new AbortController();
  const e = await ask({ signal: stop.signal, onDelta: () => stop.abort() }).catch((x: unknown) => x as Error);
  expect([(e as Error).name, sent.length]).toEqual(["AbortError", 1]);
});

it("whether he is there is asked of Sonnet, and Haiku's answers don't say that he is", async () => {
  answer = { status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } };
  await ask().catch(() => {});
  answer = { status: 200, parts: ["Yes."] };
  await ask({ role: "router" });
  expect(service.known("model")).toBe("refused");
  sent = [];
  await ask({ role: "warmup", check: true });
  expect(service.known("model")).toBe("working");
  expect(sent.map((s) => [s.model, s.max_tokens])).toEqual([["claude-sonnet-5-6", 0]]);
});

it("no credits and a wrong key stand until the owner does something; overloaded is tried again", async () => {
  const why = async () => { service.forgetServices(); sent = []; return [service.awayFrom(await ask().catch((x: unknown) => x))?.state, sent.length]; };
  answer = { status: 400, body: { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } } };
  expect(await why()).toEqual(["refused", 1]);
  answer = { status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } };
  expect(await why()).toEqual(["refused", 1]);
  answer = { status: 529, body: { type: "error", error: { type: "overloaded_error", message: "Overloaded" } } };
  expect(await why()).toEqual(["unreachable", 2]);
  answer = { status: 200, breaks: "overloaded_error" };
  expect(await why()).toEqual(["unreachable", 2]);
});

it("a bracket too many in the middle of a reply closes nothing: what comes after it is still heard", async () => {
  const schema = { type: "object", properties: { steps: {} } };
  answer.parts = ['Here: {"steps":[{"say":"Which one? }]","act":{"options":[{"label":"A"}]}}', '}', ',{"say":"This one."}]', '}', "\n```"];
  expect(JSON.parse((await ask({ role: "lesson", schema })).text)).toEqual({ steps: [{ say: "Which one? }]", act: { options: [{ label: "A" }] } }, { say: "This one." }] });
  // One that really broke off isn't made to look whole.
  answer.parts = ['{"steps":[{"say":"Which one?"}'];
  expect((await ask({ role: "lesson", schema })).text).toBe('{"steps":[{"say":"Which one?"}');
});
