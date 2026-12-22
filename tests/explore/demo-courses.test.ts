import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-demos-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const { demoCourses, ownCourses } = await import("../../lib/collection");
const { starters } = await import("../../lib/catalog");
const { listSessions } = await import("../../lib/sessions");
const { db, courses, slides, sessions, nodes, places } = await import("../../lib/db");
const heart = async (who: string) => (await demoCourses(who)).find((c) => c.slug === "heart")!;

it("offers every library course that has its slides, also before anyone has added one", async () => {
  const all = await demoCourses("ann");
  expect(all.map((c) => c.slug)).toEqual(starters().map((e) => e.slug));
  for (const c of all) expect(c).toMatchObject({ id: null, cover: null, done: 0 });
  expect(all.every((c) => c.slides > 0)).toBe(true);
});

it("shows the first slide once it's read, and only their own lessons in a course that's everyone's", async () => {
  await db.insert(courses).values({ id: "h", title: "Heart", catalog: "heart", createdAt: 1 });
  await db.insert(slides).values([
    { id: "h2", courseId: "h", order: 2, sourceKind: "html", srcPath: "a", status: "ready" },
    { id: "h1", courseId: "h", order: 1, sourceKind: "html", srcPath: "a", status: "digesting" },
  ]);
  expect(await heart("ann")).toMatchObject({ id: "h", cover: null });
  await db.update(slides).set({ status: "ready" });
  expect(await heart("ann")).toMatchObject({ cover: "h1", slides: 2 });

  // One nobody owns, from before accounts, and one of Ben's: neither is Ann's to go on with.
  await db.insert(sessions).values([
    { id: "old", courseId: "h", packVersion: 1, createdAt: 10 },
    { id: "bens", courseId: "h", packVersion: 1, createdAt: 20, ownerId: "ben" },
  ]);
  await db.insert(nodes).values({ id: "n1", sessionId: "old", kind: "trunk", slideId: "h1", label: "1", order: 1, title: "A", status: "ready" });
  await db.insert(places).values({ sessionId: "old", nodeId: "n1", lessonId: "l1", stepId: "s1", done: true });
  expect((await heart("ann")).done).toBe(0);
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
    { id: "a2", title: "Genes", slides: 1, cover: null, done: 0 },
    { id: "a1", title: "Cells", slides: 2, cover: "a1s2", done: 0 },
  ]);
  // In a course of their own, a lesson from before accounts still counts, as everywhere else.
  await db.insert(sessions).values({ id: "early", courseId: "a1", packVersion: 1, createdAt: 9 });
  expect((await listSessions("a1", "ann")).map((s) => s.id)).toEqual(["early"]);
});
