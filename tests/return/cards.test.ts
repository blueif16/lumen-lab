// The one line on a course's card: every state a course can be in, and once over the database as the page reads it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dir } from "../roadmap/setup";
import type { CourseNow } from "../../components/course/news";
import { copy } from "../../lib/copy";
import type { CourseMap, Unit } from "../../lib/roadmap/types";

vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));
const { lineOf, linesOf } = await import("../../components/course/news");
const { db, courses, mapUnits, nodes, places, recall, sessions, slides } = await import("../../lib/db");
const { createMap, setMap } = await import("../../lib/roadmap/store");
const { createCourse } = await import("../../lib/ingest/courses");
const { NONE } = await import("../../lib/progress");

const H = 3600_000, now = 1_000_000 * H;
const unit = (n: number, status: Unit["status"], ids: string[] = [], opensAt: number | null = null): Unit =>
  ({ n, title: `U${n}`, about: "", sections: ["a", "b"], status, opensAt, slideIds: ids });
const map = (status: CourseMap["status"], ...units: Unit[]): CourseMap => ({ courseId: "c", topic: "tides", status, units, sources: [], createdAt: 0 });
const ready = (...ids: string[]) => ids.map((id) => ({ id, status: "ready" as const }));
const line = (over: Partial<CourseNow>) => lineOf({ map: null, why: null, slides: [], reading: false, progress: NONE, due: 0, ...over }, now);
const at = (slideId: string) => ({ slideId, sessionId: "s" });

describe("a course made from a topic", () => {
  const two = (second: Unit) => ({ map: map("ready", unit(1, "ready", ["a", "b"]), second), slides: ready("a", "b", ...second.slideIds) });
  const finished = { ...NONE, done: ["a", "b"], at: at("b"), lastAt: 1 };
  it.each<[string, Partial<CourseNow>, string]>([
    ["is being planned", { map: map("planning") }, "We're planning it now"],
    ["couldn't be planned, and it's our fault", { map: map("failed"), why: { fault: "ours", error: "", topic: "tides" } }, "We couldn't plan it. Open it to try again"],
    ["couldn't be planned from their words", { map: map("failed"), why: { fault: "topic", error: "", topic: "asdf" } }, "We couldn't tell what to teach here. Open it to say it another way"],
    ["couldn't be planned from their document", { map: map("failed"), why: { fault: "topic", error: "", topic: null } }, "We couldn't find anything to teach in this"],
    ["has its first unit made", { map: map("ready", unit(1, "making"), unit(2, "planned", [], now + 24 * H)) }, "We're making unit 1 now"],
    ["has a first unit they haven't opened", two(unit(2, "planned", [], now + 20 * H)), "Unit 1 is ready for you"],
    ["is in the middle of a unit", { ...two(unit(2, "planned", [], now + 20 * H)), progress: { ...NONE, done: ["a"], started: ["b"], at: at("b"), lastAt: 1 } }, "Unit 1: 1 of 2 slides finished"],
    ["waits for the next day", { ...two(unit(2, "planned", [], now + 14 * H)), progress: finished }, "Unit 2 opens in 14 hours"],
    ["has a unit they can make today", { ...two(unit(2, "planned")), progress: finished }, "You can make unit 2 now"],
    ["has a unit whose hour has come since", { ...two(unit(2, "planned", [], now - 1)), progress: finished }, "You can make unit 2 now"],
    ["has a new unit being made", { ...two(unit(2, "making")), progress: finished }, "We're making unit 2 now"],
    ["has a unit that went wrong", { ...two(unit(2, "failed")), progress: finished, due: 2 }, "Unit 2 couldn't be made. Open the course to try again"],
    ["has a new unit they haven't opened", { ...two(unit(2, "ready", ["c", "d"])), progress: finished }, "Unit 2 is ready for you"],
    ["is where they stopped, not where they once skipped", { ...two(unit(2, "ready", ["c", "d"])), progress: { ...NONE, done: ["a", "c"], started: ["b", "d"], at: at("d"), lastAt: 1 } }, "Unit 2: 1 of 2 slides finished"],
    ["is finished", { ...two(unit(2, "ready", ["c"])), progress: { ...NONE, done: ["a", "b", "c"], at: at("c"), lastAt: 1 } }, "You've finished both units"],
    ["has questions waiting too", { ...two(unit(2, "ready", ["c", "d"])), progress: finished, due: 3 }, "Unit 2 is ready for you, and 3 questions from last time are waiting"],
    ["has a slide that couldn't be read, which nobody can finish", { map: map("ready", unit(1, "ready", ["a", "x"])), slides: [...ready("a"), { id: "x", status: "failed" }], progress: { ...NONE, done: ["a"], lastAt: 1 } }, "You've finished it"],
  ])("%s", (_, over, says) => expect(line(over)).toBe(says));
});

describe("a course from their own slides", () => {
  it.each<[string, Partial<CourseNow>, string]>([
    ["is being read", { slides: [...ready("a"), { id: "b", status: "digesting" }, { id: "c", status: "pending" }], reading: true }, "We're reading the slides, 1 of 3 so far"],
    ["hasn't been opened", { slides: ready("a", "b", "c") }, "3 slides"],
    ["is part of the way", { slides: ready("a", "b", "c"), progress: { ...NONE, done: ["a"], lastAt: 1 }, due: 1 }, "1 of 3 finished, and a question from last time is waiting"],
    ["is finished", { slides: ready("a", "b"), progress: { ...NONE, done: ["a", "b"], lastAt: 1 } }, "You've finished every slide"],
    ["couldn't be read at all", { slides: [{ id: "a", status: "failed" }, { id: "b", status: "failed" }] }, "None of the slides could be read"],
    ["never got a slide", {}, "No slides in it yet"],
  ])("%s", (_, over, says) => expect(line(over)).toBe(says));
});

describe("as the page reads them", () => {
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
  it("one line for each course a person made, and none for anybody else's", async () => {
    const who = "u_ann", t = Date.now();
    const failed = await createMap({ topic: "tides", title: "Tides", owner: who, catalog: null });
    await setMap(failed, { status: "failed", error: copy.maps.error.planFailed });
    const course = await createMap({ topic: "vaccines", title: "Vaccines", owner: who, catalog: null });
    await setMap(course, { status: "ready" });
    const slide = (id: string, order: number) => ({ id, courseId: course, order, title: id, status: "ready" as const, html: "", sourceKind: "html" as const, srcPath: id });
    await db.insert(slides).values([slide("sl1", 1), slide("sl2", 2)]);
    await db.insert(mapUnits).values([
      { courseId: course, n: 1, title: "One", about: "", sections: [], phase: "imported", startedAt: t - 10 * H, slideIds: ["sl1", "sl2"] },
      { courseId: course, n: 2, title: "Two", about: "", sections: [] },
    ]);
    await db.insert(sessions).values({ id: "s1", courseId: course, packVersion: 1, p2: "", createdAt: t - 9 * H, ownerId: who });
    await db.insert(nodes).values(["sl1", "sl2"].map((id, i) => ({ id: `n${i}`, sessionId: "s1", parentId: null, kind: "trunk" as const, slideId: id, label: `${i + 1}`, order: i + 1, title: id, status: "ready" as const })) as never);
    await db.insert(places).values(["n0", "n1"].map((nodeId) => ({ sessionId: "s1", nodeId, lessonId: "l", stepId: "x", done: true })));
    await db.insert(recall).values({ id: "r1", ownerId: who, courseId: course, slideId: "sl1", key: "k", step: { act: { type: "choose" } } as never, askings: [{ at: t - 30 * H, picked: null, right: false, tries: 1, solved: false, helped: false, from: {} }], gap: 1, lastAt: t - 30 * H, dueAt: t - H, createdAt: t - 30 * H });
    const other = await createCourse("Bob's", null, "u_bob");
    const lines = await linesOf(who);
    expect(lines).toEqual({ [failed]: "We couldn't plan it. Open it to try again", [course]: "Unit 2 opens in 14 hours, and a question from last time is waiting" });
    expect(await linesOf("u_bob")).toEqual({ [other.id]: "No slides in it yet" });
    expect(await linesOf("u_nobody")).toEqual({});
    expect((await db.select().from(courses)).length).toBe(3);
  });
});

void dir;
