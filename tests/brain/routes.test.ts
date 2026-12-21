// The board's routes through their real handlers, with two people's cookies: each reaches only boards in their own sessions.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardStreamEvent, BoardView } from "../../lib/board/types";
import { biology } from "../orchestrator/courses";
import { fake } from "../orchestrator/fake-model";
import { reply, say, write } from "./items";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-routes-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const lib = await import("../../lib/sessions");
const store = await import("../../lib/board/store");
const r = {
  board: await import("../../app/api/boards/[id]/route"),
  turn: await import("../../app/api/boards/[id]/turn/route"),
  events: await import("../../app/api/boards/[id]/events/route"),
};

const browser = (token = newToken()) => ({
  req: (method = "GET", body?: unknown) => new Request("http://localhost/x", {
    method, headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  }),
  id: async () => (await personFor(token)).id,
});
const anonymous = (method = "GET", body?: unknown) =>
  new Request("http://localhost/x", { method, headers: { "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const ann = browser(), bob = browser();
let annBoard = "";

/** Every event of an SSE response. */
async function events(res: Response): Promise<BoardStreamEvent[]> {
  const text = await res.text();
  return text.split("\n\n").filter(Boolean).map((block) => JSON.parse(block.split("\n").find((l) => l.startsWith("data: "))!.slice(6)));
}
const aTurn = { input: { source: "typed", text: "go on" }, events: [] };

beforeAll(async () => {
  await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
  const session = await lib.createSession("bio", (await ann.id()));
  await lib.warmedUp(session.id);
  annBoard = (await store.createBoard({ sessionId: session.id, nodeId: session.nodes[0].id, title: "Ann's board" })).id;
});
beforeEach(() => {
  fake.reset();
  fake.script.board = () => reply(say("Here it is."), write("f1", "the rule"));
});

describe("someone else's board", () => {
  it("is as if it didn't exist, for every route", async () => {
    for (const who of [bob.req, anonymous]) {
      const get = await r.board.GET(who(), params(annBoard));
      const turn = await r.turn.POST(who("POST", aTurn), params(annBoard));
      const sent = await r.events.POST(who("POST", { events: [{ type: "selected", id: null, text: null }] }), params(annBoard));
      for (const res of [get, turn, sent]) {
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ error: "This board doesn't exist." });
      }
    }
    expect(fake.of("board")).toHaveLength(0);
    expect((await store.getBoard(annBoard)).turns).toBe(0);
  });

  it("and one that isn't there is the same", async () => {
    expect((await r.board.GET(ann.req(), params("b_nothere"))).status).toBe(404);
  });
});

describe("their own board", () => {
  it("takes a turn over SSE, events with it, and shows what's on it", async () => {
    const res = await r.turn.POST(ann.req("POST", aTurn), params(annBoard));
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    const seen = await events(res);
    expect(seen.map((e) => e.type)).toEqual(["accepted", "item", "item", "done"]);

    const sent = await r.events.POST(ann.req("POST", { events: [{ type: "placed", id: "f1", rect: { col: 1, row: 1, w: 6, h: 1 } }, { type: "heard", sayId: "t1.1", words: "all" }] }), params(annBoard));
    expect(sent.status).toBe(204);

    const view: BoardView = await (await r.board.GET(ann.req(), params(annBoard))).json();
    expect(view.board).toMatchObject({ id: annBoard, title: "Ann's board", turns: 1 });
    expect(view.board).not.toHaveProperty("log");
    expect(view.things).toEqual([{ id: "f1", item: { type: "write", id: "f1", kind: "text", text: "the rule", place: expect.any(Object) }, rect: { col: 1, row: 1, w: 6, h: 1 }, status: "ready", error: null, turn: 1 }]);
    expect(view.said).toEqual([{ sayId: "t1.1", turn: 1, text: "Here it is.", at: null, heard: "all" }]);
  });

  it("refuses what isn't a turn or a list of events", async () => {
    expect((await r.turn.POST(ann.req("POST", "{"), params(annBoard))).status).toBe(400);
    expect((await r.turn.POST(ann.req("POST", { input: { source: "shout", text: "x" }, events: [] }), params(annBoard))).status).toBe(400);
    expect((await r.events.POST(ann.req("POST", { events: [{ type: "danced" }] }), params(annBoard))).status).toBe(400);
  });

  it("takes at most 12 turns a minute", async () => {
    const session = await lib.createSession("bio", (await ann.id()));
    const board = (await store.createBoard({ sessionId: session.id, nodeId: session.nodes[0].id, title: "Busy" })).id;
    const statuses: number[] = [];
    for (let i = 0; i < 13; i++) {
      const res = await r.turn.POST(ann.req("POST", aTurn), params(board));
      statuses.push(res.status);
      if (res.ok) await res.text();
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(12);
    expect(statuses.at(-1)).toBe(429);
  });
});
