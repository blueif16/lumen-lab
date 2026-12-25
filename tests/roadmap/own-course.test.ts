// Another name for a course, and deleting it, through the real routes: only for the person who made it, never for a course of
// the library, and a name they gave stays when the plan finds one of its own.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dir } from "./setup";
import { eq } from "drizzle-orm";
import { copy } from "../../lib/copy";

vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));
const { db, courses, maps, mapUnits, slides } = await import("../../lib/db");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const { createCourse, isTheirs, courseOpenTo } = await import("../../lib/ingest/courses");
const { createMap, setCourseTitle, setMap } = await import("../../lib/roadmap/store");
const { PATCH, DELETE } = await import("../../app/api/courses/[id]/route");

const somebody = async () => {
  const token = newToken(), who = (await personFor(token)).id;
  const req = (method: string, body?: unknown, headers: Record<string, string> = {}) => new Request("http://localhost/x", { method, headers: { cookie: `${COOKIE}=${token}`, ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const at = (id: string) => ({ params: Promise.resolve({ id }) });
  return { who, name: (id: string, body: unknown, headers?: Record<string, string>) => PATCH(req("PATCH", body, headers), at(id)), remove: (id: string) => DELETE(req("DELETE"), at(id)) };
};
const titleOf = async (id: string) => (await db.select().from(courses).where(eq(courses.id, id)))[0]?.title;

beforeEach(() => { for (const m of ["log", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {}); });

describe("another name for a course", () => {
  it("is taken from the person who made it, without the spaces around it", async () => {
    const ann = await somebody(), { id } = await createCourse("notes final 2", null, ann.who);
    const res = await ann.name(id, { title: "  Weather \n maps " });
    expect([res.status, (await res.json()).title, await titleOf(id)]).toEqual([200, "Weather maps", "Weather maps"]);
  });

  it("is refused without one, from somebody else, for a course of the library, and from another website", async () => {
    const ann = await somebody(), bob = await somebody(), { id } = await createCourse("Mine", null, ann.who), ours = await createCourse("The heart", "heart");
    for (const title of ["", "  ", "x".repeat(121), 7]) expect((await ann.name(id, { title })).status).toBe(400);
    const no = async (res: Response) => [res.status, (await res.json()).error];
    expect(await no(await bob.name(id, { title: "Bob's" }))).toEqual([404, copy.error.noCourse]);
    expect(await no(await ann.name(ours.id, { title: "Mine" }))).toEqual([403, copy.error.courseShared]);
    expect((await ann.name(id, { title: "Theirs" }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect([await titleOf(id), await titleOf(ours.id)]).toEqual(["Mine", "The heart"]);
    // The page offers it to the same people.
    const mine = async (course: string, who: string | null) => isTheirs((await courseOpenTo(course, who))!, who);
    expect([await mine(id, ann.who), await mine(ours.id, ann.who), await mine((await createCourse("From before accounts")).id, null)]).toEqual([true, false, false]);
  });

  it("stays when the plan finds a name of its own afterwards", async () => {
    const ann = await somebody(), topic = "how tides work";
    const id = await createMap({ topic, title: topic, owner: ann.who, catalog: null });
    await setCourseTitle(id, "Tides", topic);
    expect(await titleOf(id)).toBe("Tides");
    const other = await createMap({ topic, title: topic, owner: ann.who, catalog: null });
    await ann.name(other, { title: "For Monday" });
    await setCourseTitle(other, "Tides", topic);
    expect(await titleOf(other)).toBe("For Monday");
  });
});

describe("deleting a course from its page", () => {
  it("works as soon as it is made, and not while something in it is still being made", async () => {
    const ann = await somebody(), id = await createMap({ topic: "tides", title: "Tides", owner: ann.who, catalog: null });
    const status = async () => (await ann.remove(id)).status;
    expect(await status()).toBe(409); // being planned
    await setMap(id, { status: "ready" });
    await db.insert(mapUnits).values({ courseId: id, n: 1, title: "One", about: "", sections: [], phase: "making" });
    expect(await status()).toBe(409);
    await db.update(mapUnits).set({ phase: "imported", slideIds: ["sl_1"] }).where(eq(mapUnits.courseId, id));
    await db.insert(slides).values({ id: "sl_1", courseId: id, order: 1, title: "", status: "digesting", html: "", sourceKind: "html", srcPath: "x" });
    expect(await status()).toBe(409);
    await db.update(slides).set({ status: "ready" }).where(eq(slides.id, "sl_1"));
    expect(await status()).toBe(204); // the server that made it was busy with it a moment ago
    expect([await titleOf(id), (await db.select().from(maps).where(eq(maps.courseId, id))).length, await status()]).toEqual([undefined, 0, 404]);
    // One whose slides are still on their way has nothing in it yet.
    expect((await ann.remove((await createCourse("Slides", null, ann.who)).id)).status).toBe(409);
  });
});

void dir;
