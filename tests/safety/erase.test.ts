// Deleting through the real routes: a course, a saved thing, what he remembers and a person, with their files. Every table is
// looked through afterwards, so a table somebody adds later and that keeps a person's rows shows up here.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { biology } from "../orchestrator/courses";
import { fake } from "../orchestrator/fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-erase-"));
process.env.DEEPGRAM_API_KEY = "not-a-real-key";
vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
vi.mock("workflow", async (real) => ({ ...(await real<object>()), sleep: () => slept }));
/** What a run's sleep waits for: nothing, unless a test holds it. */
let slept = Promise.resolve();

const schema = await import("../../lib/db/schema");
const { db, boardSaid, boardThings, calls, courses, events, images, lessons, library, limits, mailingList, maps, nodes, preparedLessons, recall, sessions, shelf, slides, spending, users } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { findPerson, personFor } = await import("../../lib/account/people");
const erase = await import("../../lib/account/erase");
const { noteMarked } = await import("../../lib/account/marked");
const lib = await import("../../lib/sessions");
const { createBoard } = await import("../../lib/board/store");
const { savePrefs, getPrefs } = await import("../../lib/prefs");
const { newId } = await import("../../lib/ids");
const { storage } = await import("../../lib/storage");
const { speak, languageOf } = await import("../../lib/speech");
const { runsSettled } = await import("../../lib/jobs/run");
const { ownImage } = await import("../../lib/images/store");
const r = {
  signup: await import("../../app/api/account/signup/route"),
  account: await import("../../app/api/account/route"),
  memory: await import("../../app/api/account/memory/route"),
  course: await import("../../app/api/courses/[id]/route"),
  saved: await import("../../app/api/library/[id]/route"),
  ask: await import("../../app/api/sessions/[id]/ask/route"),
  mail: await import("../../app/api/mailing-list/route"),
};

const TABLES = Object.values(schema).filter((t) => is(t, PgTable)) as InstanceType<typeof PgTable>[];
/** Every table's rows as text, by the table's name. */
const everything = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [getTableName(t), JSON.stringify(await db.select().from(t))] as const)));
const tablesWith = async (word: string) => Object.entries(await everything()).filter(([, rows]) => rows.includes(word)).map(([name]) => name);
const files = () => fs.readdirSync(process.env.LEARNEASE_DATA_DIR!, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.relative(process.env.LEARNEASE_DATA_DIR!, path.join(f.parentPath, f.name)));

const browser = () => {
  let token = newToken();
  const req = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
    new Request("http://localhost/x", { method, headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const take = (res: Response) => { token = /=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1] ?? token; return res; };
  return { req, take, token: () => token, id: async () => (await personFor(token)).id };
};
const of = <T extends string>(id: T) => ({ params: Promise.resolve({ id }) });

/** Somebody who has used everything there is: their own course and one from the library, with files for all of it. */
async function busyLearner() {
  const b = browser(), who = await b.id(), own = newId("c");
  await seedCourse(own, biology, SLIDE_TEMPLATES_MD);
  await db.update(courses).set({ ownerId: who, busyAt: 0 }).where(eq(courses.id, own));
  await db.insert(maps).values({ courseId: own, topic: "The heart", owner: who, status: "ready", catalog: null, createdAt: Date.now() });
  await db.insert(shelf).values({ userId: who, courseId: "bio", addedAt: Date.now() });
  await storage().put(`courses/${own}/uploads/sl_abcdef.html`, "<p>theirs</p>");
  await storage().put(`maps/${own}/unit-1/1.html`, "<p>theirs</p>");
  const [slide] = await db.select().from(slides).where(eq(slides.courseId, own)).limit(1);
  await storage().put(`stills/${slide.id}.webp`, "still");
  await storage().put(`lab-assets/${who}/pump.glb`, "glb");
  const inOwn = await lib.createSession(own, who), inBio = await lib.createSession("bio", who);
  await lib.warmedUp(inOwn.id); await lib.warmedUp(inBio.id);
  const saved: Record<string, string> = {}, pictures: Record<string, string> = {};
  for (const s of [inOwn, inBio]) {
    const node = s.nodes[0].id, say = `Here is what the heart of ${s.id} does. It pumps.`;
    const picture = `pic_${s.id.slice(2).toLowerCase()}`;
    await storage().put(`pictures/${picture}.webp`, "marked");
    // One they marked and then asked nothing about.
    await noteMarked(s.id, `${picture}alone`);
    await storage().put(`pictures/${picture}alone.webp`, "marked");
    const res = await r.ask.POST(b.req("POST", { nodeId: node, selection: { kind: "region", bbox: [0, 0, 1, 1], text: "", picture }, preset: null, question: `Why does ${who} ask?`, source: "chat" }), of(s.id));
    await res.text();
    await db.insert(lessons).values({ id: newId("l"), version: 1, sessionId: s.id, nodeId: node, status: "ready", createdAt: Date.now(), steps: [{ id: "s1", say }] as never });
    await new Promise<void>((done) => { void speak(say, languageOf(say, null), (e) => { if (e.type === "done") done(); }); });
    const board = await createBoard({ sessionId: s.id, nodeId: node, title: `${who}'s board` });
    await db.insert(boardThings).values({ boardId: board.id, id: "t1", item: { id: "t1", type: "write" } as never, rect: { x: 0, y: 0, w: 1, h: 1 } as never, status: "done", turn: 1, updatedAt: Date.now() } as never);
    await db.insert(boardSaid).values({ boardId: board.id, sayId: "a1", turn: 1, text: say, at: Date.now() } as never);
    const image = `img_${newId("n").slice(2).toLowerCase().padEnd(12, "0").slice(0, 12)}`;
    await db.insert(images).values({ id: image, sessionId: s.id, boardId: board.id, source: "generated", request: "a pump", aspect: "1:1", model: "test", key: "k", status: "ready", file: `images/${image}.webp`, createdAt: Date.now() } as never);
    await storage().put(`images/${image}.webp`, "picture");
    const id = `w_${newId("n").slice(2)}`;
    await db.insert(library).values({ id, ownerId: who, kind: "image", title: "A pump", widget: { kind: "image", data: { asset: image } }, boardId: board.id, thingId: "t1", createdAt: Date.now() } as never);
    saved[s.id] = id; pictures[s.id] = image;
    await db.insert(recall).values({ id: newId("a"), ownerId: who, courseId: s.courseId, slideId: null, key: `k-${s.id}`, step: { id: "s1", say } as never, askings: [], gap: 1, lastAt: 1, createdAt: 1 } as never);
    await db.insert(calls).values({ id: newId("call"), createdAt: 1, role: "live", servedModel: "test", reasoningEffort: "none", affinityKey: `${s.courseId}:${s.id}`, promptTokens: 1, cachedPromptTokens: 0, completionTokens: 1, totalMs: 1, retries: 0, status: "ok" } as never);
  }
  await savePrefs({ ...(await getPrefs(who)), wishes: "Explain it like football." }, who);
  return { b, who, own, inOwn, inBio, saved, pictures };
}

beforeAll(async () => {
  vi.stubGlobal("fetch", async (url: string) => (String(url).includes("/speak")
    ? new Response("mp3 sound")
    : Response.json({ metadata: { duration: 1 }, results: { channels: [{ alternatives: [{ words: [] }] }] } })));
  await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
  await db.update(courses).set({ catalog: "biology", ownerId: null }).where(eq(courses.id, "bio"));
});
beforeEach(() => {
  slept = Promise.resolve();
  vi.spyOn(console, "log").mockImplementation(() => {});
  fake.reset();
});

it("every table is one we know how to clear of a person", () => {
  expect(TABLES.filter((t) => erase.wayTo(t) === null).map(getTableName)).toEqual([]);
});

describe("an account", () => {
  it("goes with everything in it, files too, and leaves everybody else's alone", async () => {
    const before = files();
    const ann = await busyLearner(), bob = await busyLearner();
    ann.b.take(await r.signup.POST(ann.b.req("POST", { name: "Ann", email: "ann@x.io", password: "the password" })));
    await r.mail.POST(ann.b.req("POST", { email: "Ann@x.io" }));
    const token = ann.b.token();
    expect(await ann.b.id()).toBe(ann.who);
    expect((await tablesWith(ann.who)).length).toBeGreaterThan(5);
    expect(files().filter((f) => f.startsWith("speech/")).length).toBe(10); // a sentence of each of the four sessions and one they share, each with its times

    const res = ann.b.take(await r.account.DELETE(ann.b.req("DELETE")));
    expect(res.status).toBe(204);
    for (const word of [ann.who, ann.own, ann.inOwn.id, ann.inBio.id, "ann@x.io"]) expect(await tablesWith(word), word).toEqual([]);
    expect(await findPerson(token)).toBeNull();
    expect(await findPerson(ann.b.token())).toBeNull(); // the new cookie is a visitor's

    // Bob's are all there, the library's course too, and what's left on disk is his.
    expect(await db.select().from(nodes).where(eq(nodes.sessionId, bob.inBio.id))).not.toHaveLength(0);
    expect(await db.select().from(slides).where(eq(slides.courseId, "bio"))).not.toHaveLength(0);
    const left = files().filter((f) => !before.includes(f)).join("\n");
    for (const word of [ann.who, ann.own, ...Object.values(ann.pictures), `pic_${ann.inBio.id.slice(2).toLowerCase()}`]) expect(left).not.toContain(word);
    for (const word of [bob.who, bob.own, ...Object.values(bob.pictures)]) expect(left).toContain(word);
    expect(left.match(/speech\/.*mp3/g)).toHaveLength(2); // Bob's own sentences: the shared one is recorded again when it's next said
  });

  it("leaves the recordings of what he says to everybody in a course that stays", async () => {
    const [slide] = await db.select().from(slides).where(eq(slides.courseId, "bio")).orderBy(slides.order).limit(1);
    const toAll = "The heart is a pump with two sides.", toHer = "You asked about goldfish, and theirs has only one.", hello = "Hi, I'm the one who teaches here.";
    await db.insert(preparedLessons).values({ slideId: slide.id, courseId: "bio", version: 1, targets: [], steps: [{ say: toAll }], checkedAt: 1, createdAt: 1 });
    const b = browser(), session = await lib.createSession("bio", await b.id());
    await lib.warmedUp(session.id);
    const node = session.nodes.find((n) => n.slideId === slide.id)!;
    await db.insert(lessons).values({ id: newId("l"), version: 1, sessionId: session.id, nodeId: node.id, status: "ready", createdAt: Date.now(), steps: [{ id: "i0", say: hello }, { id: "s1", say: toAll }, { id: "s2", say: toHer }] as never });
    const before = files();
    for (const say of [hello, toAll, toHer]) await new Promise<void>((done) => { void speak(say, languageOf(say, null), (e) => { if (e.type === "done") done(); }); });
    const recorded = (kind: string) => files().filter((f) => !before.includes(f) && f.startsWith("speech/") && f.endsWith(kind));
    await vi.waitFor(() => expect(recorded(".json")).toHaveLength(3)); // kept beside saying it
    await r.account.DELETE(b.req("DELETE"));
    await runsSettled();
    expect([recorded(".mp3").length, recorded(".json").length]).toEqual([2, 2]);
    await db.delete(preparedLessons).where(eq(preparedLessons.slideId, slide.id));
  });

  it("is gone over once more, for what was still being written", async () => {
    const eve = await busyLearner(), { promise, resolve: wake } = Promise.withResolvers<void>();
    slept = promise;
    await r.account.DELETE(eve.b.req("DELETE"));
    await db.insert(nodes).values({ id: newId("n"), sessionId: eve.inBio.id, parentId: null, kind: "generated", label: "late", title: "late", status: "ready", order: 1, createdAt: Date.now() } as never);
    await db.insert(maps).values({ courseId: eve.own, topic: "late", owner: eve.who, status: "ready", catalog: null, createdAt: 1 });
    await storage().put(`maps/${eve.own}/unit-1/2.html`, "late");
    expect(await tablesWith(eve.inBio.id)).toEqual(["nodes"]);
    wake();
    await runsSettled();
    for (const word of [eve.who, eve.own, eve.inBio.id]) expect(await tablesWith(word)).toEqual([]);
    expect(files().join()).not.toContain(eve.own);
  });

  it("can't be deleted from another website", async () => {
    const b = browser(), who = await b.id();
    expect((await r.account.DELETE(b.req("DELETE", undefined, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect(await db.select().from(users).where(eq(users.id, who))).toHaveLength(1);
  });

  it("leaves a course of the library that they were the first to ask for", async () => {
    const b = browser(), who = await b.id();
    await db.insert(maps).values({ courseId: "bio", topic: "Biology", owner: who, status: "ready", catalog: "biology", createdAt: 1 });
    await r.account.DELETE(b.req("DELETE"));
    expect(await db.select({ owner: maps.owner }).from(maps).where(eq(maps.courseId, "bio"))).toEqual([{ owner: "install" }]);
    expect(await db.select().from(courses).where(eq(courses.id, "bio"))).toHaveLength(1);
  });
});

describe("a course", () => {
  it("of their own goes whole, and what they saved from it stays with its picture", async () => {
    const cat = await busyLearner();
    expect((await r.course.DELETE(cat.b.req("DELETE"), of(cat.own))).status).toBe(204);
    expect(await tablesWith(cat.own)).toEqual([]);
    expect(await tablesWith(cat.inOwn.id)).toEqual(["images"]); // the saved picture's
    expect(await tablesWith(cat.inBio.id)).not.toEqual([]);
    const picture = cat.pictures[cat.inOwn.id];
    expect((await ownImage(picture, cat.who)).key).toBe(`images/${picture}.webp`);
    await expect(ownImage(picture, "u_somebodyelse")).rejects.toThrow();

    // And goes when the saved thing goes.
    expect((await r.saved.DELETE(cat.b.req("DELETE"), of(cat.saved[cat.inOwn.id]))).status).toBe(204);
    expect(await tablesWith(picture)).toEqual([]);
    expect(files().join()).not.toContain(picture);
  });

  it("of the library stays for everyone, and leaves their collection with what they did in it", async () => {
    const dan = await busyLearner();
    expect((await r.course.DELETE(dan.b.req("DELETE"), of("bio"))).status).toBe(204);
    expect(await db.select().from(slides).where(eq(slides.courseId, "bio"))).not.toHaveLength(0);
    expect(await db.select().from(sessions).where(eq(sessions.id, dan.inBio.id))).toHaveLength(0);
    expect((await db.select().from(shelf)).filter((s) => s.userId === dan.who)).toEqual([]);
    expect((await db.select().from(recall)).filter((q) => q.ownerId === dan.who).map((q) => q.courseId)).toEqual([dan.own]);
  });

  it("of somebody else is as if it didn't exist, and one being made says so", async () => {
    const fay = await busyLearner(), gus = browser();
    expect((await r.course.DELETE(gus.req("DELETE"), of(fay.own))).status).toBe(404);
    await db.update(courses).set({ busyAt: Date.now() }).where(eq(courses.id, fay.own));
    await db.update(slides).set({ status: "digesting" }).where(eq(slides.courseId, fay.own));
    const res = await r.course.DELETE(fay.b.req("DELETE"), of(fay.own));
    expect(res.status).toBe(409);
    expect((await res.json() as { error: string }).error).toMatch(/still being made/);
    expect(await db.select().from(events).where(eq(events.sessionId, fay.inOwn.id))).toHaveLength(1);
  });
});

describe("smaller things", () => {
  it("somebody else's saved thing can't be deleted", async () => {
    const hal = await busyLearner(), ida = browser();
    expect((await r.saved.DELETE(ida.req("DELETE"), of(hal.saved[hal.inBio.id]))).status).toBe(404);
    expect(await db.select().from(library).where(eq(library.ownerId, hal.who))).toHaveLength(2);
  });
  it("he forgets them, and their switches stay", async () => {
    const jan = await busyLearner();
    await savePrefs({ ...(await getPrefs(jan.who)), teaching: false }, jan.who);
    expect((await r.memory.DELETE(jan.b.req("DELETE"))).status).toBe(204);
    expect(await getPrefs(jan.who)).toMatchObject({ teaching: false });
    expect((await getPrefs(jan.who)).wishes).toBeUndefined();
    expect((await db.select().from(recall)).filter((q) => q.ownerId === jan.who)).toEqual([]);
  });
  it("an email comes off the mailing list, whatever was on it", async () => {
    const b = browser();
    await r.mail.POST(b.req("POST", { email: "kim@x.io" }));
    for (const email of [" Kim@x.io", "nobody@x.io"]) expect((await r.mail.DELETE(b.req("DELETE", { email }))).status).toBe(200);
    expect(await db.select().from(mailingList).where(eq(mailingList.email, "kim@x.io"))).toEqual([]);
  });
  it("counters forget too: an email that was typed is never written down", async () => {
    const { takeTry } = await import("../../lib/account/people");
    await takeTry("typed@x.io");
    expect(JSON.stringify(await db.select().from(limits))).not.toContain("typed@x.io");
    expect(JSON.stringify(await db.select().from(spending))).not.toContain("@");
  });
});
