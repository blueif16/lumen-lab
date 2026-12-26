// The voice of a board line through the real handler: the words come from board_said, never from the page, and only the
// owner of the session gets them. speak() is replaced, so no test ever reaches Deepgram.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpeechStreamEvent } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { eventsOf } from "./voice-events";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-board-voice-"));
vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
const spoken: { text: string; lang: string; voice?: string }[] = [];
vi.mock("../../lib/speech", async (real) => ({
  ...(await real<typeof import("../../lib/speech")>()),
  speak: async (text: string, lang: string, send: (e: SpeechStreamEvent) => void, voice?: string) => {
    spoken.push(voice ? { text, lang, voice } : { text, lang });
    send({ type: "voice", lang, voice: "test-voice", clips: [{ from: 0, words: [{ start: 0, end: 0.3 }], duration: 0.4 }] });
    send({ type: "done" });
    return 1;
  },
}));

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const lib = await import("../../lib/sessions");
const { boardSaid, db } = await import("../../lib/db");
const { createBoard } = await import("../../lib/board/store");
const route = await import("../../app/api/boards/[id]/voice/route");

const browser = (token = newToken()) => ({
  req: (body: unknown) => new Request("http://localhost/x", {
    method: "POST", headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" }, body: JSON.stringify(body),
  }),
  id: async () => (await personFor(token)).id,
});
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const ann = browser(), bob = browser();
let BOARD = "";

beforeAll(async () => {
  await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
  const session = await lib.createSession("bio", (await ann.id()));
  await lib.warmedUp(session.id);
  BOARD = (await createBoard({ sessionId: session.id, nodeId: session.nodes[0].id, title: "Cells" })).id;
  await db.insert(boardSaid).values({ boardId: BOARD, sayId: "t1.1", turn: 1, text: "A cell is the smallest living thing.", at: null, heard: null });
});
beforeEach(() => { spoken.length = 0; });

describe("POST /api/boards/:id/voice", () => {
  it("speaks the line the server has, by its id", async () => {
    const res = await route.POST(ann.req({ sayId: "t1.1" }), params(BOARD));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = await eventsOf(res);
    expect(events.map((e) => e.type)).toEqual(["voice", "done"]);
    expect(events[0]).toMatchObject({ voice: "test-voice", clips: [{ from: 0 }] });
    expect(spoken).toEqual([{ text: "A cell is the smallest living thing.", lang: "en", voice: "cole" }]);
  });

  it("speaks in the voice they chose, and in the default one for a voice it doesn't know", async () => {
    expect((await route.POST(ann.req({ sayId: "t1.1", voice: "selene" }), params(BOARD))).status).toBe(200);
    expect((await route.POST(ann.req({ sayId: "t1.1", voice: "nobody" }), params(BOARD))).status).toBe(200);
    expect(spoken.map((s) => s.voice)).toEqual(["selene", "cole"]);
  });

  it("never speaks words the page sends", async () => {
    const res = await route.POST(ann.req({ sayId: "t1.1", text: "Something else entirely." }), params(BOARD));
    expect(res.status).toBe(200);
    expect(spoken.map((s) => s.text)).toEqual(["A cell is the smallest living thing."]);
  });

  it("is a 404 for a line that isn't on the board, and a 400 without a sayId", async () => {
    expect((await route.POST(ann.req({ sayId: "t9.9" }), params(BOARD))).status).toBe(404);
    expect((await route.POST(ann.req({}), params(BOARD))).status).toBe(400);
    expect((await route.POST(ann.req({ sayId: "t1.1" }), params("b_nothere"))).status).toBe(404);
    expect(spoken).toEqual([]);
  });

  it("is as if the board didn't exist for anyone else", async () => {
    const res = await route.POST(bob.req({ sayId: "t1.1" }), params(BOARD));
    expect(res.status).toBe(404);
    expect(spoken).toEqual([]);
  });
});
