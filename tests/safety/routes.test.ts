// The budget through the real route handlers: what is refused when somebody's day is used, what still works, and what a
// lesson that has begun may go on with.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { biology } from "../orchestrator/courses";
import { fake } from "../orchestrator/fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-budget-routes-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null, startPicture: () => "pic_x", keepingPicture: async () => {} }));
vi.mock("../../lib/speech", async (real) => ({ ...(await real<object>()), speak: async (_: string, __: string, send: (e: unknown) => void) => send({ type: "done" }) }));

const { db, events, spending } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const lib = await import("../../lib/sessions");
const { newId } = await import("../../lib/ids");
const { limitsNow, PAID } = await import("../../lib/budget");
const r = {
  sessions: await import("../../app/api/sessions/route"),
  tree: await import("../../app/api/sessions/[id]/tree/route"),
  ask: await import("../../app/api/sessions/[id]/ask/route"),
  lessons: await import("../../app/api/sessions/[id]/lessons/route"),
  pictures: await import("../../app/api/sessions/[id]/pictures/route"),
  uploads: await import("../../app/api/courses/[id]/uploads/route"),
  sign: await import("../../app/api/courses/[id]/uploads/sign/route"),
};

const browser = (token = newToken()) => ({
  post: (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }),
  get: () => new Request("http://localhost/x", { headers: { cookie: `${COOKIE}=${token}` } }),
  id: async () => (await personFor(token)).id,
});
const SLIDE = { kind: "slide", bbox: null, text: "" };
const of = (id: string) => ({ params: Promise.resolve({ id }) });
const ann = browser();
let session: Awaited<ReturnType<typeof lib.createSession>>;

/** As if they had used this many cents today. */
async function used(cents: number) {
  const now = Date.now(), day = 24 * 3600_000, starts = Math.floor(now / day) * day;
  await db.delete(spending);
  await db.insert(spending).values({ key: `person:${await ann.id()}:day`, starts, until: starts + day, amount: Math.round(cents * 1000) });
}
const spent = async () => (await db.select().from(spending)).find((s) => s.key.startsWith("person:"))?.amount ?? 0;
const DAY = limitsNow(undefined)["person.day"]!;

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake.reset();
  await db.delete(spending);
  session = await lib.createSession("bio", await ann.id());
  await lib.warmedUp(session.id);
});

describe("starting something", () => {
  it("is refused while there isn't room for a whole lesson, with when it opens", async () => {
    await used(DAY - 20);
    const res = await r.sessions.POST(ann.post({ courseId: "bio" }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    const body = await res.json() as { error: string; opensAt: number };
    expect(body.opensAt).toBeGreaterThan(Date.now());
    expect(body.error).toMatch(/lesson/);
  });
  it("works again for somebody else, and counts what it costs", async () => {
    await used(DAY);
    const bob = browser();
    expect((await r.sessions.POST(bob.post({ courseId: "bio" }))).status).toBe(200);
  });
  it("tells them about a file before it's sent, not after", async () => {
    await used(DAY);
    const course = await seedCourse("own", biology, SLIDE_TEMPLATES_MD).then(() => "own");
    const res = await r.sign.POST(ann.post({ files: [{ name: "a.pptx", size: 900 }] }), of(course));
    expect(res.status).toBe(429);
  });
});

describe("a session they are in", () => {
  it("still answers near the limit, and stops at it", async () => {
    const nodeId = session.nodes[0].id;
    await used(DAY - 2 * PAID.question.cents);
    expect((await r.ask.POST(ann.post({ nodeId, selection: SLIDE, preset: null, question: "Why?", source: "chat" }), of(session.id))).status).toBe(200);
    await used(DAY);
    const no = await r.ask.POST(ann.post({ nodeId, selection: SLIDE, preset: null, question: "Why?", source: "chat" }), of(session.id));
    expect(no.status).toBe(429);
    expect(fake.of("live").length).toBeLessThanOrEqual(1);
  });
  it("goes on with its lesson past the limit, and stays readable whatever was used", async () => {
    const nodeId = session.nodes[0].id;
    await used(DAY + 20);
    const res = await r.lessons.POST(ann.post({ nodeId, targets: [], reason: "open" }), of(session.id));
    expect(res.status).toBe(200);
    await res.body?.cancel();
    expect(await spent()).toBeGreaterThan((DAY + 20) * 1000);
    await used(DAY * 10);
    expect((await r.lessons.POST(ann.post({ nodeId, targets: [], reason: "open" }), of(session.id))).status).toBe(429);
    expect((await r.tree.GET(ann.get(), of(session.id))).status).toBe(200);
  });
});

describe("taking a question back", () => {
  const ask = (more: object = {}) => r.ask.POST(ann.post({ nodeId: session.nodes[0].id, selection: SLIDE, preset: null, question: "Why?", source: "chat", ...more }), of(session.id));
  it("has its place in the minute only when it names a question they asked here just now", async () => {
    for (let i = 0; i < 10; i++) expect((await ask()).status).toBe(200);
    expect((await ask()).status).toBe(429);
    expect((await ask({ replaces: "e_madeup" })).status).toBe(429); // a made-up one gets no place
    const mine = (await db.select().from(events)).filter((e) => e.sessionId === session.id);
    expect((await ask({ replaces: mine[0].id })).status).toBe(200);
    const old = newId("e");
    await db.insert(events).values({ ...mine[0], id: old, createdAt: Date.now() - 10 * 60_000 });
    expect((await ask({ replaces: old })).status).toBe(429);
  });
});
