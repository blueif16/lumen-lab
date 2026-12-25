// A deck read in while the model is away can be studied at once, from its slides' own words. When the model works again those
// slides are read again by themselves and the course's pack is written anew, with the real import, database and model caller.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dir } from "../ingest/setup";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { makePptx } from "../fixtures/make-pptx";

let away = true;
const asked: string[] = [];
let server: Server;
beforeAll(async () => {
  server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    if (away) return void res.writeHead(402, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Your plan has ended" } }));
    const user = (JSON.parse(raw) as { messages: { content: string }[] }).messages[1].content;
    const role = /ROLE: (\w+)/.exec(user)![1], n = /^Slide (\d+)/m.exec(user)?.[1];
    asked.push(role === "digest" ? `digest ${n}` : role);
    const text = role === "digest"
      ? JSON.stringify({ title: "T", keyPoints: ["k"], concepts: ["c"], prerequisites: ["p"], likelyConfusions: ["They think it falls."], summary: `What slide ${n} is for.` })
      : JSON.stringify({ goal: "They can explain it.", conceptMap: [{ text: "A", level: 0 }], misconceptions: ["m"], tone: "Plain and friendly." });
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (choices: unknown[]) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "pretend", choices })}\n\n`);
    send([{ index: 0, delta: { content: text }, finish_reason: null }]);
    send([{ index: 0, delta: {}, finish_reason: "stop" }]);
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
  vi.stubEnv("FIREWORKS_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`);
  vi.stubEnv("FIREWORKS_API_KEY", "test-key");
});
afterAll(() => { server.close(); vi.unstubAllEnvs(); });
beforeEach(() => { for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {}); });

const { db, slides } = await import("../../lib/db");
const { callModel } = await import("../../lib/fireworks");
const { createCourse } = await import("../../lib/ingest/courses");
const { addUploads, ingestionDone } = await import("../../lib/ingest/pipeline");
const { getPack } = await import("../../lib/ingest/pack");
const { isFallback } = await import("../../lib/ingest/redigest");
const { runsSettled } = await import("../../lib/jobs/run");
void dir;

const deck = (...titles: string[]) => makePptx(titles.map((t) => ({ items: [{ kind: "title", lines: [t] }, { kind: "body", lines: [`${t} goes round and round.`, "It rises."] }] })));
const rows = (id: string) => db.select().from(slides).where(eq(slides.courseId, id)).orderBy(asc(slides.order));

it("slides read in during an outage are read again when it's over, only those, and the course's pack follows", async () => {
  const { id } = await createCourse("Water");
  await addUploads(id, [{ name: "a.pptx", data: await deck("Rain", "Rivers") }]);
  await ingestionDone(id);
  expect((await rows(id)).map((s) => [s.status, isFallback(s)])).toEqual([["ready", true], ["ready", true]]);
  const before = (await getPack(id))!;
  expect(before.json.summary.goal).toBe("");

  away = false;
  // Anybody's next question is what finds out.
  await callModel({ role: "live", system: "s", user: "ROLE: live", affinityKey: "k" });
  await vi.waitFor(async () => expect((await getPack(id))!.version).toBeGreaterThan(before.version), { timeout: 10_000 });
  await runsSettled();
  expect((await rows(id)).map((s) => [isFallback(s), s.title, s.digest?.summary])).toEqual([[false, "Rain", "What slide 1 is for."], [false, "Rivers", "What slide 2 is for."]]);
  const pack = (await getPack(id))!;
  expect(pack.json.records.map((r) => r.digest.likelyConfusions)).toEqual([["They think it falls."], ["They think it falls."]]);
  expect([pack.json.summary.goal, pack.json.style.tone]).toEqual(["They can explain it.", "Plain and friendly."]);
  expect(asked.filter((a) => a.startsWith("digest")).sort()).toEqual(["digest 1", "digest 2"]);

  // A deck read in by the model is left alone.
  const { digestAgain } = await import("../../lib/ingest/redigest");
  asked.length = 0;
  await digestAgain();
  await runsSettled();
  expect(asked).toEqual([]);
}, 60_000);
