import { dir } from "./setup";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Stands in for the model, Wikipedia and the slide writer. The import is the real one.
let briefReply: object = { teachable: true, title: "The water cycle", audience: "children of about 10", language: "en", searches: ["Water cycle"] };
const section = (title: string) => ({ title, point: `About ${title}.`, template: "concept_bullets" });
const planReply = (first = ["Water goes round", "The sun lifts it", "Clouds let it go"]) => ({
  units: [{ title: "Round and round", about: "You can explain the cycle.", sections: first.map(section) },
    { title: "Where it goes", about: "You can follow a drop.", sections: [section("Into the ground"), section("Into the sea"), section("Into the ice")] }],
  used: [1],
});
let plan: object = planReply();
const roles: string[] = [];
vi.mock("../../lib/fireworks", () => ({
  callModel: async ({ role, nodeKey }: { role: string; nodeKey?: string }) => {
    roles.push(nodeKey === "brief" || nodeKey === "plan" ? nodeKey : role);
    const text = role === "map_plan" ? JSON.stringify(nodeKey === "brief" ? briefReply : plan)
      : role === "digest" ? JSON.stringify({ title: "From the model", keyPoints: ["k"], concepts: ["c"], prerequisites: [], likelyConfusions: [], summary: "About it." })
      : JSON.stringify({ goal: "Goal.", conceptMap: [{ text: "A", level: 0 }], misconceptions: [], tone: "Plain." });
    return { text, record: { status: "ok" } };
  },
}));
vi.mock("../../lib/roadmap/material", () => ({
  findMaterial: async () => [{ title: "Water cycle", url: "https://en.wikipedia.org/wiki/Water_cycle", text: "Water moves…" }, { title: "Water Cycle (band)", url: "https://x", text: "A band." }],
}));
const made: string[] = [];
vi.mock("../../lib/roadmap/slides", async (real) => ({
  ...(await real<typeof import("../../lib/roadmap/slides")>()),
  makeUnitSlides: async (_b: unknown, _ctx: unknown, unit: { n: number; sections: { title: string }[] }) => {
    made.push(...unit.sections.map((s) => s.title));
    return unit.sections.map((s) => Buffer.from(`<!doctype html><section data-slide><h1>${s.title}</h1><p>Some words about ${s.title}.</p></section>`));
  },
}));

const { db, maps, mapUnits, courses, slides } = await import("../../lib/db");
const { startMap, mapDone, resumeMaps, startUnit } = await import("../../lib/roadmap/pipeline");
const { STALE_MS } = await import("../../lib/ingest/busy");
const { readMap, startsOf, createMap, setMap, setUnit } = await import("../../lib/roadmap/store");
const { addUploads, ingestionDone } = await import("../../lib/ingest/pipeline");
const { unitSlideKey } = await import("../../lib/roadmap/slides");
const { storage } = await import("../../lib/storage");
const { addedFromCatalog } = await import("../../lib/ingest/catalog");

/** The server stopped a while ago: nobody has said since that they are busy with a course (lib/ingest/busy.ts). Another one looks. */
const restart = async () => {
  await db.update(courses).set({ busyAt: Date.now() - STALE_MS - 1 });
  for (const key of ["__learneaseMaps", "__learneaseIngest"]) (globalThis as unknown as Record<string, { resumedAt: number }>)[key].resumedAt = 0;
  await resumeMaps();
};
const finished = async (courseId: string) => { await mapDone(courseId); await ingestionDone(courseId); };

beforeEach(() => {
  briefReply = { teachable: true, title: "The water cycle", audience: "children of about 10", language: "en", searches: ["Water cycle"] };
  plan = planReply();
  roles.length = 0;
  made.length = 0;
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

describe("making a course map", () => {
  it("makes the course at once, plans it, and makes unit 1 through the import like any upload", async () => {
    const started = await startMap({ topic: "  the water   cycle ", owner: "v_test0000000000a" });
    expect(started).toMatchObject({ created: true });
    const courseId = (started as { courseId: string }).courseId;
    expect(await readMap(courseId)).toMatchObject({ status: "planning", topic: "the water cycle", units: [] });
    await finished(courseId);
    const map = (await readMap(courseId))!;
    expect(map.status).toBe("ready");
    expect(map.sources).toEqual([{ title: "Water cycle", url: "https://en.wikipedia.org/wiki/Water_cycle" }]); // the band wasn't used
    expect(map.units.map((u) => [u.n, u.status, u.slideIds.length])).toEqual([[1, "ready", 3], [2, "planned", 0]]);
    expect(map.units[1].opensAt).toBeGreaterThan(Date.now() + 23 * 3600_000);
    const course = (await db.select().from(courses).where(eq(courses.id, courseId)).limit(1))[0]!;
    expect(course).toMatchObject({ title: "The water cycle", ownerId: "v_test0000000000a" });
    const own = (await db.select().from(slides).where(eq(slides.courseId, courseId)));
    expect(own.map((s) => [s.sourceKind, s.status, s.title])).toEqual([["html", "ready", "Water goes round"], ["html", "ready", "The sun lifts it"], ["html", "ready", "Clouds let it go"]]);
    expect(course.latestPackVersion).toBe(1);
    expect(roles.slice(0, 2)).toEqual(["brief", "plan"]);
    expect(await startsOf("v_test0000000000a", Date.now())).toHaveLength(1);
  }, 60_000);

  it("fails with words the student can read when what they typed can't be taught, and doesn't count it", async () => {
    briefReply = { teachable: false, title: "", audience: "", language: "", searches: [] };
    const { courseId } = await startMap({ topic: "asdfgh", owner: "v_test0000000000b" }) as { courseId: string };
    await finished(courseId);
    expect(await readMap(courseId)).toMatchObject({ status: "failed", error: expect.stringMatching(/couldn't tell what to teach/), units: [] });
    expect(await startsOf("v_test0000000000b", Date.now())).toEqual([]);
  });

  it("makes a catalog entry with only a plan through the same pipeline, with its own slides as unit 1, once", async () => {
    plan = planReply(["A fraction is a part of a whole", "The same amount, written two ways", "Which is bigger, 3/4 or 5/8?", "Adding fractions with different bottoms", "Fractions on a number line"]);
    const first = await startMap({ catalog: "fractions", owner: "v_test0000000000c" }) as { courseId: string; created: boolean };
    expect(first.created).toBe(true);
    expect(await startMap({ catalog: "fractions", owner: "v_test0000000000d" })).toEqual({ courseId: first.courseId, created: false });
    expect(await startMap({ catalog: "vlas", owner: "v_test0000000000c" })).toEqual({ error: "hasSlides" });
    expect(await startMap({ catalog: "nothing", owner: "v_test0000000000c" })).toEqual({ error: "unknown" });
    await finished(first.courseId);
    expect((await readMap(first.courseId))!.units[0]).toMatchObject({ status: "ready", sections: expect.arrayContaining(["Fractions on a number line"]) });
    // In the collection of each person who made it; one course for both.
    expect((await addedFromCatalog("v_test0000000000c")).fractions).toBe(first.courseId);
    expect((await addedFromCatalog("v_test0000000000d")).fractions).toBe(first.courseId);
    expect((await db.select().from(courses).where(eq(courses.id, first.courseId)).limit(1))[0]!.title).toBe("Fractions you can see");
  }, 60_000);
});

describe("after a restart", () => {
  it("goes on planning from the last step it had stored", async () => {
    const courseId = await createMap({ topic: "the water cycle", title: "the water cycle", owner: "v_test0000000000e", catalog: null });
    await setMap(courseId, { brief: briefReply as never, material: [{ title: "Water cycle", url: "https://w", text: "…" }] });
    await restart();
    await finished(courseId);
    expect(roles).not.toContain("brief");
    expect(await readMap(courseId)).toMatchObject({ status: "ready", units: [{ status: "ready" }, { status: "planned" }] });
    expect((await db.select().from(maps).where(eq(maps.courseId, courseId)).limit(1))[0]!.resumed).toBe(1);
  }, 60_000);

  it("gives up with a readable error when it was stopped twice", async () => {
    const courseId = await createMap({ topic: "tides", title: "tides", owner: "v_test0000000000f", catalog: null });
    await setMap(courseId, { resumed: 1 });
    await restart();
    expect(await readMap(courseId)).toMatchObject({ status: "failed", error: expect.stringMatching(/stopped twice/) });
  });

  it("hands over only the slides a unit hadn't handed over yet", async () => {
    const courseId = await createMap({ topic: "the water cycle", title: "The water cycle", owner: "v_test0000000000g", catalog: null });
    const p = planReply();
    await db.transaction(async (tx) => {
      for (const [i, u] of p.units.entries()) await tx.insert(mapUnits).values({ courseId, n: i + 1, title: u.title, about: u.about, sections: u.sections as never });
      await tx.update(maps).set({ status: "ready", brief: briefReply as never, material: [] }).where(eq(maps.courseId, courseId));
    });
    // Cut off after the first of its three files was stored.
    const files = ["Water goes round", "The sun lifts it", "Clouds let it go"].map((t) => Buffer.from(`<!doctype html><section data-slide><h1>${t}</h1><p>Words.</p></section>`));
    await Promise.all(files.map((f, i) => storage().put(unitSlideKey(courseId, 1, i), f)));
    await setUnit(courseId, 1, { phase: "importing", startedAt: Date.now(), fromOrder: 1 });
    await addUploads(courseId, [{ name: "1.html", data: files[0] }]);
    // Its import is a run of its own, which says the course is busy while it reads: the restart comes after it.
    await ingestionDone(courseId);
    await restart();
    await finished(courseId);
    const unit = (await readMap(courseId))!.units[0];
    expect(unit.status).toBe("ready");
    expect(unit.slideIds).toHaveLength(3);
    expect((await db.select().from(slides).where(eq(slides.courseId, courseId))).map((s) => s.title)).toEqual(["Water goes round", "The sun lifts it", "Clouds let it go"]);
    expect(made).toEqual(["Water goes round", "The sun lifts it", "Clouds let it go"]); // the writer is asked, and finds them on disk
  }, 60_000);

  it("makes a unit again from nothing when all its slides failed", async () => {
    const started = await startMap({ topic: "the water cycle", owner: "v_test0000000000h" }) as { courseId: string };
    await finished(started.courseId);
    const unit = (await readMap(started.courseId))!.units[0];
    await db.update(slides).set({ status: "failed" }).where(eq(slides.courseId, started.courseId));
    expect((await readMap(started.courseId))!.units[0].status).toBe("failed");
    await startUnit(started.courseId, 1);
    await finished(started.courseId);
    const again = (await readMap(started.courseId))!.units[0];
    expect(again.status).toBe("ready");
    expect(again.slideIds.some((id) => unit.slideIds.includes(id))).toBe(false);
    expect((await db.select().from(slides).where(eq(slides.courseId, started.courseId)))).toHaveLength(3);
  }, 60_000);
});

void dir;
