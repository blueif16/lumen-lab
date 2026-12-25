// A deck read in while the model is away can be studied at once, from its slides' own words. When the model works again those
// slides are read again by themselves and the course's pack is written anew, with the real import, database and model caller.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dir } from "../ingest/setup";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { makePptx } from "../fixtures/make-pptx";

let away = true;
/** Called with each role before it is answered: where a test lets something happen in the middle. */
let before: (role: string) => unknown = () => {};
/** It answers, but only repeats the slide, as our stand-in model does. */
let parrots = false;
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
    await before(role);
    if (away) return void res.writeHead(402, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Your plan has ended" } }));
    const text = role === "digest" && parrots
      ? JSON.stringify({ title: "T", keyPoints: ["It rises."], concepts: [], prerequisites: [], likelyConfusions: [], summary: user.split("Text on the slide:\n")[1].replace(/\s+/g, " ").slice(0, 25) })
      : role === "digest"
      ? JSON.stringify({ title: "T", keyPoints: ["k"], concepts: ["c"], prerequisites: ["p"], likelyConfusions: ["They think it falls."], summary: `What slide ${n} is for.` })
      : JSON.stringify({ goal: "They can explain it.", conceptMap: [{ text: "A", level: 0 }], misconceptions: ["m"], tone: "Plain and friendly." });
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (choices: unknown[]) => res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "pretend", choices })}\n\n`);
    send([{ index: 0, delta: { content: text }, finish_reason: null }]);
    send([{ index: 0, delta: {}, finish_reason: "stop" }]);
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
  vi.stubEnv("MODEL_PROVIDER", "fireworks");
  vi.stubEnv("FIREWORKS_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`);
  vi.stubEnv("FIREWORKS_API_KEY", "test-key");
});
afterAll(() => { server.close(); vi.unstubAllEnvs(); });
beforeEach(() => { for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {}); });

const { courses, db, leases, packs, slides } = await import("../../lib/db");
const { callModel } = await import("../../lib/model");
const { createCourse } = await import("../../lib/ingest/courses");
const { addUploads, ingestionDone } = await import("../../lib/ingest/pipeline");
const { getPack } = await import("../../lib/ingest/pack");
const { digestAgain, digestLeftOver, isFallback } = await import("../../lib/ingest/redigest");
const { runsSettled } = await import("../../lib/jobs/run");
const { forgetServices } = await import("../../lib/service");
void dir;

const deck = (...titles: string[]) => makePptx(titles.map((t) => ({ items: [{ kind: "title", lines: [t] }, { kind: "body", lines: [`${t} goes round and round.`, "It rises."] }] })));
const rows = (id: string) => db.select().from(slides).where(eq(slides.courseId, id)).orderBy(asc(slides.order));

it("slides read in during an outage are read again when it's over, only those, and the course's pack follows", async () => {
  const { id } = await createCourse("Water");
  await addUploads(id, [{ name: "a.pptx", data: await deck("Rain", "Rivers") }]);
  await ingestionDone(id);
  expect((await rows(id)).map((s) => [s.status, isFallback(s)])).toEqual([["ready", true], ["ready", true]]);
  const old = (await getPack(id))!;
  expect(old.json.summary.goal).toBe("");

  away = false;
  // Anybody's next question is what finds out.
  await callModel({ role: "live", system: "s", user: "ROLE: live", affinityKey: "k" });
  await vi.waitFor(async () => expect((await getPack(id))!.version).toBeGreaterThan(old.version), { timeout: 10_000 });
  await runsSettled();
  expect((await rows(id)).map((s) => [isFallback(s), s.title, s.digest?.summary])).toEqual([[false, "Rain", "What slide 1 is for."], [false, "Rivers", "What slide 2 is for."]]);
  const pack = (await getPack(id))!;
  expect(pack.json.records.map((r) => r.digest.likelyConfusions)).toEqual([["They think it falls."], ["They think it falls."]]);
  expect([pack.json.summary.goal, pack.json.style.tone]).toEqual(["They can explain it.", "Plain and friendly."]);
  expect(asked.filter((a) => a.startsWith("digest")).sort()).toEqual(["digest 1", "digest 2"]);

  // A deck read in by the model is left alone.
  asked.length = 0;
  await digestAgain();
  await runsSettled();
  expect(asked).toEqual([]);
}, 60_000);

/** A deck read in while the model was away, and the model back without anybody having noticed yet. */
async function readWhileAway(title: string, ...titles: string[]) {
  away = true;
  before = () => {};
  const { id } = await createCourse(title);
  await addUploads(id, [{ name: "a.pptx", data: await deck(...titles) }]);
  await ingestionDone(id);
  away = false;
  asked.length = 0;
  return id;
}
/** The model works, as this server knows, and nobody has begun to read slides again. */
async function worksAgain() {
  await callModel({ role: "live", system: "s", user: "ROLE: live", affinityKey: "k" });
  await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 200));
  await runsSettled();
}
const waits = async (id: string) => (await rows(id)).map(isFallback);

it("the model goes away again before the course's overview is written: nothing is half done, and the next time does all of it", async () => {
  const id = await readWhileAway("Fire", "Sparks", "Smoke");
  before = (role) => { if (role === "course_summary") away = true; };
  const version = (await getPack(id))!.version;
  await worksAgain();
  expect([await waits(id), (await getPack(id))!.version]).toEqual([[true, true], version]);
  away = false;
  before = () => {};
  await worksAgain();
  expect(await waits(id)).toEqual([false, false]);
  expect((await getPack(id))!.json.summary.goal).toBe("They can explain it.");
}, 60_000);

it("slides that come in while the overview is being written are in it, and in the pack once", async () => {
  const id = await readWhileAway("Air", "Wind", "Storm");
  let once = false;
  before = async (role) => {
    if (role !== "course_summary" || once) return;
    once = true;
    await addUploads(id, [{ name: "b.pptx", data: await deck("Calm") }]);
    await vi.waitFor(async () => expect((await getPack(id))!.json.records).toHaveLength(3), { timeout: 25_000 });
  };
  await worksAgain();
  before = () => {};
  const pack = (await getPack(id))!;
  expect(pack.json.records.map((r) => [r.order, r.digest.summary])).toEqual([1, 2, 3].map((n) => [n, `What slide ${n} is for.`]));
  expect(await waits(id)).toEqual([false, false, false]);
}, 60_000);

it("a course that is deleted in the middle takes nothing else with it", async () => {
  const [gone, stays] = [await readWhileAway("Earth", "Clay"), await readWhileAway("Metal", "Iron")];
  before = async (role) => {
    if (role !== "course_summary" || !(await db.select().from(courses).where(eq(courses.id, gone))).length) return;
    for (const table of [slides, packs]) await db.delete(table).where(eq(table.courseId, gone));
    await db.delete(courses).where(eq(courses.id, gone));
  };
  await worksAgain();
  before = () => {};
  expect([await getPack(gone), await waits(stays)]).toEqual([null, [false]]);
}, 60_000);

it("what was left over is looked for now and then, not with every call", async () => {
  const id = await readWhileAway("Wood", "Bark");
  await db.delete(leases);
  forgetServices(); // as on a server that never saw the outage
  await digestLeftOver();
  await runsSettled();
  expect(await waits(id)).toEqual([false]);
  const second = await readWhileAway("Glass", "Sand");
  forgetServices();
  await digestLeftOver();
  await runsSettled();
  expect(await waits(second)).toEqual([true]);
  await digestAgain();
  await runsSettled();
  expect(await waits(second)).toEqual([false]);
}, 60_000);

it("a model that only repeats the slides isn't taken for having read them: nothing is written, and the real one still finds them", async () => {
  const id = await readWhileAway("Air", "Wind", "Storms");
  const version = (await getPack(id))!.version;
  parrots = true;
  await worksAgain();
  expect(asked.filter((a) => a.startsWith("digest")).sort()).toEqual(["digest 1", "digest 2"]);
  expect([await waits(id), (await getPack(id))!.version]).toEqual([[true, true], version]);
  // A deck it read in itself is found as well.
  const { id: other } = await createCourse("Read by it");
  await addUploads(other, [{ name: "a.pptx", data: await deck("Clouds") }]);
  await ingestionDone(other);
  expect(await waits(other)).toEqual([true]);
  parrots = false;
  await digestAgain();
  await runsSettled();
  expect([await waits(id), await waits(other)]).toEqual([[false, false], [false]]);
}, 60_000);
