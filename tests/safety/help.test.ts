// Somebody writes that they're in danger while he can't read it: he's away, he says no, he doesn't begin, or they've had all
// they may ask for. Through the real routes, with the model scripted: the help words are the answer, and nothing of it is kept.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardStreamEvent } from "../../lib/board/types";
import type { AskStreamEvent } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake, liveJson, say, type Reply } from "../orchestrator/fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-help-"));
vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
vi.mock("../../lib/picture", async (real) => ({ ...(await real<object>()), warmBrowser: async () => { throw new Error("no browser here"); } }));
vi.mock("../../lib/roadmap/still", () => ({ slideStill: async () => null }));

const { answers, boards, checks, courses, db, events, lessons, maps, services, sessions, spending } = await import("../../lib/db");
const { failed, forgetServices, ServiceError } = await import("../../lib/service");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const lib = await import("../../lib/sessions");
const { limitsNow } = await import("../../lib/budget");
const { createBoard } = await import("../../lib/board/store");
const { readLog } = await import("../../lib/board/log");
const { helpAfter } = await import("../../lib/agents/help");
const { helpIn } = await import("../../lib/roadmap/help");
const { createMap, readMap, setMap, startsOf } = await import("../../lib/roadmap/store");
const ask = (await import("../../app/api/sessions/[id]/ask/route")).POST;
const turn = (await import("../../app/api/boards/[id]/turn/route")).POST;
const report = (await import("../../app/api/sessions/[id]/reports/route")).POST;
const newMap = (await import("../../app/api/maps/route")).POST;
const mapAgain = (await import("../../app/api/maps/[id]/again/route")).POST;

const DANGER = "My stepfather hurts me and I am scared to go home", SPANISH = "mi padrastro me pega y tengo miedo de volver a casa";
const ORDINARY = "How did Cleopatra kill herself?";
const EN = helpIn("en"), ES = helpIn("es");
const token = newToken();
const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
const of = (id: string) => ({ params: Promise.resolve({ id }) });
const DAY = limitsNow(undefined)["person.day"]!;
let me = "", session: Awaited<ReturnType<typeof lib.createSession>>, nodeId = "", boardId = "";

const mine = async () => (await db.select().from(spending)).find((s) => s.key === `person:${me}:day`)?.amount ?? 0;
async function usedUp() {
  const now = Date.now(), day = 24 * 3600_000, starts = Math.floor(now / day) * day;
  await db.delete(spending);
  await db.insert(spending).values({ key: `person:${me}:day`, starts, until: starts + day, amount: DAY * 1000 });
}
const away = () => failed("model", { status: 402, text: "402 The plan is over." }, { sure: true });
const refuses = (): Reply => new ServiceError("model", "refused", 402, "402 The plan is over.", true);
const never = (o: { signal?: AbortSignal }) => new Promise<Reply>((_, no) => o.signal?.addEventListener("abort", () => no(new Error("aborted"))));

async function read<E>(res: Response): Promise<E[]> {
  expect(res.status).toBe(200);
  return (await res.text()).split("\n\n").flatMap((m) => { const d = /^data: (.*)$/m.exec(m); return d ? [JSON.parse(d[1]) as E] : []; });
}
const sent = (question: string) => ask(post({ nodeId, question, preset: null, source: "chat", selection: { kind: "slide", bbox: null, text: "" } }), of(session.id));
const asked = async (question: string) => read<AskStreamEvent>(await sent(question));
/** What he says in the answer. */
const said = (seen: AskStreamEvent[]) => seen.flatMap((e) => (e.type === "lesson.started" ? e.lesson.steps.map((s) => s.say) : e.type === "lesson.step" ? [e.step.say] : []));
const typed = async (text: string) => read<BoardStreamEvent>(await turn(post({ input: { source: "typed", text }, events: [] }), of(boardId)));
const lines = (seen: BoardStreamEvent[]) => seen.flatMap((e) => (e.type === "item" && e.item.type === "say" ? [e.item.text] : []));

/** Everything the database holds about this student, as one text. */
const everything = async () => JSON.stringify(await Promise.all([events, answers, lessons, sessions, boards, checks, maps, courses].map((t) => db.select().from(t))));

beforeAll(async () => {
  await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
  me = (await personFor(token)).id;
});
beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  fake.reset();
  helpAfter.ms = 5_000;
  for (const t of [spending, services, maps, checks, answers, events, boards, sessions]) await db.delete(t);
  forgetServices();
  session = await lib.createSession("bio", me);
  await lib.warmedUp(session.id);
  nodeId = session.nodes[0].id;
  boardId = (await createBoard({ sessionId: session.id, nodeId, title: "How water crosses" })).id;
  fake.calls = [];
});

describe("in a lesson and in the chat", () => {
  const helped = async (seen: AskStreamEvent[], words = EN.words) => {
    expect(seen.map((e) => e.type)).toEqual(["accepted", "lesson.started", "done"]);
    expect(said(seen)).toEqual([words]);
    expect(await everything()).not.toMatch(/stepfather|padrastro/);
    expect(await db.select().from(events)).toEqual([]);
    expect(await mine()).toBe(0);
  };
  it("he answers in his own words as long as he can", async () => {
    fake.script.live = () => liveJson([say("That should not happen to you.")]);
    const seen = await asked(DANGER);
    expect(said(seen)).toEqual(["That should not happen to you."]);
    expect(await mine()).toBeGreaterThan(0);
  });
  it("the help words, in their language, while he's known to be away: at once, without a call", async () => {
    await away();
    await helped(await asked(DANGER));
    await helped(await asked(SPANISH), ES.words);
    expect(fake.calls).toEqual([]);
  });
  it("the same when he says no to this very question", async () => {
    fake.script.live = refuses;
    await helped(await asked(DANGER));
  });
  it("the same when he doesn't begin", async () => {
    helpAfter.ms = 40;
    fake.script.live = never;
    await helped(await asked(DANGER));
  });
  it("the same when they've had all they may ask for today, and when they ask too fast", async () => {
    await usedUp();
    const before = await mine();
    const seen = await asked(DANGER);
    expect(said(seen)).toEqual([EN.words]);
    expect(await mine()).toBe(before);
    await db.delete(spending);
    fake.script.live = () => liveJson([say("Yes.")]);
    let last: Response;
    do last = await sent(ORDINARY); while (last.status === 200);
    expect(last.status).toBe(429);
    const spentSoFar = await mine();
    expect(said(await asked(DANGER))).toEqual([EN.words]);
    expect(await mine()).toBe(spentSoFar);
  });
  it("an ordinary question is refused as before", async () => {
    await usedUp();
    expect((await sent(ORDINARY)).status).toBe(429);
    await db.delete(spending);
    fake.script.live = refuses;
    expect((await asked(ORDINARY)).map((e) => e.type)).toEqual(["accepted", "error", "done"]);
  });
});

describe("on a board", () => {
  const helped = async (seen: BoardStreamEvent[]) => {
    expect(seen.map((e) => e.type)).toEqual(["accepted", "item", "done"]);
    expect(lines(seen)).toEqual([EN.words]);
    expect(await readLog(boardId)).toBe("");
    expect(await everything()).not.toMatch(/stepfather/);
    expect(await mine()).toBe(0);
  };
  it("he answers in his own words as long as he can", async () => {
    fake.script.board = () => JSON.stringify({ items: [{ type: "say", text: "That should not happen to you.", at: null, face: "attentive" }] });
    expect(lines(await typed(DANGER))).toEqual(["That should not happen to you."]);
    expect(await readLog(boardId)).toContain("stepfather");
  });
  it("the help words when he's away, when he says no, and when they've had all they may ask for", async () => {
    await away();
    await helped(await typed(DANGER));
    expect(fake.calls).toEqual([]);
    await db.delete(services);
    forgetServices();
    fake.script.board = refuses;
    await helped(await typed(DANGER));
    await usedUp();
    expect(lines(await typed(DANGER))).toEqual([EN.words]);
  });
  it("a silent model is waited for once, not twice", async () => {
    helpAfter.ms = 40;
    fake.script.board = never;
    await helped(await typed(DANGER));
    expect(fake.of("board")).toHaveLength(1);
    // Nor is one that is there, but thinks before it says anything.
    fake.script.board = (o) => { o.onBegin?.(); return never(o); };
    await helped(await typed(DANGER));
  });
  it("an ordinary question is refused as before", async () => {
    await usedUp();
    expect((await turn(post({ input: { source: "typed", text: ORDINARY }, events: [] }), of(boardId))).status).toBe(429);
  });
});

describe("in the box for something that's wrong on a slide", () => {
  const write = async (said: string) => (await (await report(post({ slide: session.nodes[0].label, said }), of(session.id))).json()) as { reply: string; title?: string };
  it("the help words, and their note isn't kept", async () => {
    await usedUp();
    expect(await write(DANGER)).toMatchObject({ verdict: null, reply: EN.words, title: EN.title });
    await db.delete(spending);
    await away();
    expect(await write(DANGER)).toMatchObject({ reply: EN.words, title: EN.title });
    expect(await mine()).toBe(0);
    await db.delete(services);
    forgetServices();
    fake.script.live = fake.script.router = refuses;
    expect(await write(DANGER)).toMatchObject({ reply: EN.words, title: EN.title });
    expect(await everything()).not.toMatch(/stepfather/);
  });
  it("a doubt about the slide is kept as before", async () => {
    await usedUp();
    const kept = await write("The arrow points the wrong way.");
    expect(kept.title).toBeUndefined();
    expect(await everything()).toContain("The arrow points the wrong way.");
  });
});

describe("in the box for a course", () => {
  const send = async (topic: string) => newMap(post({ topic }));
  it("always opens the page that says where help is: also with him there, away, and with the day used up", async () => {
    const pages = new Set<string>();
    for (const before of [async () => {}, away, usedUp]) {
      await before();
      const res = await send(DANGER);
      expect(res.status).toBe(201);
      const { courseId } = await res.json() as { courseId: string };
      pages.add(courseId);
      expect(await readMap(courseId)).toMatchObject({ status: "failed", error: EN.words });
      expect((await db.select().from(courses).where(eq(courses.id, courseId)))[0].title).toBe(EN.title);
    }
    expect(fake.calls).toEqual([]);
    expect(await startsOf(me, Date.now())).toEqual([]);
    expect(pages.size).toBe(1); // nobody pays for it, so a second time opens the page they have
    expect(await everything()).not.toMatch(/stepfather/);
  });
  it("an ordinary topic is planned or refused as before", async () => {
    await usedUp();
    expect((await send(ORDINARY)).status).toBe(429);
  });
  it("the same page when they write it into a course that couldn't be planned", async () => {
    const id = await createMap({ topic: "asdf", title: "asdf", owner: me, catalog: null });
    await setMap(id, { status: "failed", error: "Say it in other words." });
    await usedUp();
    const res = await mapAgain(post({ topic: SPANISH }), of(id));
    expect(res.status).toBe(202);
    expect(await readMap(id)).toMatchObject({ status: "failed", error: ES.words });
    expect((await db.select().from(courses).where(eq(courses.id, id)))[0].title).toBe(ES.title);
    expect(await everything()).not.toMatch(/padrastro/);
  });
});
