// From a try at a widget on a board, or on one they saved, to the question that comes back: through the real routes and tables.
// Once for each try, whatever the page or the network does.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardEvent, Try, WidgetSpec } from "../../lib/board/types";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-recall-board-"));
vi.mock("../../lib/fireworks", () => ({ callModel: () => { throw new Error("tests never call Fireworks"); } }));

const { db, boards, boardThings, courses, packs, recall, sessions } = await import("../../lib/db");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const { DEFAULT_TOKENS } = await import("../../lib/types");
const { checkWidget } = await import("../../lib/widgets");
const { DAY_MS } = await import("../../lib/recall/schedule");
const { recallOf } = await import("../../lib/recall/store");
const { toItem } = await import("../../lib/recall/stream");
const r = {
  events: await import("../../app/api/boards/[id]/events/route"),
  library: await import("../../app/api/library/route"),
  answers: await import("../../app/api/library/[id]/answers/route"),
};

const HOUR = 3600_000;
const spec = (name: string): WidgetSpec => {
  const checked = checkWidget(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../widgets/fixtures", `${name}.json`), "utf8")));
  if (!checked.ok) throw new Error(checked.issues.join("; "));
  return checked.spec;
};
const params = (id: string) => ({ params: Promise.resolve({ id }) });
function browser() {
  const token = newToken();
  const post = (body: unknown) => new Request("http://localhost:3121/x", { method: "POST", headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { post, id: async () => (await personFor(token)).id };
}
const ann = browser(), bob = browser();
let annId = "";

const put = (id: string, widget: WidgetSpec) => db.insert(boardThings).values({
  boardId: "b_1", id, item: { type: "widget", id, widget, place: { where: "next", of: null, col: null, row: null, w: 6, h: null } }, rect: null, status: "ready", error: null, turn: 1, removed: 0, updatedAt: 1,
});
beforeAll(async () => {
  annId = await ann.id();
  await db.insert(courses).values({ id: "c_1", title: "Seasons", latestPackVersion: 1, createdAt: 1, ownerId: annId });
  await db.insert(packs).values({ courseId: "c_1", version: 1, markdown: "", tokenEstimate: 0, json: { courseTitle: "Seasons", style: DEFAULT_TOKENS } as never });
  await db.insert(sessions).values({ id: "s_1", courseId: "c_1", packVersion: 1, createdAt: 1, ownerId: annId });
  await db.insert(boards).values({ id: "b_1", sessionId: "s_1", title: "Why there are seasons", createdAt: 1, updatedAt: 1 });
  await put("quiz1", spec("quiz"));
  await put("cards1", spec("flashcards-words"));
  await put("graph1", spec("graph-area"));
});
beforeEach(() => db.delete(recall));

const answered = (id: string, at: number, answer: Partial<Try> & { q: string; right: boolean }): BoardEvent => ({ type: "answered", id, at, answer: { picked: null, nth: 1, ...answer } });
const send = async (...events: BoardEvent[]) => expect((await r.events.POST(ann.post({ events }), params("b_1"))).status).toBe(204);
const kept = async () => recallOf(annId);

describe("a try on a board", () => {
  it("is kept as a question of the course, with what they picked, how sure they were and how it went on", async () => {
    const at = Date.now() - HOUR;
    await send(answered("quiz1", at, { q: "q2", picked: "Spring", right: false, sure: true, helped: true }));
    await send(answered("quiz1", at + 5000, { q: "q2", picked: "Winter", right: true, nth: 2, missed: ["Spring"] }));
    const rows = await kept();
    expect(rows).toHaveLength(1);
    expect(rows[0].step.say).toBe("When it's summer in Europe, which season is it in Australia?");
    expect(rows[0]).toMatchObject({ courseId: "c_1", dueAt: at + rows[0].gap * DAY_MS });
    expect(rows[0].askings).toEqual([expect.objectContaining({ at, picked: "Spring", right: false, solved: true, tries: 2, sure: true, helped: true, from: { sessionId: "s_1", boardId: "b_1", thingId: "quiz1" } })]);
  });
  it("keeps a working whole: every line, also after the third, and with the question where it's read alone", async () => {
    await put("trip1", spec("quiz-trip"));
    await send(answered("trip1", Date.now() - HOUR, { q: "q3", picked: "(1) The ride: $d = 18$ km, $t = 1$ h 30 min", right: false }));
    const [row] = await kept();
    expect(row.step.act).toMatchObject({ options: [{ label: "(1) The ride: d = 18 km, t = 1 h 30 min" }, { label: "(2) t = 1.3 h", right: true }, { label: "(3) v = d / t = 18 / 1.3" }, { label: "(4) v ≈ 13.8 km/h" }] });
    expect(toItem(row)).toMatchObject({
      question: "This is how Tom worked it out. Which line has the mistake?\n(1) The ride: d = 18 km, t = 1 h 30 min\n(2) t = 1.3 h\n(3) v = d / t = 18 / 1.3\n(4) v ≈ 13.8 km/h",
      picked: "(1) The ride: d = 18 km, t = 1 h 30 min", answer: "(2) t = 1.3 h",
    });
  });
  it("counts once when it is sent twice, and in one row when the page is loaded again and its count starts over", async () => {
    const at = Date.now() - HOUR;
    const first = answered("cards1", at, { q: "card2", right: true });
    await send(first);
    await send(first, first);
    expect((await kept())[0].askings).toEqual([expect.objectContaining({ tries: 1, right: true })]);
    // Loaded again: the widget calls it their first answer once more, and it is a further one.
    const again = answered("cards1", at + 60_000, { q: "card2", right: false });
    await send(again);
    await send(again, first);
    const rows = await kept();
    expect(rows).toHaveLength(1);
    expect(rows[0].askings).toEqual([expect.objectContaining({ at, right: true, solved: true, tries: 2 })]);
  });
  it("is a new time on another day", async () => {
    const at = Date.now() - 2 * DAY_MS;
    await send(answered("cards1", at, { q: "card1", right: false }));
    await send(answered("cards1", at + DAY_MS, { q: "card1", right: true }));
    expect((await kept())[0].askings.map((a) => a.right)).toEqual([false, true]);
  });
  it("writes nothing into the board's log, which he reads in full each turn", async () => {
    const log = async () => (await db.select({ log: boards.log }).from(boards).where(eq(boards.id, "b_1")))[0].log;
    const before = await log();
    await send(answered("quiz1", Date.now(), { q: "q1", right: false }));
    expect(await log()).toBe(before);
    expect(await kept()).toHaveLength(1);
  });
  it("is kept for a part of a model, also where the lab writes its name a little differently", async () => {
    const checked = checkWidget({ kind: "lab", title: "The heart", data: { stage: "3d", explore: { model: "heart", practice: [
      { part: "Aorta", ask: "Which vessel takes the blood to the body?" }, { part: "Left_Ventricle", ask: "Which chamber pumps the hardest?" }, { part: "right_atrium", ask: "Where does the blood come in?" },
    ] } } });
    if (!checked.ok) throw new Error(checked.issues.join("; "));
    await put("heart1", checked.spec);
    await send(answered("heart1", Date.now() - HOUR, { q: "find2", picked: "Aorta", right: false }));
    const [row] = await kept();
    expect(row.step.say).toBe("Which chamber pumps the hardest?");
    expect(row.step.act).toMatchObject({ options: expect.arrayContaining([expect.objectContaining({ label: "Left ventricle", right: true }), expect.objectContaining({ label: "Aorta", right: false }), expect.objectContaining({ label: "Right atrium", right: false })]) });
  });
  it("keeps nothing where there is no question to ask again", async () => {
    await send(answered("graph1", Date.now(), { q: "q1", right: true }), answered("quiz1", Date.now(), { q: "q77", right: true }), answered("gone", Date.now(), { q: "q1", right: true }));
    expect(await kept()).toEqual([]);
  });
  it("refuses what isn't a try", async () => {
    const res = await r.events.POST(ann.post({ events: [{ type: "answered", id: "quiz1", at: Date.now(), answer: { q: "q1", right: "yes" } }] }), params("b_1"));
    expect(res.status).toBe(400);
  });
});

describe("a try at a widget they saved", () => {
  const save = async (thing: unknown, from: { boardId?: string; thingId?: string }) => (await (await r.library.POST(ann.post({ thing, ...from }))).json()) as { id: string };
  const play = (who: typeof ann, id: string, tries: unknown) => r.answers.POST(who.post({ tries }), params(id));
  const quiz = { type: "widget", widget: spec("quiz") };

  it("counts for the same question as on the board, and later shows whether it stayed", async () => {
    const at = Date.now() - 3 * DAY_MS;
    await send(answered("quiz1", at, { q: "q2", picked: "Winter", right: true }));
    const { id } = await save(quiz, { boardId: "b_1", thingId: "quiz1" });
    const tried = { at: at + 2 * DAY_MS, answer: { q: "q2", picked: "Winter", right: true, nth: 1 } };
    expect((await play(ann, id, [tried])).status).toBe(204);
    expect((await play(ann, id, [tried])).status).toBe(204); // sent again
    const rows = await kept();
    expect(rows).toHaveLength(1);
    expect(rows[0].askings).toEqual([expect.objectContaining({ at }), expect.objectContaining({ at: tried.at, again: true, tries: 1 })]);
  });
  it("is nobody else's to answer, and one from no board is only played", async () => {
    const { id } = await save(quiz, { boardId: "b_1", thingId: "quiz1" });
    const tries = [{ at: Date.now(), answer: { q: "q2", picked: null, right: false, nth: 1 } }];
    expect((await play(bob, id, tries)).status).toBe(404);
    expect((await play(ann, id, [])).status).toBe(400);
    expect((await play(ann, (await save(quiz, {})).id, tries)).status).toBe(204);
    expect(await db.select().from(recall).where(eq(recall.courseId, "c_1"))).toEqual([]);
  });
});
