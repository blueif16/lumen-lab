// How a service is doing, from the calls we make anyway: the real model caller, voice and picture service against a pretend
// provider on this machine, with a real database. When something counts as an outage, what is tried again, that the owner
// hears of each change once, and what GET /api/health says.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

interface Answer { status: number; body?: unknown; headers?: Record<string, string> }
const PLAN_ENDED: Answer = { status: 402, body: { error: { message: "Your plan has ended. Resubscribe at https://example.com/plans" } } };
const OK: Answer = { status: 200 };
let answers: () => Answer = () => OK;
let calls = 0;
let told: { text: string; service: string; from: string | null; to: string }[] = [];
let server: Server;
const KEY = "fw_testkey_0123456789abcdef";

beforeAll(async () => {
  server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    if (req.url === "/hook") { told.push(JSON.parse(raw)); return void res.end(); }
    calls++;
    const a = answers();
    if (a.status === 0) return; // no answer at all
    if (a.status === -1) return void res.writeHead(200, { "content-type": "text/event-stream" }).write(": here\n\n", () => res.destroy()); // it breaks off before the first word
    if (a.status !== 200) return void res.writeHead(a.status, { "content-type": "application/json", ...a.headers }).end(JSON.stringify(a.body ?? {}));
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (choices: unknown[]) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "pretend", choices })}\n\n`);
    send([{ index: 0, delta: { content: "Hello" }, finish_reason: null }]);
    send([{ index: 0, delta: {}, finish_reason: "stop" }]);
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubEnv("MODEL_PROVIDER", "fireworks");
  vi.stubEnv("FIREWORKS_BASE_URL", `${at}/v1`);
  vi.stubEnv("FIREWORKS_API_KEY", KEY);
  vi.stubEnv("SERVICE_WEBHOOK_URL", `${at}/hook`);
  vi.stubEnv("DEEPGRAM_API_KEY", "dg-key-0123456789abcdef0123");
  vi.stubEnv("SHYFAI_API_KEY", "img-key-0123456789abcdef0123");
  vi.stubEnv("EXA_API_KEY", "exa-key-0123456789abcdef0123");
});
afterAll(() => { server.close(); vi.unstubAllEnvs(); });

const { db, services, limits, leases, maps } = await import("../../lib/db");
const { callModel } = await import("../../lib/model");
const service = await import("../../lib/service");
const { GET } = await import("../../app/api/health/route");
const { imageDeps, generate } = await import("../../lib/images/service");
const { speak } = await import("../../lib/speech");

let lines: string[] = [];
beforeEach(async () => {
  [calls, told, lines, answers] = [0, [], [], () => OK];
  service.forgetServices();
  for (const table of [services, limits, leases]) await db.delete(table);
  for (const m of ["log", "error"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { if (String(a[0]).startsWith("[service]")) lines.push(a.join(" ")); });
});
afterEach(async () => {
  vi.useRealTimers();
  // The webhook is called beside the work: one that comes late would be heard by the next test.
  const changes = lines.filter((l) => l.includes(" -> ")).length;
  if (process.env.SERVICE_WEBHOOK_URL!.startsWith("http:")) await vi.waitFor(() => expect(told.length).toBeGreaterThanOrEqual(changes), { timeout: 2000 });
  vi.restoreAllMocks();
});

const ask = (role: "live" | "warmup" = "live") => callModel({ role, system: "s", user: "u", affinityKey: "k" });
const fail = () => ask().then(() => { throw new Error("it worked"); }, (e: unknown) => e as Error & { status?: number; fatal?: boolean });
const row = async (name = "model") => (await db.select().from(services)).find((r) => r.name === name);
const health = async (query = "") => { const res = await GET(new Request(`http://localhost/api/health${query}`)); return { status: res.status, text: await res.text() }; };
const modelIn = (text: string) => JSON.parse(text).services.model.state as string;
/** The webhook is called beside the work. */
const heard = (n: number) => vi.waitFor(() => expect(told).toHaveLength(n), { timeout: 2000 });
/** As if another server had taken over: it knows only what is in the database. */
const elsewhere = () => service.forgetServices();

describe("the plan has ended", () => {
  it("one try, an error that says so to whoever reads it, and the owner hears of it once, whatever the server", async () => {
    await ask();
    await vi.waitFor(async () => expect((await row())?.state).toBe("working"));
    answers = () => PLAN_ENDED;
    calls = 0;
    const e = await fail();
    expect([calls, e.status, e.fatal]).toEqual([1, 402, true]);
    // What a Workflow step hands on is the message alone.
    expect(service.awayFrom(`Step failed: ${e.message}`)).toEqual({ service: "model", state: "refused" });
    expect(await row()).toMatchObject({ state: "refused", status: 402, lastWorked: expect.any(Number) });
    await fail();
    elsewhere();
    await fail();
    await heard(1);
    expect(lines).toEqual([expect.stringMatching(/^\[service\] model: working -> refused\. The model is refused \(402 Your plan has ended\. Resubscribe at https:\/\/example\.com\/plans\), last worked .* UTC\. Only you can put this right/)]);
    expect(told[0]).toMatchObject({ service: "model", from: "working", to: "refused", text: expect.stringContaining("Lumen (local): the model is refused") });
  });

  it("the first call that comes through ends it, and that is said once too", async () => {
    answers = () => PLAN_ENDED;
    await fail();
    answers = () => OK;
    await ask();
    await vi.waitFor(async () => expect((await row())?.state).toBe("working"));
    elsewhere();
    await ask();
    await heard(2);
    expect(told.map((t) => `${t.from} ${t.to}`)).toEqual(["null refused", "refused working"]);
  });

  it("a call from before it ended says nothing about now", async () => {
    answers = () => PLAN_ENDED;
    await fail();
    service.worked("model", Date.now() - 60_000);
    await new Promise((r) => setTimeout(r, 50));
    expect((await row())?.state).toBe("refused");
    elsewhere();
    service.worked("model", Date.now() - 60_000);
    await vi.waitFor(() => expect(service.known("model")).toBe("refused"));
    expect((await row())?.state).toBe("refused");
  });

  it("nobody fills the cache of a model that isn't there", async () => {
    answers = () => PLAN_ENDED;
    await fail();
    calls = 0;
    await expect(ask("warmup")).rejects.toThrow(/^model refused: not asked/);
    expect(calls).toBe(0);
  });

  it("no key gets into a log line, a message or an error", async () => {
    answers = () => ({ status: 401, body: { error: { message: `The key ${KEY} is invalid, and so is sk-abcdefghijklmnopqrstuvwx` } } });
    const e = await fail();
    await heard(1);
    for (const text of [e.message, ...lines, JSON.stringify(told), (await health()).text]) expect(text).not.toMatch(/fw_testkey|abcdefghijkl/);
  });
});

describe("trouble that may pass", () => {
  it("one hiccup is tried again and is no outage", async () => {
    let n = 0;
    answers = () => (n++ ? OK : { status: 503 });
    await ask();
    expect(calls).toBe(2);
    expect([told, service.known("model")]).toEqual([[], "working"]);
  });

  it("three in a row over some seconds is one, and then nothing is tried twice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    answers = () => ({ status: 503 });
    await fail();
    expect([calls, service.known("model")]).toEqual([2, null]);
    vi.setSystemTime(Date.now() + 6_000);
    expect((await fail()).fatal).toBe(false);
    expect([calls, (await row())?.state]).toEqual([3, "unreachable"]);
    await heard(1);
  });

  it("429 and 503 by turns are one outage and one message, and a plan that ends in the middle of it is another", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let n = 0;
    answers = () => ({ status: n++ % 2 ? 429 : 503 });
    for (let i = 0; i < 12; i++) { await fail(); vi.setSystemTime(Date.now() + 4_000); }
    await heard(1);
    // What it's called changes when the other kind goes on.
    answers = () => ({ status: 429 });
    for (let i = 0; i < 4; i++) { await fail(); vi.setSystemTime(Date.now() + 4_000); }
    answers = () => PLAN_ENDED;
    await fail();
    await heard(3);
    expect(told.map((t) => `${t.from} ${t.to}`)).toEqual(["null unreachable", "unreachable limited", "limited refused"]);
  });

  it("a model that doesn't answer: once that is known, nobody waits out a whole call for it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    answers = () => ({ status: 503 });
    await fail();
    vi.setSystemTime(Date.now() + 6_000);
    await fail();
    expect(service.known("model")).toBe("unreachable");
    vi.useRealTimers();
    answers = () => ({ status: 0 });
    const t0 = performance.now();
    await fail();
    expect(performance.now() - t0).toBeLessThan(9_500); // a lesson's call has 15 s
  }, 15_000);

  it("somebody who waits for a call that isn't answered can hear so before that call gives up", async () => {
    answers = () => ({ status: 0 });
    const stop = new AbortController();
    const lesson = callModel({ role: "lesson", system: "s", user: "u", affinityKey: "k", signal: stop.signal }).catch(() => {});
    expect(modelIn((await health()).text)).toBe("unknown"); // it has only just been asked
    await new Promise((r) => setTimeout(r, 5_200));
    expect(modelIn((await health()).text)).toBe("unreachable");
    stop.abort();
    await lesson;
    // One slow call isn't an outage: the check is answered.
    service.forgetServices();
    for (const table of [services, leases]) await db.delete(table);
    answers = () => (calls % 2 ? { status: 0 } : OK);
    calls = 0;
    const slow = new AbortController();
    const second = callModel({ role: "lesson", system: "s", user: "u", affinityKey: "k", signal: slow.signal }).catch(() => {});
    await new Promise((r) => setTimeout(r, 5_200));
    expect(modelIn((await health()).text)).toBe("working");
    slow.abort();
    await second;
  }, 30_000);

  it("a mistake in our own code is no outage, and nobody is told that the model is away; an answer that breaks off may be one", async () => {
    const ours = await callModel({ role: "live", system: "s", user: "u", affinityKey: "k", schema: { a: BigInt(1) } }).catch((e: unknown) => e as Error);
    expect((ours as Error).name).toBe("TypeError");
    expect([calls, service.awayFrom(ours)]).toEqual([0, null]);
    expect(modelIn((await health()).text)).toBe("unknown");
    expect(calls).toBe(0); // nothing made anybody ask
    answers = () => ({ status: -1 });
    expect(service.awayFrom(await fail())).toEqual({ service: "model", state: "unreachable" });
    expect(calls).toBe(2);
  });

  it("a server without a key says so as a refusal, for the model and for his voice", async () => {
    vi.stubEnv("FIREWORKS_API_KEY", "");
    vi.stubEnv("DEEPGRAM_API_KEY", "");
    vi.resetModules();
    const { callModel: cold } = await import("../../lib/model");
    await cold({ role: "live", system: "s", user: "u", affinityKey: "k" }).catch(() => {});
    await speak(`Words without a key ${Date.now()}.`, "en", () => {});
    vi.stubEnv("FIREWORKS_API_KEY", KEY);
    vi.stubEnv("DEEPGRAM_API_KEY", "dg-key-0123456789abcdef0123");
    expect([(await row())?.state, (await row("speechOut"))?.state]).toEqual(["refused", "refused"]);
  });

  it("the webhook's address stays out of the log, however it fails", async () => {
    const address = process.env.SERVICE_WEBHOOK_URL!;
    vi.stubEnv("SERVICE_WEBHOOK_URL", "hooks.example.com/services/T000/B000/secretpart");
    answers = () => PLAN_ENDED;
    await fail();
    await vi.waitFor(() => expect(lines.at(-1)).toMatch(/webhook wasn't reached/));
    expect(lines.join(" ")).not.toMatch(/hooks\.example|secretpart/);
    lines = [];
    vi.stubEnv("SERVICE_WEBHOOK_URL", address);
  });

  it("too many requests: worth a second try, unless what we may use is used up", async () => {
    answers = () => ({ status: 429, body: { error: { message: "Rate limit reached, slow down" } } });
    await fail();
    expect([calls, await row()]).toEqual([2, undefined]);
    elsewhere();
    calls = 0;
    answers = () => ({ status: 429, body: { error: { message: "You exceeded your monthly quota" } } });
    await fail();
    expect([calls, (await row())?.state]).toEqual([1, "limited"]);
  });

  it("a request that was wrong itself says nothing about the model", async () => {
    answers = () => ({ status: 400, body: { error: { message: "messages: too long" } } });
    const e = await fail();
    expect([calls, e.status, service.awayFrom(e), await row()]).toEqual([1, 400, null, undefined]);
  });

  it("slow is the average of the last five, and it stays slow until they are clearly quick again", async () => {
    const took = async (ms: number, n = 5) => { for (let i = 0; i < n; i++) service.worked("model", Date.now(), ms); await new Promise((r) => setTimeout(r, 30)); return service.known("model"); };
    expect(await took(1_000)).toBe("working");
    expect(await took(9_000, 1)).toBe("working");
    expect(await took(5_000)).toBe("slow");
    expect(await took(3_000)).toBe("slow");
    expect(await took(1_000)).toBe("working");
  });
});

describe("GET /api/health", () => {
  it("says the state and nothing else, 503 while the model is away, and 200 for the page", async () => {
    answers = () => PLAN_ENDED;
    await fail();
    const { status, text } = await health();
    expect([status, modelIn(text)]).toEqual([503, "refused"]);
    expect(Object.keys(JSON.parse(text).services)).toEqual([...service.SERVICES]);
    expect(text).not.toMatch(/plan|402|example\.com|fireworks|deepgram|exa/i);
    expect((await health("?for=page")).status).toBe(200);
  });

  it("finds out by itself that it works again, with one call every 20 s at most", async () => {
    answers = () => PLAN_ENDED;
    await fail();
    calls = 0;
    // It has just said no, so nobody waits to hear it say so again.
    expect(modelIn((await health()).text)).toBe("refused");
    expect(calls).toBe(0);
    elsewhere();
    await health();
    elsewhere();
    await health();
    expect(calls).toBe(1);
    answers = () => OK;
    await db.delete(leases);
    elsewhere();
    const { status, text } = await health();
    expect([status, modelIn(text), calls]).toEqual([200, "working", 2]);
    await health();
    expect(calls).toBe(2); // nobody asks while it works
  });

  it("is asked right after a single failure too, so somebody who waits isn't told a hiccup is an outage, or the other way round", async () => {
    answers = () => ({ status: 503 });
    await fail();
    expect(modelIn((await health()).text)).toBe("unreachable");
  });

  it("a call that fails just after it was asked and answered is still its fault, for as long as nobody may ask it again", async () => {
    answers = () => ({ status: 503 });
    await fail();
    answers = () => OK;
    expect(modelIn((await health()).text)).toBe("working"); // that was the question for these 20 s
    answers = () => ({ status: 503 });
    await fail();
    expect(modelIn((await health()).text)).toBe("unreachable");
    // One failure from long ago says nothing, whoever has asked since.
    const now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now + 60_000);
    await db.update(leases).set({ until: now + 80_000 });
    expect(modelIn((await health()).text)).not.toBe("unreachable");
  });
});

describe("the others", () => {
  it("his voice: a line without sound, and speechOut is refused", async () => {
    vi.stubGlobal("fetch", ((real) => async (url: string, init?: RequestInit) => String(url).includes("deepgram") ? Response.json({ err_msg: "Project does not have enough credits" }, { status: 402 }) : real(url, init))(fetch));
    const sent: string[] = [];
    await speak(`A line nobody has said before ${Date.now()}.`, "en", (e) => sent.push(e.type));
    vi.unstubAllGlobals();
    expect(sent).toEqual(["voice", "failed", "done"]);
    expect([(await row("speechOut"))?.state, await row("model")]).toEqual(["refused", undefined]);
  });

  it("pictures: asked once, and he gets a reason he can pass on", async () => {
    let asked = 0;
    const real = { ...imageDeps };
    Object.assign(imageDeps, { sleep: async () => {}, fetch: async () => { asked++; return Response.json({ error: { message: "insufficient credits" } }, { status: 402 }); } });
    await expect(generate({ prompt: "p", width: 100, height: 100, reference: "r" })).rejects.toThrow(/can't be made right now.*from the web still work/);
    Object.assign(imageDeps, real);
    expect([asked, (await row("pictures"))?.state]).toEqual([1, "refused"]);
  });

  it("web search: used-up credits are known after one search, and one that comes through says that it works again", async () => {
    const { webSearch } = await import("../../lib/web/search");
    let used = true;
    vi.stubGlobal("fetch", ((real) => async (url: string, init?: RequestInit) => !String(url).includes("exa.ai") ? real(url, init)
      : used ? Response.json({ error: "You have run out of credits" }, { status: 402 }) : Response.json({ results: [] }))(fetch));
    await expect(webSearch("heart valves")).rejects.toThrow("Web search answered 402");
    expect((await row("search"))?.state).toBe("refused");
    used = false;
    await new Promise((r) => setTimeout(r, 5)); // a search made in the same moment says nothing about after it
    await expect(webSearch("heart valves")).resolves.toEqual([]);
    await vi.waitFor(async () => expect((await row("search"))?.state).toBe("working"));
    vi.unstubAllGlobals();
    expect(await row("model")).toBeUndefined();
  });
});

describe("a course on a topic", () => {
  it("is refused with true words before anything is made or counted", async () => {
    const { POST } = await import("../../app/api/maps/route");
    const { copy } = await import("../../lib/copy");
    answers = () => PLAN_ENDED;
    await fail();
    const res = await POST(new Request("http://localhost/api/maps", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic: "Volcanoes" }) }));
    expect([res.status, await res.json()]).toEqual([503, { error: copy.maps.error.modelDown }]);
    expect(await db.select().from(maps)).toEqual([]);
  });

  it("whose plan was being written when the model went says so on its page, and doesn't blame the topic", async () => {
    const { startMap, mapDone } = await import("../../lib/roadmap/pipeline");
    const { copy } = await import("../../lib/copy");
    for (const m of ["warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
    answers = () => PLAN_ENDED;
    const started = await startMap({ topic: "How volcanoes work", owner: "g_1" });
    if ("error" in started) throw new Error(started.error);
    await mapDone(started.courseId);
    expect(await db.select({ status: maps.status, error: maps.error }).from(maps)).toEqual([{ status: "failed", error: copy.maps.error.modelDown }]);
    expect(calls).toBe(1);
  });
});

// Last, because the files are loaded anew here.
it("a dev server that reloads this file goes on with what the version before left, also when that kept less", async () => {
  (globalThis as { __lumenServices?: object }).__lumenServices = { model: { state: "refused", since: 1, noted: 0, failures: 1, took: [] } };
  vi.resetModules();
  const again = await import("../../lib/service");
  expect(again.known("model")).toBe("refused");
  expect(() => again.asking("model")()).not.toThrow();
  await again.modelAway();
});
