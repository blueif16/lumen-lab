// The numbers behind the overlay, the speed page and the benchmark. Everything is written into a fresh database by hand, so
// each expected value can be worked out on paper.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { CallRecord, EventTimings } from "../../lib/types";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-speed-"));
const { calls, db, events, nodes, sessions } = await import("../../lib/db");
const { firstSeen, sessionSpeed, speedReport, spread } = await import("../../lib/speed");
const { POST: shown } = await import("../../app/api/nodes/[id]/shown/route");
const { GET: csv } = await import("../../app/api/telemetry.csv/route");

const timings = (over: Partial<EventTimings> = {}): EventTimings => ({
  pictureMs: null, pictured: false, routerMs: 900, statusMs: 400, firstActionMs: 600, firstAnswerMs: null, firstVisibleMs: 1800,
  slideReadyMs: [1800], endToEndMs: 1900, parallelism: 1, repairs: 0, fallbacks: 0, planSource: "model", ...over,
});
const ask = (question: string | null, preset: "visual" | null = null) => ({ nodeId: "t", selection: { kind: "slide" as const, bbox: null, text: "" }, preset, question, source: "popover" as const });
const slide = (id: string, eventId: string, over: Partial<typeof nodes.$inferInsert> = {}) =>
  ({ id, sessionId: "s", parentId: "t", kind: "branch" as const, label: id, order: 1, title: id, status: "ready" as const, eventId, ...over });
const call = (id: string, over: Partial<CallRecord>): CallRecord => ({
  id, createdAt: 10_000, eventId: null, role: "answer", nodeKey: null, servedModel: "m", affinityKey: "k", packVersion: 1, promptTokens: 1000,
  cachedPromptTokens: 900, savedHourTokens: null, savedMinutesTokens: null, completionTokens: 100, clientTtftMs: 500, serverTtftS: null, totalMs: 1000, serverProcessingS: null, outputTps: 200,
  reasoningEffort: "none", retries: 0, status: "ok", error: null, ...over,
});

beforeAll(async () => {
  await db.insert(sessions).values({ id: "s", courseId: "c", packVersion: 1, createdAt: 1 });
  await db.insert(events).values([
    { id: "e1", sessionId: "s", nodeId: "t", ask: ask("why?"), createdAt: 10_000, timings: timings({ routerMs: 800, firstAnswerMs: 1200, firstVisibleMs: 1200 }) },
    { id: "e2", sessionId: "s", nodeId: "t", ask: ask(null, "visual"), createdAt: 20_000, timings: timings({ routerMs: 1, planSource: "preset" }) },
  ]);
  await db.insert(nodes).values([
    { id: "t", sessionId: "s", parentId: null, kind: "trunk", label: "1", order: 1, title: "t", status: "ready" },
    slide("a", "e1", { shownMs: 3000 }), slide("b", "e1", { fallback: true, repairs: 1, shownMs: 4000 }), slide("c", "e2"),
  ]);
  await db.insert(calls).values([
    call("plan", { eventId: "e2", role: "router", createdAt: 20_950, totalMs: 900, clientTtftMs: 600 }),
    call("build", { eventId: "e2", role: "slide_builder", nodeKey: "c", createdAt: 22_100, totalMs: 1300, clientTtftMs: 700, promptTokens: 3000, cachedPromptTokens: 0 }),
    call("lost", { eventId: "e1", role: "answer", servedModel: "", status: "error", error: "=cmd(\"x\"), then", totalMs: 9000, clientTtftMs: null, promptTokens: null, cachedPromptTokens: null }),
  ]);
});

it("takes the middle and the ninth in ten from real values, and skips what wasn't measured", () => {
  expect(spread([5, 1, null, 4, 2, 3, undefined])).toEqual({ n: 5, p50: 3, p90: 5 });
  expect(spread(Array.from({ length: 10 }, (_, i) => i + 1))).toEqual({ n: 10, p50: 5, p90: 9 });
  expect(spread([null])).toEqual({ n: 0, p50: null, p90: null });
});

it("counts a slide as seen when it's on screen, not when it leaves the server", () => {
  expect(firstSeen(timings(), [{ shownMs: 2400 }, { shownMs: 2100 }])).toBe(2100);
  expect(firstSeen(timings({ firstAnswerMs: 1200 }), [{ shownMs: 2100 }])).toBe(1200);
  expect(firstSeen(timings(), [{ shownMs: null }])).toBe(1800); // from before this was written down
});

describe("a session", () => {
  it("lines up the last question's calls from the moment it was asked", async () => {
    const { last, questions } = await sessionSpeed("s");
    expect(questions).toBe(2);
    expect(last).toMatchObject({ preset: "visual", running: false, firstSeen: 1800, slideShown: null });
    expect(last!.bars.map(({ role, slide, start, firstWord, end, cached }) => [role, slide, start, firstWord, end, cached])).toEqual([
      ["router", null, 50, 650, 950, 0.9],
      ["slide_builder", "c", 800, 1500, 2100, 0],
    ]);
  });

  it("leaves a button's plan out of the planning times, and counts plain slides as not as designed", async () => {
    const s = await sessionSpeed("s");
    expect(s.plan).toEqual({ n: 1, p50: 800, p90: 800 });
    expect(s.slides).toEqual({ n: 3, good: 2, repaired: 1 });
    expect(s.slideShown).toEqual({ n: 2, p50: 3000, p90: 4000 });
  });

  it("has nothing to show before the first question", async () => {
    expect(await sessionSpeed("nobody")).toMatchObject({ questions: 0, last: null });
  });
});

it("adds the calls up by step and by model, weighs the cache by tokens, and keeps failures out of the times", async () => {
  const all = await speedReport();
  expect(all.byRole.map((g) => [g.name, g.calls, g.failed])).toEqual([["router", 1, 0], ["answer", 1, 1], ["slide_builder", 1, 0]]);
  expect(all.byRole[1].total).toEqual({ n: 0, p50: null, p90: null });
  expect(all.byModel).toHaveLength(1);
  expect(all.byModel[0]).toMatchObject({ name: "m", calls: 2, cached: 900 / 4000 });
  expect((await speedReport(15_000)).questions).toBe(1);
  expect(await speedReport(99_000)).toMatchObject({ questions: 0, byRole: [], byModel: [] });
});

it("writes down when a slide was shown once, and refuses nonsense", async () => {
  const tell = (id: string, body: unknown) => shown(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  expect((await tell("c", { ms: -5 })).status).toBe(400);
  expect((await tell("c", {})).status).toBe(400);
  expect((await tell("nope", { ms: 5 })).status).toBe(404);
  expect((await tell("c", { ms: 2200 })).status).toBe(200);
  await tell("c", { ms: 99_000 });
  expect((await sessionSpeed("s")).last).toMatchObject({ slideShown: 2200, firstSeen: 2200 });
});

it("exports a table a spreadsheet can open without running anything in it", async () => {
  const lines = (await (await csv()).text()).trim().split("\r\n");
  expect(lines).toHaveLength(4);
  expect(lines[0]).toMatch(/^id,createdAt,eventId,role/);
  expect(lines.find((l) => l.startsWith('"lost"'))).toContain(`"'=cmd(""x""), then"`);
});
