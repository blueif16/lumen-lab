import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-progress-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const { progressFrom, progressOf, progressOfAll } = await import("../../lib/progress");
const { db, courses, slides, sessions, nodes, places, trail } = await import("../../lib/db");
const { listSessions } = await import("../../lib/sessions");

const base = {
  slideIds: ["s1", "s2", "s3", "s4"],
  sessions: [{ id: "a", createdAt: 100 }, { id: "b", createdAt: 200 }],
  nodes: [
    { id: "a1", sessionId: "a", parentId: null, kind: "trunk" as const, slideId: "s1" },
    { id: "a2", sessionId: "a", parentId: null, kind: "trunk" as const, slideId: "s2" },
    { id: "a2x", sessionId: "a", parentId: "a2", kind: "branch" as const, slideId: null },
    { id: "b1", sessionId: "b", parentId: null, kind: "trunk" as const, slideId: "s1" },
    { id: "b3", sessionId: "b", parentId: null, kind: "trunk" as const, slideId: "s3" },
  ],
  places: [] as { sessionId: string; nodeId: string; done: boolean }[],
  trail: [] as { id: number; sessionId: string; nodeId: string; at: number | null }[],
};

describe("progressFrom", () => {
  it("is nothing for a course never studied", () => {
    expect(progressFrom({ ...base, places: [], trail: [] })).toEqual({ total: 4, done: [], started: [], at: null, lastAt: null });
  });

  it("counts a slide as done when its lesson was finished in any session, once, in the course's order", () => {
    const p = progressFrom({ ...base, places: [
      { sessionId: "b", nodeId: "b3", done: true },
      { sessionId: "a", nodeId: "a1", done: true },
      { sessionId: "b", nodeId: "b1", done: true },
      { sessionId: "a", nodeId: "a2", done: false },
    ] });
    expect(p.done).toEqual(["s1", "s3"]);
    expect(p.started).toEqual(["s2"]);
  });

  it("finished in one session and only opened in another is done", () => {
    const p = progressFrom({ ...base, places: [{ sessionId: "a", nodeId: "a1", done: true }, { sessionId: "b", nodeId: "b1", done: false }] });
    expect(p.done).toEqual(["s1"]);
    expect(p.started).toEqual([]);
  });

  it("is where the last thing in the trail happened, a made slide counting as the slide it grew from", () => {
    const p = progressFrom({ ...base, trail: [
      { id: 1, sessionId: "b", nodeId: "b3", at: 5000 },
      { id: 7, sessionId: "a", nodeId: "a2x", at: 9000 },
      { id: 3, sessionId: "a", nodeId: "a1", at: 7000 },
    ] });
    expect(p.at).toEqual({ slideId: "s2", sessionId: "a" });
    expect(p.lastAt).toBe(9000);
    expect(p.started).toEqual(["s1", "s2", "s3"]);
  });

  it("falls back to when the session began when the last event has no time", () => {
    const p = progressFrom({ ...base, trail: [{ id: 2, sessionId: "b", nodeId: "b1", at: null }] });
    expect(p.lastAt).toBe(200);
  });

  it("leaves out slides that aren't the course's own", () => {
    const p = progressFrom({ ...base, slideIds: ["s1"], places: [{ sessionId: "b", nodeId: "b3", done: true }], trail: [{ id: 1, sessionId: "b", nodeId: "b3", at: 1 }] });
    expect(p).toEqual({ total: 1, done: [], started: [], at: null, lastAt: null });
  });
});

describe("the tour", () => {
  // "a" is the lesson they were in; "b" was made by the tour, later.
  const withTour = { ...base, sessions: [{ id: "a", createdAt: 100 }, { id: "b", createdAt: 200, tour: true }] };

  it("only opened, it's as if nothing had happened", () => {
    const p = progressFrom({ ...withTour, places: [{ sessionId: "b", nodeId: "b1", done: false }], trail: [{ id: 1, sessionId: "b", nodeId: "b1", at: 5000 }] });
    expect(p).toEqual({ total: 4, done: [], started: [], at: null, lastAt: null });
  });

  it("never takes the place of a session they studied in, also when it's newer and they finished slides in it", () => {
    const p = progressFrom({ ...withTour,
      places: [{ sessionId: "a", nodeId: "a1", done: true }, { sessionId: "b", nodeId: "b3", done: true }],
      trail: [{ id: 1, sessionId: "a", nodeId: "a2", at: 5000 }, { id: 2, sessionId: "b", nodeId: "b1", at: 9000 }, { id: 3, sessionId: "b", nodeId: "b3", at: 9500 }] });
    expect(p.at).toEqual({ slideId: "s2", sessionId: "a" });
    // What they finished in it is finished all the same.
    expect(p.done).toEqual(["s1", "s3"]);
  });

  it("is where they go on once they finished a slide in it and have no session of their own", () => {
    const p = progressFrom({ ...withTour, places: [{ sessionId: "b", nodeId: "b1", done: true }], trail: [{ id: 2, sessionId: "b", nodeId: "b1", at: 9000 }, { id: 3, sessionId: "b", nodeId: "b3", at: 9500 }] });
    expect(p).toEqual({ total: 4, done: ["s1"], started: ["s3"], at: { slideId: "s3", sessionId: "b" }, lastAt: 9500 });
  });
});

describe("progressOf", () => {
  it("reads the database", async () => {
    await db.insert(courses).values([{ id: "c1", title: "One", createdAt: 1 }, { id: "c2", title: "Two", createdAt: 2 }]);
    await db.insert(slides).values([
      { id: "x1", courseId: "c1", order: 1, sourceKind: "html", srcPath: "a", status: "ready" },
      { id: "x2", courseId: "c1", order: 2, sourceKind: "html", srcPath: "a", status: "ready" },
      { id: "y1", courseId: "c2", order: 1, sourceKind: "html", srcPath: "b", status: "ready" },
    ]);
    await db.insert(sessions).values({ id: "se", courseId: "c1", packVersion: 1, createdAt: 10 });
    await db.insert(nodes).values([
      { id: "n1", sessionId: "se", kind: "trunk", slideId: "x1", label: "1", order: 1, title: "A", status: "ready" },
      { id: "n2", sessionId: "se", kind: "trunk", slideId: "x2", label: "2", order: 2, title: "B", status: "ready" },
    ]);
    await db.insert(places).values({ sessionId: "se", nodeId: "n1", lessonId: "l1", stepId: "s9", done: true });
    await db.insert(trail).values({ sessionId: "se", nodeId: "n2", event: { type: "step", nodeId: "n2", lessonId: "l2", stepId: "s1", at: 1234, by: "next", target: null } });

    expect(await progressOf("c1")).toEqual({ total: 2, done: ["x1"], started: ["x2"], at: { slideId: "x2", sessionId: "se" }, lastAt: 1234 });
    expect((await progressOfAll(["c1", "c2"])).c2).toEqual({ total: 1, done: [], started: [], at: null, lastAt: null });
    expect(await progressOfAll([])).toEqual({});

    // Then the tour's session is opened, and nothing is done in it: they're still where they were, and it isn't one to go on with.
    await db.insert(sessions).values({ id: "to", courseId: "c1", packVersion: 1, createdAt: 20, tour: true });
    await db.insert(nodes).values({ id: "t1", sessionId: "to", kind: "trunk", slideId: "x1", label: "1", order: 1, title: "A", status: "ready" });
    await db.insert(trail).values({ sessionId: "to", nodeId: "t1", event: { type: "step", nodeId: "t1", lessonId: "l3", stepId: "s1", at: 5678, by: "next", target: null } });
    expect(await progressOf("c1")).toEqual({ total: 2, done: ["x1"], started: ["x2"], at: { slideId: "x2", sessionId: "se" }, lastAt: 1234 });
    expect((await listSessions("c1")).map((s) => s.id)).toEqual(["se"]);
  });
});
