// The library through the real route handlers, two people with their own cookies: each saves, lists and opens only their own,
// and a saved widget opens in the look of the course it was made in. Everything on a board can be saved: text, formulas and
// notes as well as widgets, with their type size.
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
  return { req, id: async () => (await personFor(token)).id };
}
const ann = browser(), bob = browser();
const noCookie = (method = "GET", body?: unknown) =>
  new Request("http://localhost:3121/api/library", { method, headers: { "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }) });

const annLook = { ...DEFAULT_TOKENS, colors: { ...DEFAULT_TOKENS.colors, primary: "#7a3cff" } };

beforeAll(async () => {
  // Ann's course with a look of its own, a study session of hers in it, and a board in that session.
  await db.insert(courses).values({ id: "c_ann", title: "Waves", latestPackVersion: 1, createdAt: 1, ownerId: (await ann.id()) });
  await db.insert(packs).values({
    courseId: "c_ann", version: 1, markdown: "", tokenEstimate: 0,
    json: { courseTitle: "Waves", style: annLook, styleFrozen: true, templates: "", rules: "", records: [], summary: { goal: "", outline: "", misconceptions: [] } } as never,
  });
  await db.insert(sessions).values({ id: "s_ann", courseId: "c_ann", packVersion: 1, createdAt: 1, ownerId: (await ann.id()) });
  await db.insert(boards).values({ id: "b_ann", sessionId: "s_ann", title: "Waves on a string", createdAt: 1, updatedAt: 1 });
});

const save = async (who: typeof ann, body: unknown) => {
  const res = await r.library.POST(who.req("POST", body));
  return { status: res.status, body: await res.json() };
};

describe("saving", () => {
  it("gives an id, and the widget opens as it was", async () => {
    const { status, body } = await save(ann, { widget: fixture("lab-wave"), boardId: "b_ann", thingId: "t_1" });
    expect(status).toBe(200);
    expect(body.id).toMatch(/^w_[0-9a-z]{12}$/);
    const one = await (await r.one.GET(ann.req(), params(body.id))).json();
    expect(one).toMatchObject({ id: body.id, kind: "lab", title: fixture("lab-wave").title, boardId: "b_ann", thingId: "t_1" });
    expect(one.thing.type).toBe("widget");
    expect(one.thing.widget.data.controls[0].step).toBe(0.1); // as checkWidget left it
  });

  it("gives back the first save when the same thing is saved again unchanged, and a new one when it changed", async () => {
    const first = (await save(ann, { widget: fixture("quiz"), boardId: "b_ann", thingId: "t_q" })).body.id;
    expect((await save(ann, { widget: fixture("quiz"), boardId: "b_ann", thingId: "t_q" })).body.id).toBe(first);
    const changed = { ...fixture("quiz"), title: "The seasons, again" };
    expect((await save(ann, { widget: changed, boardId: "b_ann", thingId: "t_q" })).body.id).not.toBe(first);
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

describe("saving what he wrote", () => {
  const formula = { type: "write", kind: "formula", text: "w_{\\text{new}} = w - \\eta\\,\\frac{dL}{dw}" };

  it("keeps a formula, with its type size, and opens it as it was", async () => {
    const { status, body } = await save(ann, { thing: { ...formula, size: "l" }, boardId: "b_ann", thingId: "f1" });
    expect(status).toBe(200);
    const one = await (await r.one.GET(ann.req(), params(body.id))).json();
    expect(one).toMatchObject({ id: body.id, kind: "formula", boardId: "b_ann", thingId: "f1", thing: { ...formula, size: "l" } });
    expect(one.title).toBe("w_(new) = w - η dL/(dw)"); // in letters, without its TeX
  });

  it("names a formula in letters when it can be written in them, and leaves out of a text what can't", async () => {
    const { titleOf } = await import("../../lib/widgets/saved");
    expect(titleOf({ type: "write", kind: "formula", text: "$$a = g\\sin\\theta$$" })).toBe("a = gsin θ");
    const matrix = "\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}";
    expect(titleOf({ type: "write", kind: "formula", text: matrix })).toBe(""); // the page that lists it draws it
    expect(titleOf({ type: "write", kind: "text", text: `It turns by $\\theta$ with $${matrix}$, so it's **longer** too.` })).toBe("It turns by θ with …, so it's longer too.");
  });

  it("names text by its first words, without its markup", async () => {
    const text = "The step is **$\\eta$ times the slope**. Where the curve is steep the slope is large, so the step is long, and near the bottom it shrinks.";
    const { body } = await save(ann, { thing: { type: "write", kind: "text", text }, boardId: "b_ann", thingId: "t1" });
    const one = await (await r.one.GET(ann.req(), params(body.id))).json();
    expect(one.kind).toBe("text");
    expect(one.title).toBe("The step is η times the slope. Where the curve is steep the slope is large, so…");
    expect(one.thing).toEqual({ type: "write", kind: "text", text });
  });

  it("gives back the first save of the same thing, and a new one when its words or its size changed", async () => {
    const first = (await save(ann, { thing: { ...formula, size: "l" }, boardId: "b_ann", thingId: "f1" })).body.id;
    expect((await save(ann, { thing: { size: "l", text: formula.text, kind: "formula", type: "write" }, boardId: "b_ann", thingId: "f1" })).body.id).toBe(first);
    expect((await save(ann, { thing: { ...formula, size: "xl" }, boardId: "b_ann", thingId: "f1" })).body.id).not.toBe(first);
    // m is the kind's own size, the same as saying none.
    const plain = (await save(ann, { thing: formula, boardId: "b_ann", thingId: "f9" })).body.id;
    expect((await save(ann, { thing: { ...formula, size: "m" }, boardId: "b_ann", thingId: "f9" })).body.id).toBe(plain);
  });

  it("keeps a widget sent as a thing, with its size, the same as one sent alone", async () => {
    const { body } = await save(ann, { thing: { type: "widget", widget: fixture("flashcards"), size: "xl" }, boardId: "b_ann", thingId: "c1" });
    const one = await (await r.one.GET(ann.req(), params(body.id))).json();
    expect(one).toMatchObject({ kind: "flashcards", title: fixture("flashcards").title, thing: { type: "widget", size: "xl" } });
  });

  it("refuses what isn't a thing, with what is wrong", async () => {
    const empty = await save(ann, { thing: { type: "write", kind: "formula", text: "   " } });
    expect(empty.status).toBe(400);
    expect(empty.body.error).toContain("text");
    expect((await save(ann, { thing: { type: "write", kind: "poem", text: "x" } })).status).toBe(400);
    expect((await save(ann, { thing: { type: "write", kind: "text", text: "x", size: "huge" } })).status).toBe(400);
    expect((await save(ann, { thing: { type: "write", kind: "text", text: "x".repeat(601) } })).status).toBe(400);
    const broken = await save(ann, { thing: { type: "widget", widget: { ...fixture("quiz"), data: { questions: [] } } } });
    expect(broken.status).toBe(400);
    expect(broken.body.error).toContain("data.questions");
    expect((await save(ann, { boardId: "b_ann" })).status).toBe(400);
  });

  it("holds text to the same owner checks as widgets", async () => {
    expect((await save(bob, { thing: formula, boardId: "b_ann", thingId: "f1" })).status).toBe(404);
    expect((await r.library.POST(noCookie("POST", { thing: formula }))).status).toBe(401);
  });

  it("still reads a widget saved before the library kept every thing", async () => {
    const { library } = await import("../../lib/db");
    await db.insert(library).values({ id: "w_older0000000", ownerId: (await bob.id()), kind: "widget", title: "Older", widget: fixture("quiz"), boardId: null, thingId: null, createdAt: 5 });
    const one = await (await r.one.GET(bob.req(), params("w_older0000000"))).json();
    expect(one).toMatchObject({ kind: "quiz", thing: { type: "widget", widget: { title: fixture("quiz").title } } });
  });
});

describe("saving a drawing", () => {
  const his = {
    type: "sketch", kind: "sketch", units: [12, 7], w: 7,
    strokes: [
      { id: "ground", draw: "line", points: [[1, 6], [11, 6]], n: 0 }, { id: "ball", draw: "circle", rests: "ground.30%", r: 1, label: "ball", n: 0 },
      { id: "push", draw: "arrow", points: ["ball.right", "ball.right+3"], label: "$F_1$", color: "coral", n: 1, rubbed: 2 },
      { id: "pull", draw: "arrow", points: ["ball.left", "ball.left+3"], label: "$F_2$", n: 2 }, { id: "pen1", draw: "pen", path: [[1, 1], [2, 2]], seen: "a ring around s1.ball", n: 3 },
    ],
  };
  // Bob's, so that what Ann has saved stays what the list below says.
  it("keeps every stroke, the student's own too, names it by its words, and opens it again", async () => {
    const { status, body } = await save(bob, { thing: his });
    expect(status).toBe(200);
    const one = await (await r.one.GET(bob.req(), params(body.id))).json();
    expect(one).toMatchObject({ kind: "sketch", title: "ball, F₂", thing: his });
    expect((await (await r.library.GET(bob.req())).json()).widgets[0]).toMatchObject({ id: body.id, kind: "sketch" });
    expect((await r.one.DELETE(new Request("http://x", { method: "DELETE", headers: bob.req().headers }), params(body.id))).status).toBe(204);
  });
  it("keeps one they drew themselves, which has no words to be named by", async () => {
    const { body } = await save(bob, { thing: { type: "sketch", kind: "pen", units: [200, 120], w: 2, strokes: [{ id: "pen1", draw: "pen", path: [[10, 10], [60, 60]], seen: "a line" }] } });
    expect(await (await r.one.GET(bob.req(), params(body.id))).json()).toMatchObject({ kind: "sketch", title: "", thing: { kind: "pen" } });
    await r.one.DELETE(new Request("http://x", { method: "DELETE", headers: bob.req().headers }), params(body.id));
  });
  it("refuses one with nothing to see, or that isn't drawn the way drawings are", async () => {
    const all = his.strokes.map((s) => ({ ...s, rubbed: 4 }));
    expect((await save(bob, { thing: { ...his, strokes: all } })).status).toBe(400);
    expect((await save(bob, { thing: { ...his, strokes: [] } })).status).toBe(400);
    expect((await save(bob, { thing: { ...his, strokes: [{ id: "x", draw: "photo" }] } })).status).toBe(400);
  });
});

describe("reading", () => {
  it("lists only the asker's own, newest first, text and widgets alike", async () => {
    const annList = (await (await r.library.GET(ann.req())).json()).widgets;
    const bobList = (await (await r.library.GET(bob.req())).json()).widgets;
    expect(annList.map((w: { kind: string }) => w.kind)).toEqual(["flashcards", "formula", "formula", "text", "formula", "quiz", "quiz", "lab"]);
    expect(annList.slice(-3).map((w: { title: string }) => w.title)).toEqual(["The seasons, again", "What makes the seasons", fixture("lab-wave").title]);
    expect(bobList.map((w: { kind: string }) => w.kind)).toEqual(["quiz"]);
    expect(annList[0]).not.toHaveProperty("thing");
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
