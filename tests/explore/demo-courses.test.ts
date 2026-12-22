import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-demos-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const { demoCourses } = await import("../../lib/collection");
const { starters } = await import("../../lib/catalog");
const { db, courses, slides, sessions, nodes, places } = await import("../../lib/db");
const heart = async (who: string) => (await demoCourses(who)).find((c) => c.slug === "heart")!;

it("offers every library course that has its slides, also before anyone has added one", async () => {
  const all = await demoCourses("ann");
  expect(all.map((c) => c.slug)).toEqual(starters().map((e) => e.slug));
  for (const c of all) expect(c).toMatchObject({ cover: null, done: 0, sessionId: null });
  expect(all.every((c) => c.slides > 0)).toBe(true);
});

it("shows the first slide once it's read, and goes back only to a lesson of their own", async () => {
  await db.insert(courses).values({ id: "h", title: "Heart", catalog: "heart", createdAt: 1 });
  await db.insert(slides).values([
    { id: "h2", courseId: "h", order: 2, sourceKind: "html", srcPath: "a", status: "ready" },
    { id: "h1", courseId: "h", order: 1, sourceKind: "html", srcPath: "a", status: "digesting" },
  ]);
  expect((await heart("ann")).cover).toBeNull();
  await db.update(slides).set({ status: "ready" });
  expect(await heart("ann")).toMatchObject({ cover: "h1", slides: 2 });

  // One nobody owns, from before accounts, and one of Ben's: neither is Ann's to go on with.
  await db.insert(sessions).values([
    { id: "old", courseId: "h", packVersion: 1, createdAt: 10 },
    { id: "bens", courseId: "h", packVersion: 1, createdAt: 20, ownerId: "ben" },
  ]);
  await db.insert(nodes).values({ id: "n1", sessionId: "old", kind: "trunk", slideId: "h1", label: "1", order: 1, title: "A", status: "ready" });
  await db.insert(places).values({ sessionId: "old", nodeId: "n1", lessonId: "l1", stepId: "s1", done: true });
  expect(await heart("ann")).toMatchObject({ done: 0, sessionId: null });
  // Opened and left before he said anything: still the lesson to go back to.
  expect(await heart("ben")).toMatchObject({ done: 0, sessionId: "bens" });
});
