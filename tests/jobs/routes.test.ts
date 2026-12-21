// POST /api/boards/:id/jobs/:jobId through its real handler, as the page uses it: the owner's only, {brief} or {error},
// and an SSE of JobStreamEvent that ends with done. The job's run (lib/agents/board-job-flow.ts) runs here in-process, as a
// workflow does where the directives aren't compiled (lib/jobs/run.ts), and the stream follows its row.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobStreamEvent } from "../../lib/board/types";
import { biology } from "../orchestrator/courses";
import { fake, tick } from "../orchestrator/fake-model";
import { job, reply, say } from "../brain/items";
import { both, cards, fixed, gate, isRepair, jobOf, lab, spec, sse, until } from "./helpers";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-job-routes-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const lib = await import("../../lib/sessions");
const store = await import("../../lib/board/store");
const { readLog } = await import("../../lib/board/log");
const { startTurn } = await import("../../lib/agents/board");
const { jobTiming } = await import("../../lib/agents/board-job");
const route = await import("../../app/api/boards/[id]/jobs/[jobId]/route");

const browser = (token = newToken()) => ({
  post: (body: unknown) => new Request("http://localhost/x", {
    method: "POST", headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }),
  id: async () => (await personFor(token)).id,
});
const anonymous = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (id: string, jobId: string) => ({ params: Promise.resolve({ id, jobId }) });
const ann = browser(), bob = browser();
let boardId = "";

async function asked(...items: unknown[]) {
  fake.script.board = both(() => reply(say("Here."), ...items), (o) => (isRepair(o) ? fixed(lab()) : jobOf(o).startsWith("lab") ? lab() : cards(`Cards ${jobOf(o)}`)));
  await (await startTurn(boardId, { input: { source: "typed", text: "show me" }, events: [] }, () => {})).finished;
}

beforeAll(async () => {
  await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
  jobTiming.pollMs = 5;
});
beforeEach(async () => {
  fake.reset();
  const session = await lib.createSession("bio", (await ann.id()));
  await lib.warmedUp(session.id);
  boardId = (await store.createBoard({ sessionId: session.id, nodeId: session.nodes[0].id, title: "Ann's board" })).id;
  await asked(job("lab1", "Chunks", "lab", "A slider."));
});

describe("someone else's board", () => {
  it("is as if it didn't exist", async () => {
    for (const req of [bob.post({ brief: "A slider." }), anonymous({ brief: "A slider." })]) {
      const res = await route.POST(req, params(boardId, "lab1"));
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "This board doesn't exist." });
    }
    expect(fake.of("board").filter((c) => c.nodeKey?.includes("/"))).toHaveLength(0);
  });
});

describe("their own board", () => {
  it("writes the widget over SSE: progress, the widget, done", async () => {
    const res = await route.POST(ann.post({ brief: "A slider." }), params(boardId, "lab1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    const seen = await sse(res);
    // The stream follows the job's row, which says "waiting" until its run has a place.
    expect(seen.map((e) => (e.type === "progress" ? `progress ${e.job.state} ${e.job.stage}` : e.type)).filter((e) => e !== "progress waiting null")).toEqual([
      "progress writing null", "progress writing title", "progress writing controls", "progress writing controls", "progress writing drawing", "widget", "done",
    ]);
    expect(seen.at(-2)).toEqual({ type: "widget", id: "lab1", widget: spec(lab()) });
    expect((await store.boardView(boardId)).things.find((t) => t.id === "lab1")).toMatchObject({ job: { state: "ready" }, item: { widget: { title: "Chunks and the arm" } } });
  });

  it("repairs it with {error}, and refuses one before there is a widget", async () => {
    const early = await route.POST(ann.post({ error: "x is not defined" }), params(boardId, "lab1"));
    expect(early.status).toBe(409);
    await sse(await route.POST(ann.post({ brief: "A slider." }), params(boardId, "lab1")));
    const seen = await sse(await route.POST(ann.post({ error: "x is not defined" }), params(boardId, "lab1")));
    expect(seen.slice(-2).map((e) => e.type)).toEqual(["widget", "done"]);
    const last = await sse(await route.POST(ann.post({ error: "y is not defined" }), params(boardId, "lab1")));
    expect(last).toEqual([{ type: "failed", id: "lab1", error: "y is not defined" }, { type: "done", id: "lab1" }]);
    expect(await readLog(boardId)).toMatch(/- lab1 failed on the page \(y is not defined\), and so did its rewrite\.\n$/);
  });

  it("refuses a body that is neither, and a job that isn't on the board", async () => {
    for (const body of ["{", { brief: "" }, { brief: "x", error: "y" }, { brief: 3 }, { make: true }]) {
      expect((await route.POST(ann.post(body), params(boardId, "lab1"))).status).toBe(400);
    }
    const res = await route.POST(ann.post({ brief: "x" }), params(boardId, "nothere"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "There is no such widget on this board." });
  });

  it("has a fourth job wait while three are writing", async () => {
    await asked(...["c1", "c2", "c3", "c4"].map((id) => job(id, id, "flashcards", `Cards ${id}.`)));
    const held = gate();
    fake.script.board = both(() => reply(say("x")), async (o) => { await held.opened; return cards(jobOf(o)); });
    const bodies = ["c1", "c2", "c3", "c4"].map(async (id) => sse(await route.POST(ann.post({ brief: `Cards ${id}.` }), params(boardId, id))));
    await until(async () => (await Promise.all(["c1", "c2", "c3"].map(async (id) => (await store.thingOn(boardId, id))!.job!.state === "writing"))).every(Boolean));
    await tick(30);
    expect((await store.thingOn(boardId, "c4"))!.job).toEqual({ state: "waiting", stage: null, attempts: 0 });
    expect(await Promise.all(["c1", "c2", "c3"].map(async (id) => (await store.thingOn(boardId, id))!.job!.state))).toEqual(["writing", "writing", "writing"]);
    held.open();
    const all: JobStreamEvent[][] = await Promise.all(bodies);
    expect(all[3][0]).toEqual({ type: "progress", id: "c4", job: { state: "waiting", stage: null, attempts: 0 } });
    expect(all.map((s) => s.at(-1)!.type)).toEqual(["done", "done", "done", "done"]);
  });
});
