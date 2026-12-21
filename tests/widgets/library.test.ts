// The library through the real route handlers, two people with their own cookies: each saves, lists and opens only their own,
// and a saved widget opens in the look of the course it was made in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-library-"));
vi.mock("../../lib/fireworks", () => ({ callModel: () => { throw new Error("tests never call Fireworks"); } }));

const { db, boards, courses, packs, sessions } = await import("../../lib/db");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const { DEFAULT_TOKENS } = await import("../../lib/types");
const r = {
  library: await import("../../app/api/library/route"),
  one: await import("../../app/api/library/[id]/route"),
};

const fixture = (name: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.json`), "utf8"));
const params = (id: string) => ({ params: Promise.resolve({ id }) });

function browser() {
  const token = newToken();
  const req = (method = "GET", body?: unknown) => new Request("http://localhost:3121/api/library", {
    method, headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
  return { req, id: () => personFor(token).id };
}
const ann = browser(), bob = browser();
const noCookie = (method = "GET", body?: unknown) =>
  new Request("http://localhost:3121/api/library", { method, headers: { "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });

const annLook = { ...DEFAULT_TOKENS, colors: { ...DEFAULT_TOKENS.colors, primary: "#7a3cff" } };

beforeAll(() => {
  // Ann's course with a look of its own, a study session of hers in it, and a board in that session.
  db.insert(courses).values({ id: "c_ann", title: "Waves", latestPackVersion: 1, createdAt: 1, ownerId: ann.id() }).run();
  db.insert(packs).values({
    courseId: "c_ann", version: 1, markdown: "", tokenEstimate: 0,
    json: { courseTitle: "Waves", style: annLook, styleFrozen: true, templates: "", rules: "", records: [], summary: { goal: "", outline: "", misconceptions: [] } } as never,
  }).run();
  db.insert(sessions).values({ id: "s_ann", courseId: "c_ann", packVersion: 1, createdAt: 1, ownerId: ann.id() }).run();
  db.insert(boards).values({ id: "b_ann", sessionId: "s_ann", title: "Waves on a string", createdAt: 1, updatedAt: 1 }).run();
});

const save = async (who: typeof ann, body: unknown) => {
  const res = await r.library.POST(who.req("POST", body));
  return { status: res.status, body: await res.json() };
};

describe("saving", () => {
  it("gives an id, and the widget opens in the look of its board's course", async () => {
    const { status, body } = await save(ann, { widget: fixture("lab-wave"), boardId: "b_ann", thingId: "t_1" });
    expect(status).toBe(200);
    expect(body.id).toMatch(/^w_[0-9a-z]{12}$/);
    const one = await (await r.one.GET(ann.req(), params(body.id))).json();
    expect(one).toMatchObject({ id: body.id, kind: "lab", title: fixture("lab-wave").title, boardId: "b_ann", thingId: "t_1" });
    expect(one.tokens.colors.primary).toBe("#7a3cff");
    expect(one.widget.data.controls[0].step).toBe(0.1); // as checkWidget left it
  });

  it("gives back the first save when the same thing is saved again unchanged, and a new one when it changed", async () => {
    const first = (await save(ann, { widget: fixture("quiz"), boardId: "b_ann", thingId: "t_q" })).body.id;
    expect((await save(ann, { widget: fixture("quiz"), boardId: "b_ann", thingId: "t_q" })).body.id).toBe(first);
    const changed = { ...fixture("quiz"), title: "The seasons, again" };
    expect((await save(ann, { widget: changed, boardId: "b_ann", thingId: "t_q" })).body.id).not.toBe(first);
  });

  it("opens in the app's own look when it came from no board", async () => {
    const { body } = await save(bob, { widget: fixture("flashcards") });
    expect((await (await r.one.GET(bob.req(), params(body.id))).json()).tokens).toEqual(DEFAULT_TOKENS);
  });

  it("refuses a widget that doesn't pass its check, with what is wrong", async () => {
    const broken = { ...fixture("quiz"), data: { questions: [] } };
    const { status, body } = await save(ann, { widget: broken });
    expect(status).toBe(400);
    expect(body.error).toContain("data.questions: 1 to 5 questions");
  });

  it("refuses a body that isn't one", async () => {
    expect((await save(ann, "not json")).status).toBe(400);
    expect((await save(ann, { widget: fixture("quiz"), boardId: 3 })).status).toBe(400);
  });

  it("won't save onto someone else's board", async () => {
    const { status } = await save(bob, { widget: fixture("quiz"), boardId: "b_ann", thingId: "t_x" });
    expect(status).toBe(404);
    expect((await save(bob, { widget: fixture("quiz"), boardId: "b_none" })).status).toBe(404);
  });

  it("needs the cookie, since what is saved is someone's", async () => {
    expect((await r.library.POST(noCookie("POST", { widget: fixture("quiz") }))).status).toBe(401);
  });
});

describe("reading", () => {
  it("lists only the asker's own, newest first", async () => {
    const annList = (await (await r.library.GET(ann.req())).json()).widgets;
    const bobList = (await (await r.library.GET(bob.req())).json()).widgets;
    expect(annList.map((w: { title: string }) => w.title)).toEqual(["The seasons, again", "What makes the seasons", fixture("lab-wave").title]);
    expect(bobList.map((w: { kind: string }) => w.kind)).toEqual(["flashcards"]);
    expect(annList[0]).not.toHaveProperty("widget");
    expect((await (await r.library.GET(noCookie())).json()).widgets).toEqual([]);
  });

  it("treats someone else's saved widget as missing", async () => {
    const [annFirst] = (await (await r.library.GET(ann.req())).json()).widgets;
    const res = await r.one.GET(bob.req(), params(annFirst.id));
    expect(res.status).toBe(404);
    expect((await r.one.GET(noCookie(), params(annFirst.id))).status).toBe(404);
    expect((await r.one.GET(ann.req(), params("w_nothinghere0"))).status).toBe(404);
  });
});
