// A course that couldn't be planned: what stood in the way, and planning it again. The real pipeline, routes and database;
// only the model, the articles and the drawing of slides are scripted.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dir } from "../roadmap/setup";
import { copy } from "../../lib/copy";
import { newId } from "../../lib/ids";
import type { ServiceError } from "../../lib/service";

const { NOT, OK, BRIEF } = vi.hoisted(() => {
  const section = (title: string) => ({ title, point: `About ${title}.`, template: "concept_bullets" });
  return {
    BRIEF: { teachable: true, title: "Vaccines", audience: "adults", language: "en", searches: ["Vaccine"] },
    NOT: { teachable: false, title: "", audience: "", language: "", searches: [] },
    OK: { units: [{ title: "One", about: "You can.", sections: ["A", "B"].map(section) }, { title: "Two", about: "You can too.", sections: ["C", "D"].map(section) }], used: [1] },
  };
});
/** How the model is: it answers, it refuses, or its plan doesn't hold. */
let model: "works" | "refuses" | "nonsense" = "works";
let brief: object = BRIEF;
const asked: { nodeKey?: string; user: string }[] = [];
vi.mock("../../lib/fireworks", () => ({
  callModel: async (o: { role: string; nodeKey?: string; user: string; affinityKey: string }) => {
    const { ServiceError } = await import("../../lib/service");
    const { db, calls } = await import("../../lib/db");
    asked.push(o);
    const refuses = model === "refuses";
    // As the real one does (lib/fireworks.ts, finishRecord): every call is written down with how it went.
    await db.insert(calls).values({ id: `c${Math.random()}`, createdAt: Date.now(), role: o.role as never, nodeKey: o.nodeKey, servedModel: "m", affinityKey: o.affinityKey, totalMs: 1, reasoningEffort: "none", retries: 0,
      status: refuses ? "error" : "ok", error: refuses ? "402 The plan is over." : null });
    if (refuses) throw new ServiceError("model", "refused", 402, "402 The plan is over.", true) satisfies ServiceError;
    const text = o.role === "map_plan" ? (model === "nonsense" ? "{}" : JSON.stringify(o.nodeKey === "brief" ? brief : OK))
      : JSON.stringify({ title: "A slide", keyPoints: ["k"], concepts: ["c"], prerequisites: [], likelyConfusions: [], summary: "About it.", goal: "Goal.", conceptMap: [{ text: "A", level: 0 }], misconceptions: [], tone: "Plain." });
    return { text, record: { status: "ok" } };
  },
}));
vi.mock("../../lib/roadmap/material", () => ({ findMaterial: async () => [{ title: "Vaccine", url: "https://en.wikipedia.org/wiki/Vaccine", text: "Vaccines…" }] }));
vi.mock("../../lib/roadmap/slides", async (real) => ({
  ...(await real<typeof import("../../lib/roadmap/slides")>()),
  makeUnitSlides: async (_b: unknown, _ctx: unknown, unit: { sections: { title: string }[] }) => unit.sections.map((s) => Buffer.from(`<!doctype html><section data-slide><h1>${s.title}</h1><p>Words.</p></section>`)),
}));

const { db, calls, courses, maps, mapUnits, services, spending } = await import("../../lib/db");
const { startMap, mapDone } = await import("../../lib/roadmap/pipeline");
const { ingestionDone } = await import("../../lib/ingest/pipeline");
const { createMap, getMapRow, readMap, setMap, startsOf } = await import("../../lib/roadmap/store");
const { forgetServices } = await import("../../lib/service");
const { PAID } = await import("../../lib/budget");
const { createCourse } = await import("../../lib/ingest/courses");
const { NONE } = await import("../../lib/progress");
const { lineOf } = await import("../../components/course/news");
const { planAtFirst, wasAway } = await import("../../components/course/failed");
const { HELP_AT, words } = await import("../../components/course/words");
const { GET, POST } = await import("../../app/api/maps/[id]/again/route");

const of = (id: string) => ({ params: Promise.resolve({ id }) });
const why = async (id: string) => (await GET(new Request("http://x"), of(id))).json();
const again = (id: string, body: unknown = {}, headers = {}) => POST(new Request("http://x", { method: "POST", headers, body: JSON.stringify(body) }), of(id));
const plan = async (topic: string) => {
  const { courseId } = await startMap({ topic, owner: "install" }) as { courseId: string };
  await mapDone(courseId);
  return courseId;
};
const done = async (id: string) => { await mapDone(id); await ingestionDone(id); };
const count = async () => (await db.select().from(courses)).length;

beforeEach(async () => {
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  [model, brief, asked.length] = ["works", BRIEF, 0];
  for (const t of [maps, calls, services, spending]) await db.delete(t);
  forgetServices();
});

describe("a course that couldn't be planned", () => {
  it("because the model was away: says so, isn't counted, and is planned again in the same course once it's back", async () => {
    model = "refuses";
    const id = await plan("how vaccines work");
    expect((await readMap(id))!.status).toBe("failed");
    expect(await why(id)).toEqual({ fault: "ours", error: copy.maps.error.modelDown, topic: "how vaccines work" });
    expect(await startsOf("install", Date.now())).toEqual([]);

    model = "works";
    const before = await count();
    expect((await again(id)).status).toBe(202);
    expect((await readMap(id))!.status).toBe("planning");
    await done(id);
    expect(await readMap(id)).toMatchObject({ status: "ready", topic: "how vaccines work", units: [{ status: "ready" }, { status: "planned" }] });
    expect(await count()).toBe(before);
    expect(await startsOf("install", Date.now())).toHaveLength(1);
    expect(await why(id)).toBeNull();
  }, 60_000);

  it("before the reason was kept: what they were told was wrong, and the calls of that plan say what happened", async () => {
    const id = await createMap({ topic: "tides", title: "tides", owner: "install", catalog: null });
    await setMap(id, { status: "failed", error: copy.maps.error.planFailed });
    expect(await why(id)).toMatchObject({ fault: "ours", error: copy.maps.error.planFailed });
    // What rows from before Dec 25 hold asks for more words about the topic. There is no box to write them in, and it wasn't their words.
    await setMap(id, { error: "The plan for this course didn't come together. Try again, perhaps with a few more words about what you'd like to learn." });
    expect(await why(id)).toMatchObject({ fault: "ours", error: copy.maps.error.planFailed });
    const now = Date.now(), call = { role: "map_plan" as const, servedModel: "", totalMs: 1, reasoningEffort: "none", retries: 0 };
    await db.insert(calls).values([
      { ...call, id: newId("call"), createdAt: now + 1, affinityKey: `${id}:map`, status: "ok" },
      { ...call, id: newId("call"), createdAt: now + 2, affinityKey: `${id}:map`, status: "error", error: "402 Account suspended" },
      { ...call, id: newId("call"), createdAt: now + 3, affinityKey: "another:map", status: "ok" },
    ]);
    expect(await why(id)).toMatchObject({ fault: "ours", error: copy.maps.error.modelDown });
    // Planned again since then, and stopped for another reason: that call says nothing about it any more.
    await setMap(id, { createdAt: now + 60_000, error: copy.maps.error.stopped });
    expect(await why(id)).toMatchObject({ fault: "ours", error: copy.maps.error.stopped });
  });

  it("when the plan itself didn't hold it says that, and goes on from what was made", async () => {
    const id = await createMap({ topic: "tides", title: "tides", owner: "install", catalog: null });
    await setMap(id, { brief: BRIEF as never });
    model = "nonsense";
    const { planInBackground } = await import("../../lib/roadmap/pipeline");
    await planInBackground(id);
    await mapDone(id);
    expect(await why(id)).toMatchObject({ fault: "ours", error: copy.maps.error.planFailed });
    model = "works";
    asked.length = 0;
    expect((await again(id)).status).toBe(202);
    await done(id);
    expect((await readMap(id))!.status).toBe("ready");
    expect(asked.some((a) => a.nodeKey === "brief")).toBe(false); // it had that already
  }, 60_000);

  it("because we couldn't tell what to teach: they can say it differently, in the same course", async () => {
    brief = NOT;
    const id = await plan("asdfgh");
    expect(await why(id)).toEqual({ fault: "topic", error: copy.maps.error.notTeachable, topic: "asdfgh" });
    brief = BRIEF;
    expect((await again(id, { topic: "  " })).status).toBe(400);
    expect((await again(id, { topic: " how  vaccines work " })).status).toBe(202);
    await done(id);
    expect(await readMap(id)).toMatchObject({ status: "ready", topic: "how vaccines work" });
    expect(asked.findLast((a) => a.nodeKey === "brief")!.user).toContain("how vaccines work");
    expect((await db.select().from(courses).where(eq(courses.id, id)))[0].title).toBe("Vaccines");
  }, 60_000);

  it("is planned once, however often and in however many tabs they press", async () => {
    brief = NOT;
    const id = await plan("asdfgh");
    brief = BRIEF;
    asked.length = 0;
    const all = await Promise.all([again(id), again(id), again(id)]);
    expect(all.map((r) => r.status)).toEqual([202, 202, 202]);
    await done(id);
    expect(asked.filter((a) => a.nodeKey === "brief")).toHaveLength(1);
    expect(await startsOf("install", Date.now())).toHaveLength(1);
    // One course, so one is paid for, whichever tab was first.
    expect((await db.select().from(spending)).filter((s) => s.key === "app:day").map((s) => s.amount)).toEqual([PAID.course.cents * 1000]);
    const late = await again(id);
    expect([late.status, (await late.json()).error]).toEqual([409, words.isPlanned]);
  }, 60_000);

  it.each(["en", "de", "zh", "pl"])("because somebody may be in danger (%s): they read where help is, and nothing is offered but that", async (language) => {
    brief = { ...BRIEF, danger: true, language };
    const typed = "I don't want to live any more";
    const id = await plan(typed);
    const said = await why(id);
    expect(said).toMatchObject({ fault: "danger", topic: null });
    expect(said.error).toContain(HELP_AT);
    // The page has it at the first look, and nothing they typed.
    const page = await planAtFirst(id);
    expect(page.why).toEqual(said);
    expect(JSON.stringify(page)).not.toContain(typed);
    expect(lineOf({ map: page.map, why: page.why, slides: [], reading: false, progress: NONE, due: 0 })).toBe(words.card.danger);
    // It is known by its mark, not by what it says: an ordinary course's reason may name the same place, and this one stays what
    // it is when the plan was cut off and ended in other words.
    expect((await getMapRow(id))!.brief).toMatchObject({ danger: true });
    await setMap(id, { error: copy.maps.error.stopped });
    expect(await why(id)).toEqual(said);
    const other = await createMap({ topic: "helplines", title: "helplines", owner: "install", catalog: null });
    await setMap(other, { status: "failed", error: `Try ${HELP_AT}` });
    expect(await why(other)).toMatchObject({ fault: "ours" });
    // A page that was open before still has the button. It costs nothing and changes nothing.
    asked.length = 0;
    await db.delete(spending);
    const no = await again(id);
    expect([no.status, (await no.json()).error, asked.length, (await db.select().from(spending)).length]).toEqual([409, said.error, 0, 0]);
  }, 60_000);

  it("the page knows at its first look what failed, what is being made, and what was never planned", async () => {
    const failed = await createMap({ topic: "tides", title: "tides", owner: "install", catalog: null });
    expect(await planAtFirst(failed, 5)).toMatchObject({ map: { status: "planning" }, why: null, asOf: 5 });
    await setMap(failed, { status: "failed", error: copy.maps.error.notTeachable });
    expect(await planAtFirst(failed)).toMatchObject({ map: { status: "failed", topic: "tides" }, why: { fault: "topic", topic: "tides" } });
    await setMap(failed, { status: "ready", error: null });
    await db.insert(mapUnits).values({ courseId: failed, n: 1, title: "Two bulges", about: "", sections: [], phase: "making", startedAt: 1 });
    expect(await planAtFirst(failed)).toMatchObject({ map: { status: "ready", units: [{ title: "Two bulges", status: "making" }] }, why: null });
    expect(await planAtFirst((await createCourse("Their slides", null, null)).id, 5)).toEqual({ map: null, why: null, asOf: 5 });
  });

  it("stays as it is while the model is away, past the day's courses, and for a page of another site", async () => {
    model = "refuses";
    const id = await plan("how vaccines work");
    const { failed } = await import("../../lib/service");
    await failed("model", { status: 402, text: "over" });
    const no = await again(id);
    expect([no.status, (await no.json()).error]).toEqual([503, copy.maps.error.modelDown]);
    model = "works";
    forgetServices();
    await db.delete(services);
    for (let i = 0; i < 3; i++) await createMap({ topic: `t${i}`, title: `t${i}`, owner: "install", catalog: null });
    const full = await again(id);
    expect([full.status, (await full.json()).opensAt > Date.now()]).toEqual([429, true]);
    expect((await again(id, {}, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await again("c_nothing")).status).toBe(404);
    expect((await readMap(id))!.status).toBe("failed");
  }, 60_000);
});

describe("whether a call failed because of the model", () => {
  it.each<[string, string | null, boolean]>([
    ["error", "402 Payment required", true], ["error", "Connection error.", true], ["error", "503 overloaded", true], ["timeout", "timed out", true],
    ["error", "model refused: 402 …", true], ["error", "400 The prompt is too long", false], ["ok", null, false],
  ])("%s, %s", (status, error, away) => expect(wasAway({ status, error })).toBe(away));
});

void dir;
