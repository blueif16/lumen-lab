// Day two of a course map, with the real pipeline, import, sessions, routes and the browser's own store. Only the model, the
// articles and the drawing of a unit's slides are scripted.
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dir } from "../roadmap/setup";
import { fake, say } from "../orchestrator/fake-model";

vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null }));
vi.mock("../../lib/roadmap/material", () => ({ findMaterial: async () => [{ title: "Vaccine", url: "https://en.wikipedia.org/wiki/Vaccine", text: "Vaccines…" }] }));
vi.mock("../../lib/roadmap/slides", async (real) => ({
  ...(await real<typeof import("../../lib/roadmap/slides")>()),
  makeUnitSlides: async (_b: unknown, _ctx: unknown, unit: { sections: { title: string }[] }) =>
    unit.sections.map((s) => Buffer.from(`<!doctype html><section data-slide><h1>${s.title}</h1><p>Some words about ${s.title}.</p></section>`)),
}));

const { db, mapUnits, nodes, places, sessions, slides } = await import("../../lib/db");
const { startMap, startUnit, mapDone } = await import("../../lib/roadmap/pipeline");
const { ingestionDone } = await import("../../lib/ingest/pipeline");
const { readMap } = await import("../../lib/roadmap/store");
const lib = await import("../../lib/sessions");
const { openSlide, openUnit, whereInUnit } = await import("../../app/learn/[sessionId]/unit");
const HELLO = (await import("../../lib/teaching/intro")).helloFor("");
const { startOf, bringsBack } = await import("../../components/deck/opened");
const { createSessionStore } = await import("../../lib/client/session-store");
const { currentStep } = await import("../../lib/lesson/loop");
const { endOf, wayOn } = await import("../../components/guide/end");
const { readPlay, savePlay, DEFAULT_PLAY } = await import("../../lib/client/speech");
const routes = {
  tree: (await import("../../app/api/sessions/[id]/tree/route")).GET,
  lessons: (await import("../../app/api/sessions/[id]/lessons/route")).POST,
  trail: (await import("../../app/api/sessions/[id]/trail/route")).POST,
  refresh: (await import("../../app/api/sessions/[id]/refresh/route")).POST,
} as Record<string, (r: Request, c: { params: Promise<{ id: string }> }) => Promise<Response>>;

const section = (title: string) => ({ title, point: `About ${title}.`, template: "concept_bullets" });
const ONE = ["What a vaccine shows", "What stays behind"], TWO = ["Why a second dose", "Why every year"];
const plan = { units: [{ title: "What it leaves", about: "You can explain it.", sections: ONE.map(section) }, { title: "Doses", about: "You can say why.", sections: TWO.map(section) }], used: [1] };
const digest = { title: "A slide", keyPoints: ["k"], concepts: ["c"], prerequisites: [], likelyConfusions: [], summary: "About it." };

let kept: Map<string, string>;
let courseId: string;
const done = async () => { await mapDone(courseId); await ingestionDone(courseId); };

beforeEach(async () => {
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  fake.reset();
  fake.script.map_plan = ({ nodeKey }) => JSON.stringify(nodeKey === "brief" ? { teachable: true, title: "Vaccines", audience: "adults", language: "en", searches: ["Vaccine"] } : plan);
  fake.script.digest = () => JSON.stringify(digest);
  fake.script.lesson = () => JSON.stringify({ missed: "Why.", steps: [say("One."), say("Two.")] });
  const other = () => JSON.stringify({ goal: "Goal.", conceptMap: [{ text: "A", level: 0 }], misconceptions: [], tone: "Plain." });
  for (const role of ["course_brief", "brief"] as never[]) fake.script[role] = other as never;
  kept = new Map();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  vi.stubGlobal("navigator", { userActivation: { hasBeenActive: true } });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const [, id, what] = /^\/api\/sessions\/([^/]+)\/(\w+)$/.exec(url) ?? [];
    return routes[what] ? routes[what](new Request(`http://x${url}`, init), { params: Promise.resolve({ id }) }) : Response.json({});
  });
  savePlay({ ...DEFAULT_PLAY, play: false });
  courseId = ((await startMap({ topic: "vaccines", owner: "install" })) as { courseId: string }).courseId;
  await done();
}, 60_000);
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** What the course's page does with "Study unit n", and then the lesson's page and the deck. */
async function study(sessionId: string, n: number | string) {
  const session = await lib.getSession(sessionId);
  const at = await (typeof n === "string" ? openSlide(session, n) : openUnit(session, n));
  const store = createSessionStore(sessionId, at && (() => startOf(at)));
  const stop = store.start();
  await vi.waitFor(() => expect(store.getState().status).toBe("ready"));
  store.teach({ type: "pace", play: readPlay(sessionId).play, gap: 1500 }); // as components/deck/Deck.tsx does
  const title = () => store.getState().nodes.find((x) => x.id === store.getState().currentId)?.title;
  const hears = () => currentStep(store.getState().loop)?.say;
  // They go on once he has said who he is, which he does only on the first slide they begin in the session.
  const untilHe = (says: string) => vi.waitFor(() => { if (says !== HELLO && hears() === HELLO) store.teach({ type: "next" }); expect(hears()).toBe(says); }, 8000);
  return { at, store, stop, title, hears, untilHe };
}
/** A day goes by, and they press "Make unit 2". */
async function makeUnitTwo() {
  await db.update(mapUnits).set({ startedAt: Date.now() - 25 * 3600_000 }).where(eq(mapUnits.courseId, courseId));
  await startUnit(courseId, 2);
  await done();
}
const trunkOf = async (sessionId: string) => (await db.select().from(nodes).where(eq(nodes.sessionId, sessionId))).sort((a, b) => a.order - b.order).map((n) => n.title);

describe("a unit opened on purpose", () => {
  it("goes from unit 1 to unit 2 in the same session, which was begun before unit 2 was made", async () => {
    expect((await readMap(courseId))!.units.map((u) => u.status)).toEqual(["ready", "planned"]);
    const { id } = await lib.createSession(courseId);
    const day1 = await study(id, 1);
    expect(day1.title()).toBe(ONE[0]);
    await day1.untilHe(HELLO);
    await day1.untilHe("One.");
    for (const say of ["Two.", "One.", "Two."]) { day1.store.teach({ type: "next" }); await day1.untilHe(say); }
    expect(day1.title()).toBe(ONE[1]);
    day1.store.teach({ type: "next" });
    await vi.waitFor(() => expect(day1.store.getState().loop.ended).toBe(true)); // the press waits while that lesson is still being written
    await vi.waitFor(async () => expect((await db.select().from(places).where(eq(places.sessionId, id))).map((p) => p.done)).toEqual([true, true]));
    day1.stop();

    await makeUnitTwo();
    expect((await readMap(courseId))!.units[1].status).toBe("ready");
    expect(await trunkOf(id)).toEqual(ONE); // the session doesn't know of it yet

    const day2 = await study(id, 2);
    expect(await trunkOf(id)).toEqual([...ONE, ...TWO]);
    expect(day2.title()).toBe(TWO[0]);
    await day2.untilHe("One."); // the lesson has begun, on unit 2's first slide
    expect(day2.store.getState().loop.resumes).toBe(false);
    expect(day2.store.getState().info!.updateAvailable).toBe(false);
    day2.stop();
  }, 60_000);

  it("a slide that is pressed on the course's page opens the lesson there, in the same session, and he begins", async () => {
    const { id } = await lib.createSession(courseId);
    const first = await study(id, 1);
    await first.untilHe("One.");
    first.stop();
    await makeUnitTwo();
    const slideOf = async (title: string) => (await db.select().from(slides).where(eq(slides.courseId, courseId))).find((s) => s.title === title || s.html?.includes(title))!.id;
    const pressed = await study(id, await slideOf(TWO[1])); // of a unit that this session doesn't know of yet, past its first slide
    expect(pressed.title()).toBe(TWO[1]);
    await pressed.untilHe("One.");
    pressed.stop();
    const back = await study(id, await slideOf(ONE[0])); // one they've been on: it opens there and offers to go on
    expect(back.title()).toBe(ONE[0]);
    expect(back.at!.begins).toBe(false);
    back.stop();
    expect(await openSlide(await lib.getSession(id), "sl_ofanothercourse")).toBeNull();
  }, 60_000);

  it("at the end of unit 1 the lesson knows what comes after it, and goes on into unit 2 without being opened again", async () => {
    const { id } = await lib.createSession(courseId);
    const me = await study(id, 1);
    const end = () => { const s = me.store.getState(); return endOf(s.info!.units, s.nodes, s.loop.places); };
    expect(end()).toMatchObject({ unit: 1, slides: 2, next: { n: 2, title: "Doses", status: "planned" }, open: [{ title: ONE[0] }, { title: ONE[1] }] });
    expect(wayOn(end().next!, Date.now())).toBeNull();
    await makeUnitTwo();
    expect(await me.store.studyUnit(2)).toBe(true);
    expect(me.title()).toBe(TWO[0]);
    await me.untilHe("One.");
    expect(end()).toMatchObject({ unit: null, next: null, slides: 4 });
    me.stop();
  }, 60_000);

  it("adds the new slides once when two tabs open it at the same time, and both are on its first slide", async () => {
    const { id } = await lib.createSession(courseId);
    await makeUnitTwo();
    const row = await lib.getSession(id);
    const [a, b] = await Promise.all([openUnit(row, 2), openUnit(row, 2)]);
    expect(await trunkOf(id)).toEqual([...ONE, ...TWO]);
    expect(a).toEqual(b);
    expect((await lib.sessionView(id)).nodes.find((n) => n.id === a!.nodeId)?.title).toBe(TWO[0]);
    const latest = (await db.select().from(sessions).where(eq(sessions.id, id)))[0];
    expect(latest.packVersion).toBeGreaterThan(row.packVersion);
  }, 60_000);

  it("goes back to where they stopped in it, also when they pressed another unit in between", async () => {
    const { id } = await lib.createSession(courseId);
    await makeUnitTwo();
    const two = await study(id, 2);
    await two.untilHe("One.");
    two.store.teach({ type: "next" });
    await two.untilHe("Two.");
    await vi.waitFor(async () => expect(await db.select().from(places).where(eq(places.sessionId, id))).toHaveLength(1));
    two.stop();
    const one = await study(id, 1);
    expect(one.title()).toBe(ONE[0]);
    await one.untilHe("One.");
    one.stop();
    const again = await study(id, 2);
    expect(again.title()).toBe(TWO[0]);
    // They have been here, so he offers to go on and doesn't begin by himself.
    expect([again.at!.begins, again.store.getState().loop.resumes, again.hears()]).toEqual([false, true, undefined]);
    again.stop();
  }, 60_000);

  it("leaves a new session to begin by itself, and a unit that isn't made opens nothing", async () => {
    const { id } = await lib.createSession(courseId);
    expect(await openUnit(await lib.getSession(id), 2)).toBeNull();
    const one = await study(id, 1);
    expect(one.at!.untouched).toBe(true);
    await one.untilHe("One.");
    one.stop();
  }, 60_000);

  it("in Play he talks when they have just pressed something. Opened by its address it's the same slide and first sentence, and he waits", async () => {
    await makeUnitTwo();
    savePlay({ ...DEFAULT_PLAY, play: true });
    for (const pressed of [true, false]) {
      const { id } = await lib.createSession(courseId);
      const row = await lib.getSession(id);
      await db.insert(places).values({ sessionId: id, nodeId: (await openUnit(row, 1))!.nodeId, lessonId: "l", stepId: "s1", done: true, updatedAt: 1 } as never);
      vi.stubGlobal("navigator", { userActivation: { hasBeenActive: pressed } });
      const two = await study(id, 2);
      expect([two.title(), two.store.getState().loop.resumes]).toEqual([TWO[0], false]); // never "We stopped here last time"
      await two.untilHe(HELLO);
      expect(two.store.getState().loop.paused).toBe(!pressed);
      two.stop();
    }
  }, 60_000);
});

describe("where a unit opens", () => {
  const unit = ["a", "b", "c"], v = (...ids: string[]) => ids.map((nodeId) => ({ nodeId, root: nodeId[0] }));
  it.each<[string, string[], string[], string]>([
    ["never opened", [], [], "a"], ["never opened, others were", ["x", "y"], ["x"], "a"], ["stopped on its second slide", ["a", "b", "x"], ["a"], "b"],
    ["stopped on a slide he made for them", ["a", "b.1"], ["a"], "b.1"], ["finished the slide they were on", ["b"], ["b"], "c"],
    ["skipped the first", ["b", "c"], ["b", "c"], "a"], ["finished it all", ["a", "b", "c"], ["a", "b", "c"], "a"],
  ])("%s", (_, visited, finished, at) => expect(whereInUnit(unit, v(...visited), new Set(finished))).toBe(at));
});

describe("questions from an earlier day", () => {
  const H = 3600_000, midnight = 1_000_000 * H, now = midnight + 10 * H;
  const w = (dueAt: number | null, lastAt = midnight - 12 * H, offeredAt: number | null = null) => ({ dueAt, lastAt, offeredAt });
  it("come first when one is due today and they haven't had today's", () => {
    expect(bringsBack([w(midnight + 20 * H)], midnight, now)).toBe(true);
    expect(bringsBack([w(midnight + 30 * H)], midnight, now)).toBe(false);
    expect(bringsBack([w(midnight - H), w(midnight - H, midnight - 12 * H, midnight + H)], midnight, now)).toBe(false);
    expect(bringsBack([], midnight, now)).toBe(false);
  });
});

void dir;
