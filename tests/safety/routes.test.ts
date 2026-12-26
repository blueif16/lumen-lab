// The budget through the real route handlers: what is refused when somebody's day is used, what still works, and what a
// lesson that has begun may go on with.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { biology } from "../orchestrator/courses";
import { fake, liveJson, making, say } from "../orchestrator/fake-model";
import { makePptx } from "../fixtures/make-pptx";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-budget-routes-"));
vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
// Who he is (lib/teaching/intro.ts) stands in front of a session's first lesson. It has its own tests (tests/lesson/intro.test.ts); these are about the slide's lesson.
vi.mock("../../lib/teaching/intro", async (real) => ({ ...(await real<object>()), introStep: async () => null }));
// The slides of a file are counted and paid for here; reading them, in a real browser, is tests/ingest's.
vi.mock("../../lib/ingest/flow", () => ({ ingestRun: async () => {} }));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null, startPicture: () => "pic_x", keepingPicture: async () => {} }));
vi.mock("../../lib/speech", async (real) => ({ ...(await real<object>()), speak: async (_: string, __: string, send: (e: unknown) => void) => { send({ type: "done" }); return 1; } }));

const { courses, db, events, slideNotes, spending } = await import("../../lib/db");
const { ServiceError } = await import("../../lib/service");
const { getCourse } = await import("../../lib/ingest/courses");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const lib = await import("../../lib/sessions");
const { newId } = await import("../../lib/ids");
const { LESSON_CENTS, limitsNow, PAID } = await import("../../lib/budget");
const r = {
  sessions: await import("../../app/api/sessions/route"),
  tree: await import("../../app/api/sessions/[id]/tree/route"),
  ask: await import("../../app/api/sessions/[id]/ask/route"),
  lessons: await import("../../app/api/sessions/[id]/lessons/route"),
  pictures: await import("../../app/api/sessions/[id]/pictures/route"),
  uploads: await import("../../app/api/courses/[id]/uploads/route"),
  sign: await import("../../app/api/courses/[id]/uploads/sign/route"),
  courses: await import("../../app/api/courses/route"),
  room: await import("../../app/api/room/route"),
};

const browser = (token = newToken()) => ({
  cookie: `${COOKIE}=${token}`,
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
  it("is known to be refused before it's asked for, also on the front page, which is made once for everybody", async () => {
    const words = async (who: typeof ann) => ((await (await r.room.GET(who.get())).json()) as { words: string | null }).words;
    expect(await words(ann)).toBeNull();
    await used(DAY);
    expect(await words(ann)).toMatch(/You can start something new in /);
    // Somebody who only looks: nothing is counted, and there's room.
    const before = await db.select().from(spending);
    expect(await words(browser())).toBeNull();
    expect(await db.select().from(spending)).toEqual(before);
  });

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

describe("a file with many slides", () => {
  const PARTS = 4;
  const send = async (course: string) => {
    const deck = await makePptx(Array.from({ length: PARTS }, (_, i) => ({ items: [{ kind: "title", lines: [`Slide ${i + 1}`] }] })));
    const form = new FormData();
    form.append("files", new File([new Uint8Array(deck)], "deck.pptx"));
    const body = new Response(form), bytes = await body.arrayBuffer();
    return r.uploads.POST(new Request("http://localhost/x", { method: "POST", headers: { cookie: ann.cookie, "content-type": body.headers.get("content-type")!, "content-length": String(bytes.byteLength) }, body: bytes }), of(course));
  };
  const own = async () => (await (await r.courses.POST(ann.post({ title: "Mine" }))).json() as { id: string }).id;

  it("is paid for by the slide, and is taken out again, file and all, when there are too many to pay for", async () => {
    const course = await own();
    const res = await send(course);
    expect(res.status).toBe(202);
    const { slideIds } = await res.json() as { slideIds: string[] };
    expect(slideIds).toHaveLength(PARTS);
    expect(await spent()).toBeCloseTo((PAID.upload.cents + PARTS * PAID.readSlide.cents) * 1000);

    // Room to begin, but not for all that is in it: as if each slide cost far more, so that four are too many.
    const many = await own(), price = PAID.readSlide as { cents: number }, { cents } = price;
    await db.delete(spending);
    vi.stubEnv("LEARNEASE_BUDGET", `person.day=${(LESSON_CENTS + 1) / 100}`);
    price.cents = LESSON_CENTS;
    try {
      const no = await send(many);
      expect(no.status).toBe(429);
      expect((await no.json() as { opensAt: number }).opensAt).toBeGreaterThan(Date.now());
    } finally {
      price.cents = cents;
      vi.unstubAllEnvs();
    }
    expect((await getCourse(many, await ann.id()))!.slides).toEqual([]);
    expect(fs.existsSync(path.join(process.env.LEARNEASE_DATA_DIR!, "courses", many, "uploads"))
      ? fs.readdirSync(path.join(process.env.LEARNEASE_DATA_DIR!, "courses", many, "uploads")) : []).toEqual([]);
    expect(await spent()).toBe(PAID.upload.cents * 1000); // the slides that aren't read aren't paid for
  });
  it("isn't asked for when today is used up, so no empty course is left behind", async () => {
    await used(DAY);
    const before = (await db.select().from(courses)).length;
    const res = await r.courses.POST(ann.post({ title: "Mine" }));
    expect(res.status).toBe(429);
    expect((await res.json() as { error: string }).error).toMatch(/lesson/);
    expect(await db.select().from(courses)).toHaveLength(before);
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
    // The one that is being written is still theirs. A new one isn't.
    expect((await r.lessons.POST(ann.post({ nodeId: session.nodes[1].id, targets: [], reason: "open" }), of(session.id))).status).toBe(429);
    expect((await r.tree.GET(ann.get(), of(session.id))).status).toBe(200);
  });
});

/** The page's events, once the stream is over. */
const told = async (res: Response) => [...(await res.text()).matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]) as { type: string; lesson?: { steps: { say: string }[] } });

describe("a lesson when nothing more may be spent on them", () => {
  const open = async (i: number) => r.lessons.POST(ann.post({ nodeId: session.nodes[i].id, targets: [], reason: "open" }), of(session.id));
  const kept = { why: "Salt can't get through, so water does.", everyday: null, mistake: null, terms: [], before: [], questions: [], beyond: [] };
  beforeEach(async () => { await db.delete(slideNotes); });

  it("is the one that is kept for the slide, without a call to the model, and it stays theirs", async () => {
    await db.insert(slideNotes).values({ slideId: "bio-slide-2", courseId: "bio", version: 1, createdAt: 1, notes: kept } as never);
    await used(DAY * 10);
    fake.calls = [];
    for (const types of [["lesson.started", "lesson.step", "lesson.ready"], ["lesson.ready"]]) {
      const res = await open(1);
      expect(res.status).toBe(200);
      const seen = await told(res);
      expect(seen.map((e) => e.type)).toEqual(types);
      expect(seen.at(-1)!.lesson!.steps.map((s) => s.say)).toEqual([kept.why]);
    }
    expect(fake.calls).toEqual([]);
    expect(await spent()).toBe(DAY * 10 * 1000);
    expect((await open(2)).status).toBe(429); // nothing is kept for that one
  });

  it("is the one they had already", async () => {
    fake.script.lesson = () => JSON.stringify({ missed: "", ask: null, stops: [], alone: null, steps: [say("Water moves."), say("So it does.")] });
    const before = await spent();
    expect((await told(await open(1))).at(-1)!.type).toBe("lesson.ready");
    const written = await spent();
    expect(written - before).toBe(PAID.lesson.cents * 1000);
    await told(await open(1)); // again, with room for it: it's there, so it isn't counted
    expect(await spent()).toBe(written);
    await used(DAY * 10);
    fake.calls = [];
    expect((await told(await open(1))).at(-1)!.lesson!.steps.map((s) => s.say)).toEqual(["Water moves.", "So it does."]);
    expect(fake.of("lesson")).toEqual([]);
    expect((await r.lessons.POST(ann.post({ nodeId: session.nodes[1].id, targets: [], reason: "played" }), of(session.id))).status).toBe(429); // what is said after a game has to be written
  });
});

describe("a question while the model is away", () => {
  const away = () => new ServiceError("model", "refused", 402, "402 the plan has ended", true);
  const ask = (more: object = {}) => r.ask.POST(ann.post({ nodeId: session.nodes[0].id, selection: SLIDE, preset: null, question: "Why?", source: "chat", ...more }), of(session.id));
  beforeEach(() => used(7));

  it("costs them nothing when no answer came", async () => {
    fake.script.live = away;
    expect((await told(await ask())).map((e) => e.type)).toEqual(["accepted", "error", "done"]);
    expect(await spent()).toBe(7000);
  });
  it("costs them nothing when it was a button for a slide, and no slide came", async () => {
    fake.script.slide_builder = away;
    expect((await told(await ask({ question: null, preset: "visual" }))).map((e) => e.type)).toContain("slide.failed");
    expect(await spent()).toBe(7000);
  });
  it("counts when they got something: the first words of it, or words without the slide", async () => {
    const paid = 7000 + PAID.question.cents * 1000;
    fake.script.live = (o) => { o.onDelta?.(liveJson([say("Because."), say("And")]).slice(0, -30)); return away(); };
    expect((await told(await ask())).map((e) => e.type)).toContain("lesson.step");
    expect(await spent()).toBe(paid);
    fake.script.live = () => liveJson([making("A")]);
    fake.script.slide_builder = away;
    expect((await told(await ask())).map((e) => e.type)).toContain("slide.failed");
    expect(await spent()).toBe(paid + PAID.question.cents * 1000);
  });
  it("counts when the model was there and wrote nothing that can be used", async () => {
    fake.script.live = () => "Sorry.";
    expect((await told(await ask())).map((e) => e.type)).toContain("error");
    expect(await spent()).toBe(7000 + PAID.question.cents * 1000);
  });
  it("a slide that is tried again, or made from an answer, costs nothing either until it's there", async () => {
    const repair = (await import("../../app/api/nodes/[id]/repair/route")).POST, promote = (await import("../../app/api/answers/[id]/promote/route")).POST;
    await told(await ask()); // an answer that is kept
    fake.script.slide_builder = away;
    await told(await ask({ question: null, preset: "visual" }));
    const { nodes } = await lib.sessionView(session.id);
    const failed = nodes.find((n) => n.status === "failed")!, answer = nodes[0].answers[0];
    const again = async () => ({ ...(await (await repair(ann.post({ reason: "retry", issues: [] }), of(failed.id))).json()) }) as { status: string };
    const keep = async () => (await (await promote(ann.post({}), of(answer.id))).json()) as { status: string };
    const before = await spent();
    expect([(await again()).status, (await keep()).status, await spent()]).toEqual(["failed", "failed", before]);
    fake.script.slide_builder = () => '<section data-slide class="concept_bullets"><h1>Salt</h1><ul class="points"><li><p>Water moves.</p></li></ul><!-- summary: Water moves. --></section>';
    expect([(await again()).status, (await keep()).status, await spent()]).toEqual(["ready", "ready", before + 2 * PAID.slide.cents * 1000]);
  });
  it("on a board is given back too", async () => {
    const { createBoard } = await import("../../lib/board/store");
    const turn = (await import("../../app/api/boards/[id]/turn/route")).POST;
    const board = await createBoard({ sessionId: session.id, nodeId: session.nodes[0].id, title: "Salt" });
    fake.script.board = away;
    const ask = () => turn(ann.post({ input: { source: "typed", text: "Why?" }, events: [] }), of(board.id));
    expect((await told(await ask())).map((e) => e.type)).toEqual(["accepted", "error", "done"]);
    expect(await spent()).toBe(7000);
    fake.script.board = () => JSON.stringify({ aim: "", items: [] });
    await told(await ask());
    expect(await spent()).toBe(7000 + PAID.boardTurn.cents * 1000);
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
  }, 20_000); // thirteen real questions, on a machine that may be busy
  it("isn't paid for when it isn't answered: asking in a loop doesn't use up what is there for everybody", async () => {
    while (await lib.takeAskSlot(session.id)); // the minute's questions are used
    await used(7);
    for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(429);
    expect(await spent()).toBe(7000);
  });
});
