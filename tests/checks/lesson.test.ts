// A slide made in a lesson is shown at once, looked at behind the student's back, and corrected in its place. And "I think
// this is wrong", from the route to the database. The model is scripted; everything else, Chromium too, is the real thing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NodeRow } from "../../lib/sessions";
import type { AskStreamEvent } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake, liveJson, making } from "../orchestrator/fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-checks-"));
process.env.LEARNEASE_SECOND_LOOK = "on";
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { answers, checks, db, lessons, nodes, places, sessions, spending } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { startAsk } = await import("../../lib/orchestrator");
const { correctSlide } = await import("../../lib/agents/second-look");
const { wantedBy } = await import("../../lib/buttons");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const report = (await import("../../app/api/sessions/[id]/reports/route")).POST;
const corrections = (await import("../../app/api/sessions/[id]/corrections/route")).GET;

const svg = (label: string) => `<section data-slide class="concept_diagram" lang="en"><h1>Water leaves the cell</h1><div class="body"><figure>
<svg viewBox="0 0 1000 600" role="img"><title>A cell in salt water</title><circle cx="500" cy="300" r="180" class="fill-1"/><line x1="500" y1="300" x2="900" y2="300" class="stroke-2 arrow"/><text x="420" y="80">${label}</text></svg>
</figure></div><!-- summary: ${label} --></section>`;
const WRONG = { what: "The arrow points into the cell.", why: "In salt water the water leaves the cell.", fix: "Turn the arrow round." };
const look = (wrong: object[]) => JSON.stringify({ shows: "A cell and an arrow.", wrong });
/** Other checks go by the same role, such as the one of what he answers. */
const looks = () => fake.of("router").filter((c) => c.user.startsWith("ROLE: check_slide"));
const onLook = (answer: (nth: number) => string | Promise<string>) => { fake.script.router = (o) => (o.user.startsWith("ROLE: check_slide") ? answer(looks().length - 1) : "{}"); };

let sessionId = "";
const p2 = async () => (await db.select().from(sessions).where(eq(sessions.id, sessionId)))[0].p2;
const branch = async () => (await db.select().from(nodes).where(and(eq(nodes.sessionId, sessionId), eq(nodes.kind, "branch"))))[0];
const rows = (kind: "slide" | "report") => db.select().from(checks).where(and(eq(checks.sessionId, sessionId), eq(checks.kind, kind)));
const checked = async () => { await vi.waitFor(async () => expect(await rows("slide")).toHaveLength(1), { timeout: 60_000, interval: 200 }); return (await rows("slide"))[0]; };
async function askForSlide(onEvent?: (e: AskStreamEvent) => void) {
  const trunk = (await lib.sessionView(sessionId)).nodes;
  const seen: AskStreamEvent[] = [];
  const { finished } = await startAsk(sessionId, { nodeId: trunk[2].id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Draw it", source: "popover" }, (e) => { seen.push(e); onEvent?.(e); });
  await finished;
  return seen;
}
/** What the page hears about corrected slides, and whether one is still being looked at. `cookie`: who asks. */
const heard = async (cookie = "") => {
  const res = await corrections(new Request("http://localhost/x", { headers: { cookie } }), { params: Promise.resolve({ id: sessionId }) });
  return { status: res.status, ...(await res.json()) };
};

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.restoreAllMocks();
  if (!process.env.LOUD) for (const m of ["log", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  fake.reset();
  sessionId = (await lib.createSession("bio")).id;
  await lib.warmedUp(sessionId);
  fake.reset();
  fake.script.live = () => liveJson([making("Water leaves the cell")]);
  fake.script.slide_builder = () => svg("first try");
});

describe("a slide made in a lesson", () => {
  it("reaches the student before anyone has looked at it, and is corrected in its place", async () => {
    const looked = Promise.withResolvers<void>();
    onLook(async (nth) => { if (nth === 0) await looked.promise; return look(nth === 0 ? [WRONG] : []); });
    fake.script.repair = () => svg("put right");
    const seen = await askForSlide();
    const ready = seen.find((e) => e.type === "slide.ready");
    expect(ready?.type === "slide.ready" && ready.node.html).toContain("first try"); // the question is over, and nobody has answered the look yet
    const node = await branch();
    expect(await heard()).toMatchObject({ list: [], looking: true }); // so the page asks again
    await db.insert(lessons).values({ id: "l_unread", version: 1, sessionId, nodeId: node.id, status: "ready", steps: [], createdAt: 1 });
    looked.resolve();
    expect(await checked()).toMatchObject({ verdict: "wrong", outcome: "fixed", nodeId: node.id, reply: WRONG.why, before: expect.stringContaining("first try") });
    expect(await branch()).toMatchObject({ id: node.id, status: "ready", title: "Water leaves the cell", summary: "put right", html: expect.stringContaining("put right") });
    expect(await p2()).toMatch(/was wrong and was corrected\. What was wrong: .*leaves the cell.* It now shows: put right/);
    expect((await db.select().from(lessons).where(eq(lessons.id, "l_unread")))[0].status).toBe("failed"); // so it's written again
    expect(await heard()).toMatchObject({ list: [{ nodeId: node.id, label: node.label, title: "Water leaves the cell", what: WRONG.why, taken: false }], looking: false });
  }, 90_000);

  it("isn't touched when it holds, and its look isn't part of the question's own timings", async () => {
    onLook(() => look([]));
    await askForSlide();
    expect(await checked()).toMatchObject({ verdict: "holds", outcome: "kept", calls: 1 });
    expect((await branch()).html).toContain("first try");
    expect(looks()[0].eventId).toBeUndefined();
    expect(await heard()).toMatchObject({ list: [], looking: false });
  }, 90_000);

  /** A slide nobody has looked at yet, and then the look at it, with what the builder was asked for. */
  async function lookedAt(brief: (node: NodeRow) => Promise<string>) {
    process.env.LEARNEASE_SECOND_LOOK = "off";
    await askForSlide().finally(() => { process.env.LEARNEASE_SECOND_LOOK = "on"; });
    fake.script.repair = () => svg("still wrong");
    const node = await branch();
    const job = { title: null, fallbackTitle: "x", template: "concept_diagram" as const, plainText: await brief(node), parentLabel: "3", label: node.label };
    await correctSlide({ system: "s", affinityKey: `bio:${sessionId}` }, { node, job, point: "" });
    return branch();
  }

  it("becomes a plain one that says what is so when no picture comes right, and never shows what a button means to the builder", async () => {
    onLook(() => look([WRONG]));
    const { html, status } = await lookedAt(async () => wantedBy({ question: null, preset: "visual" }, "a cell in fresh water.")!);
    expect(status).toBe("ready");
    expect(html).toContain("the water leaves the cell");
    expect(html).not.toMatch(/The student wants|still wrong/);
  }, 90_000);

  it("is taken away when the answer it was made from is false itself, and nothing is known to be so", async () => {
    onLook(() => look([{ ...WRONG, why: "" }]));
    const { status } = await lookedAt(async (node) => {
      const text = "The water goes into the cell.";
      await db.insert(answers).values({ id: "a_saved", sessionId, nodeId: node.id, eventId: "e_x", source: "popover", selection: { kind: "slide", bbox: null, text: "" }, text, status: "ready", createdAt: 1, promotedNodeId: node.id });
      return `Turn this answer, which the student saved, into one slide: ${text}`;
    });
    expect(looks().at(-1)!.user).toContain("- The water goes into the cell.");
    expect(looks().at(-1)!.user).not.toContain("Turn this answer");
    expect(status).toBe("failed");
    expect(await heard()).toMatchObject({ list: [{ taken: true }] });
  }, 90_000);

  it("ends the lesson that was written for it, also for a student who is in the middle of it", async () => {
    const looked = Promise.withResolvers<void>();
    onLook(async (nth) => { if (nth === 0) await looked.promise; return look(nth === 0 ? [WRONG] : []); });
    fake.script.repair = () => svg("put right");
    await askForSlide();
    const node = await branch();
    await db.insert(lessons).values({ id: "l_read", version: 1, sessionId, nodeId: node.id, status: "ready", steps: [], createdAt: 1 });
    await db.insert(places).values({ sessionId, nodeId: node.id, lessonId: "l_read", stepId: "s1" });
    looked.resolve();
    await checked();
    expect((await db.select().from(lessons).where(eq(lessons.id, "l_read")))[0].status).toBe("failed");
  }, 90_000);

  it("never overwrites a slide that was made again meanwhile", async () => {
    const looked = Promise.withResolvers<void>();
    onLook(async (nth) => { if (nth === 0) await looked.promise; return look(nth === 0 ? [WRONG] : []); });
    fake.script.repair = () => svg("put right");
    await askForSlide();
    await vi.waitFor(() => expect(looks()).toHaveLength(1), { timeout: 30_000 });
    await db.update(nodes).set({ html: svg("another one") }).where(eq(nodes.id, (await branch()).id));
    looked.resolve();
    await vi.waitFor(() => expect(looks()).toHaveLength(2), { timeout: 60_000 });
    await new Promise((r) => setTimeout(r, 300));
    expect((await branch()).html).toContain("another one");
    expect(await rows("slide")).toEqual([]);
  }, 90_000);
});

describe("\"I think this is wrong\"", () => {
  const send = async (slide: string, said: string, cookie = "") => {
    const res = await report(new Request("http://localhost/x", { method: "POST", body: JSON.stringify({ slide, said }), headers: { "content-type": "application/json", cookie } }), { params: Promise.resolve({ id: sessionId }) });
    return { status: res.status, body: await res.json() };
  };
  const answer = (over: object) => JSON.stringify({ work: "Worked out.", verdict: "holds", where: "", reply: "Salt pulls the water out, so the arrow points outwards.", fix: "", ...over });

  it("makes him correct a slide of his own, and keeps what the student wrote", async () => {
    onLook(() => look([])); // the first look found nothing
    await askForSlide();
    const node = await branch();
    await checked();
    fake.calls = [];
    fake.script.live = () => answer({ verdict: "wrong", where: "slide", reply: "The arrow has to point out of the cell.", fix: "Turn the arrow round." });
    fake.script.repair = () => svg("put right");
    expect(await send(node.label, "the arrow points the wrong way")).toEqual({ status: 200, body: { verdict: "wrong", reply: "The arrow has to point out of the cell.", slide: "correcting" } });
    const [asked] = fake.of("live");
    expect(asked.user).toContain("the arrow points the wrong way");
    expect(asked.picture).toMatch(/^data:image\/webp/);
    expect(await rows("report")).toMatchObject([{ said: "the arrow points the wrong way", verdict: "wrong", outcome: "noted", reply: "The arrow has to point out of the cell." }]);
    expect(await heard()).toMatchObject({ list: [], looking: true }); // so the page asks again, also after it was loaded anew
    await vi.waitFor(async () => expect((await branch()).html).toContain("put right"), { timeout: 60_000, interval: 200 });
    expect(fake.of("repair")[0].user).toContain("Turn the arrow round.");
    await vi.waitFor(async () => expect(await heard()).toMatchObject({ list: [{ nodeId: node.id }], looking: false }));
  }, 90_000);

  it("shows why it holds, changes nothing, and says so to no later answer", async () => {
    fake.script.live = () => answer({});
    const [first] = (await lib.sessionView(sessionId)).nodes;
    const before = await p2();
    expect((await send(first.label, "")).body).toEqual({ verdict: "holds", reply: expect.stringContaining("Salt pulls"), slide: null });
    expect(await p2()).toBe(before);
    expect(await rows("report")).toMatchObject([{ verdict: "holds", outcome: "kept", said: "" }]);
  }, 90_000);

  it("never changes the teacher's slide, and remembers what is so for every later answer", async () => {
    fake.script.live = () => answer({ verdict: "wrong", where: "slide", reply: "It should say 23 pairs.", fix: "Say 23 pairs." });
    const [first] = (await lib.sessionView(sessionId)).nodes;
    expect((await send(first.label, "it says 24 pairs")).body.slide).toBe("teachers");
    expect(await p2()).toContain("the student found a mistake in what the slide says. What is so: It should say 23 pairs.");
    expect(fake.of("repair")).toEqual([]);
  }, 90_000);

  it("keeps the report when the model is away, and says that it can't be checked", async () => {
    fake.script.live = () => new Error("402 no money");
    const [first] = (await lib.sessionView(sessionId)).nodes;
    expect((await send(first.label, "hm")).body).toEqual({ verdict: null, reply: "", slide: null });
    expect(await rows("report")).toMatchObject([{ said: "hm", verdict: "unchecked", outcome: "noted" }]);
  }, 90_000);

  it("is kept on a day when he can't look into it, and says when he can", async () => {
    const token = newToken(), cookie = `${COOKIE}=${token}`;
    const me = await personFor(token);
    await db.update(sessions).set({ ownerId: me.id }).where(eq(sessions.id, sessionId));
    const day = 24 * 3600_000, starts = Math.floor(Date.now() / day) * day;
    await db.insert(spending).values({ key: `person:${me.id}:day`, starts, until: starts + day, amount: 100_000_000 });
    const [first] = (await lib.sessionView(sessionId)).nodes;
    const { status, body } = await send(first.label, "it says 24 pairs", cookie);
    expect(status).toBe(200);
    expect(body).toMatchObject({ verdict: null, slide: null, reply: expect.stringMatching(/you can ask again in/) });
    expect(await rows("report")).toMatchObject([{ said: "it says 24 pairs", verdict: "unchecked", outcome: "noted", calls: 0 }]);
    expect(fake.of("live")).toEqual([]);
    // Somebody who sends the same all day fills no table with it.
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await send(first.label, "again", cookie)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 429, 429]);
  }, 90_000);

  it("is nobody else's to send or to read, and needs a slide that's there", async () => {
    const [mine, other] = [newToken(), newToken()];
    await db.update(sessions).set({ ownerId: (await personFor(mine)).id }).where(eq(sessions.id, sessionId));
    const [first] = (await lib.sessionView(sessionId)).nodes;
    expect((await send(first.label, "x", `${COOKIE}=${other}`)).status).toBe(404);
    expect((await heard(`${COOKIE}=${other}`)).status).toBe(404);
    expect((await heard(`${COOKIE}=${mine}`)).status).toBe(200);
    expect((await send("99", "x", `${COOKIE}=${mine}`)).status).toBe(404);
    expect(await rows("report")).toEqual([]);
  }, 90_000);
});
