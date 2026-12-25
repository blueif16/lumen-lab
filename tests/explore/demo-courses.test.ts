import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-demos-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const { collection, demoCourses, ownCourses } = await import("../../lib/collection");
const { newsIn } = await import("../../components/course/news");
const { starters } = await import("../../lib/catalog");
const { listSessions } = await import("../../lib/sessions");
const { db, courses, shelf, slides, sessions, nodes, places } = await import("../../lib/db");
const heart = async (who: string) => (await newsIn([{ id: "h", catalog: "heart" }], who)).h;

it("offers every library course that has its slides, also before anyone has added one", async () => {
  const all = await demoCourses();
  expect(all.map((c) => c.catalog)).toEqual(starters().map((e) => e.slug));
  for (const c of all) expect(c.id).toBeNull();
  expect(all.every((c) => c.slides > 0)).toBe(true);
});

it("shows the first slide once it's read, and only their own lessons in a course that's everyone's", async () => {
  await db.insert(courses).values({ id: "h", title: "Heart", catalog: "heart", createdAt: 1 });
  await db.insert(slides).values([
    { id: "h2", courseId: "h", order: 2, sourceKind: "html", srcPath: "a", status: "ready" },
    { id: "h1", courseId: "h", order: 1, sourceKind: "html", srcPath: "a", status: "digesting" },
  ]);
  expect((await demoCourses()).find((c) => c.catalog === "heart")!.id).toBe("h");
  expect(await heart("ann")).toMatchObject({ cover: null, line: "We're reading the slides, 1 of 2 so far", busy: true });
  await db.update(slides).set({ status: "ready" });
  expect(await heart("ann")).toMatchObject({ cover: "h1", line: "2 slides", busy: false });

  // One nobody owns, from before accounts, and one of Ben's: neither is Ann's to go on with.
  await db.insert(sessions).values([
    { id: "old", courseId: "h", packVersion: 1, createdAt: 10 },
    { id: "bens", courseId: "h", packVersion: 1, createdAt: 20, ownerId: "ben" },
  ]);
  await db.insert(nodes).values({ id: "n1", sessionId: "old", kind: "trunk", slideId: "h1", label: "1", order: 1, title: "A", status: "ready" });
  await db.insert(places).values({ sessionId: "old", nodeId: "n1", lessonId: "l1", stepId: "s1", done: true });
  expect((await heart("ann")).line).toBe("2 slides");
  await db.insert(shelf).values({ userId: "ann", courseId: "h", addedAt: 1 });
  expect((await collection("ann")).find((c) => c.id === "h")!.progress.done).toEqual([]);
  expect(await listSessions("h", "ann")).toEqual([]);
  expect((await listSessions("h", "ben")).map((s) => s.id)).toEqual(["bens"]);
});

it("lists the courses they made themselves, newest first, and nobody else's", async () => {
  expect(await ownCourses("ann")).toEqual([]);
  await db.insert(courses).values([
    { id: "a1", title: "Cells", createdAt: 5, ownerId: "ann" }, { id: "a2", title: "Genes", createdAt: 6, ownerId: "ann" },
    { id: "b1", title: "Ben's", createdAt: 7, ownerId: "ben" }, { id: "x1", title: "From before accounts", createdAt: 8 },
  ]);
  await db.insert(slides).values([
    { id: "a1s1", courseId: "a1", order: 1, sourceKind: "html", srcPath: "a", status: "failed" },
    { id: "a1s2", courseId: "a1", order: 2, sourceKind: "html", srcPath: "a", status: "ready" },
    { id: "a2s1", courseId: "a2", order: 1, sourceKind: "html", srcPath: "a", status: "digesting" },
  ]);
  expect(await ownCourses("ann")).toEqual([
    { id: "a2", title: "Genes", catalog: null }, { id: "a1", title: "Cells", catalog: null },
  ]);
  const cards = await newsIn(await ownCourses("ann"), "ann");
  expect([cards.a1.cover, cards.a2.cover]).toEqual(["a1s2", null]);
  // In a course of their own, a lesson from before accounts still counts, as everywhere else.
  await db.insert(sessions).values({ id: "early", courseId: "a1", packVersion: 1, createdAt: 9 });
  expect((await listSessions("a1", "ann")).map((s) => s.id)).toEqual(["early"]);
});
