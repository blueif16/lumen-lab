// From a pick on the slide to the question that comes back, through the real routes and the real tables. Only the model is ours.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lesson, LessonStep, LessonStreamEvent, Target, TrailEvent, TreeNode } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake, liveJson, say } from "../orchestrator/fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-recall-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null }));

const { boards, db, lessons, recall, sessions, trail } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { saveLesson } = await import("../../lib/agents/lesson-store");
const { startAsk } = await import("../../lib/orchestrator");
const { DAY_MS } = await import("../../lib/recall/schedule");
const { cardQuestion, moveRecall, recallOf, recordBoardAnswer } = await import("../../lib/recall/store");
const { learnerNote } = await import("../../lib/recall/learner");
const route = {
  lessons: (await import("../../app/api/sessions/[id]/lessons/route")).POST,
  trail: (await import("../../app/api/sessions/[id]/trail/route")).POST,
  back: await import("../../app/api/sessions/[id]/recall/route"),
  one: await import("../../app/api/recall/[id]/route"),
};

const targets: Target[] = [{ n: 1, kind: "title", text: "Osmosis" }, { n: 2, kind: "text", text: "Water moves" }];
const options = [
  { label: "Water flows out", right: false, reply: "It goes to where there is more salt." },
  { label: "Water flows in", right: true, reply: "Yes, towards the salt." },
];
const plain = { detour: false, move: "none", at: null, to: null, face: "curious", pace: "press", check: null, anchors: [] } satisfies Omit<LessonStep, "id" | "say">;
const asks: LessonStep = { ...plain, id: "s2", say: "Which way does the water go?", act: { type: "choose", options } };
const taps: LessonStep = { ...plain, id: "s3", say: "Tap the membrane.", pace: "click", check: { n: 2, right: "That's it.", wrong: "Look at the thin line." }, anchors: [targets[1]] };

let sessionId = "";
let trunk: TreeNode[] = [];
const send = (handler: (req: Request, c: { params: Promise<{ id: string }> }) => Promise<Response>, body?: unknown, id = sessionId) =>
  handler(new Request("http://x", { method: "POST", ...(body !== undefined && { body: JSON.stringify(body) }) }), { params: Promise.resolve({ id }) });
const lessonOn = async (node: TreeNode, over: Partial<Lesson> = {}, session = sessionId) => {
  const l: Lesson = { id: `l_${node.id.slice(2)}`, nodeId: node.id, version: 1, status: "ready", steps: [{ ...plain, id: "s1", say: "One." }, asks, taps], ...over };
  await saveLesson(session, l, "open");
  return l;
};
const at = (daysAgo: number) => Date.now() - daysAgo * DAY_MS;
type Move = [type: "step" | "chose" | "tapped", stepId: string, right?: boolean];
/** What the page would send, a second between two moves. */
const did = async (l: Lesson, daysAgo: number, moves: Move[]) => {
  const start = at(daysAgo);
  const events = moves.map(([type, stepId, right], i): TrailEvent => {
    const spot = { nodeId: l.nodeId, lessonId: l.id, stepId, at: start + i * 1000 };
    if (type === "step") return { type, ...spot, by: "next", target: null };
    if (type === "tapped") return { type, ...spot, n: 2, right: !!right };
    const step = l.steps.find((s) => s.id === stepId)!;
    return { type, ...spot, option: step.act?.type === "choose" ? step.act.options.findIndex((o) => o.right === !!right) : 0, right: !!right };
  });
  expect((await send(route.trail, { events, place: null })).status).toBe(204);
};
const rows = () => recallOf(null, "bio");
const comeBack = async (why: "back" | "end" = "back", nodeId = trunk[3].id) => {
  const res = await send(route.back.POST, { nodeId, why });
  expect(res.status).toBe(200);
  return (await res.json()).stream;
};
const open = async (node: TreeNode) => {
  const res = await send(route.lessons, { nodeId: node.id, targets, reason: "open" });
  const text = await res.text();
  return text.split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5)) as LessonStreamEvent).flatMap((e) => (e.type === "lesson.ready" ? [e.lesson] : []))[0];
};

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  fake.reset();
  await db.delete(recall);
  await db.delete(trail);
  await db.delete(sessions);
  sessionId = (await lib.createSession("bio")).id;
  await lib.warmedUp(sessionId);
  trunk = (await lib.sessionView(sessionId)).nodes;
  fake.calls = [];
});

describe("an answer is kept", () => {
  it("once for each question, with its first answer, every try and the wrong idea they picked", async () => {
    const l = await lessonOn(trunk[1]);
    await did(l, 1, [["step", "s1"], ["step", "s2"], ["chose", "s2", false], ["chose", "s2", true], ["step", "s3"], ["tapped", "s3", true]]);
    const [one, two] = await rows();
    expect(one).toMatchObject({ slideId: "bio-slide-2", gap: 1, slide: { order: 2 } });
    expect(one.askings).toMatchObject([{ picked: "Water flows out", right: false, tries: 2, solved: true, helped: false }]);
    expect(one.step.act).toMatchObject({ type: "choose", options });
    expect(two).toMatchObject({ gap: 3, askings: [{ right: true, tries: 1 }] });
    expect(two.step.anchors).toEqual([targets[1]]);
  });

  it("not twice when the page sends the same moves again", async () => {
    const l = await lessonOn(trunk[1]);
    const event: TrailEvent = { type: "chose", nodeId: l.nodeId, lessonId: l.id, stepId: "s2", at: at(1), option: 0, right: false };
    for (let i = 0; i < 2; i++) await send(route.trail, { events: [event], place: null });
    expect((await rows()).map((r) => r.askings.length)).toEqual([1]);
    expect((await rows())[0].askings[0].tries).toBe(1);
  });

  it("as helped, when he explained something between the question and their answer", async () => {
    const l = await lessonOn(trunk[1]);
    const aside: Lesson = { id: "l_aside", nodeId: l.nodeId, aside: { eventId: "ev", after: "s2" }, version: 1, status: "ready", steps: [{ ...plain, id: "a.1", say: "A hint." }] };
    await saveLesson(sessionId, aside, "ev");
    await did(l, 1, [["step", "s2"]]);
    await send(route.trail, { events: [{ type: "step", nodeId: l.nodeId, lessonId: "l_aside", stepId: "a.1", at: at(1) + 5000, by: "asked", target: null }], place: null });
    await did(l, 1 - 10_000 / DAY_MS, [["chose", "s2", true]]);
    expect((await rows())[0]).toMatchObject({ gap: 1, askings: [{ right: true, helped: true }] });
  });

  it("from a quiz slide, by the question its option belongs to", async () => {
    const { slides } = await import("../../lib/db");
    const quiz = `<section data-slide><ol><li><h3>Where does water go?</h3><ul><li><b>Out</b><p>There is less salt there.</p></li><li class="right"><b>In</b><p>Towards the salt.</p></li></ul></li><li><h3>What is a membrane?</h3><ul><li class="right"><b>A thin wall</b><p>Yes.</p></li><li><b>A cell</b><p>It's around the cell.</p></li></ul></li></ol></section>`;
    const [before] = await db.select().from(slides).where(eq(slides.id, "bio-slide-2"));
    await db.update(slides).set({ html: quiz }).where(eq(slides.id, "bio-slide-2"));
    const played = (item: string, right: boolean, tries: number, when: number): TrailEvent => ({ type: "played", nodeId: trunk[1].id, at: when, play: { item, right, tries, got: 0, total: 2, done: false } } as TrailEvent);
    await send(route.trail, { events: [played("Out", false, 1, at(1)), played("In", true, 2, at(1) + 900), played("Nowhere", false, 1, at(1) + 950)], place: null });
    await db.update(slides).set({ html: before.html }).where(eq(slides.id, "bio-slide-2"));
    const all = await rows();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ step: { say: "Where does water go?" }, askings: [{ picked: "Out", right: false, tries: 2, solved: true }] });
  });

  it("from a board: a quiz question or a card, with how sure they were", async () => {
    await db.insert(boards).values({ id: "b_1", sessionId, nodeId: trunk[2].id, title: "Cards", createdAt: 1, updatedAt: 1 } as never);
    const set = [{ front: "Osmosis", back: "Water through a membrane" }, { front: "Diffusion", back: "Anything spreading out" }];
    const question = cardQuestion(set[0], set)!;
    expect(question.options.map((o) => o.right)).toEqual([true, false]);
    await recordBoardAnswer("b_1", "card 1", { question, picked: "Anything spreading out", right: false, nth: 1, sure: true, at: at(2) });
    await recordBoardAnswer("b_1", "card 1", { question, picked: null, right: true, nth: 1, again: true, at: at(0) });
    expect((await rows())[0]).toMatchObject({ slideId: "bio-slide-3", gap: 3, askings: [{ sure: true, right: false, from: { boardId: "b_1", thingId: "card 1" } }, { again: true, right: true }] });
    expect(cardQuestion(set[0], [set[0]])).toBeNull();
    expect(await recordBoardAnswer("b_nowhere", "x", { question, picked: null, right: true, nth: 1, at: 1 })).toBeNull();
  });
});

describe("it comes back", () => {
  it("on a later day, once, with its options and replies, and without the model", async () => {
    const l = await lessonOn(trunk[1]);
    await did(l, 1.5, [["step", "s2"], ["chose", "s2", false], ["chose", "s2", true]]);
    const stream = await comeBack();
    expect(stream).toMatchObject({ why: "back", lesson: { nodeId: trunk[3].id, status: "ready", aside: { after: null } } });
    const [step] = stream.lesson.steps;
    expect(step.id.length).toBeLessThanOrEqual(20);
    expect(step).toMatchObject({ say: asks.say, act: { type: "choose" } });
    expect(step.act.options).toEqual(expect.arrayContaining(options));
    expect(stream.about[step.id]).toMatchObject({ order: 2 });
    expect(fake.calls).toEqual([]);
    expect(await comeBack()).toBeNull(); // today's have been offered
    // It's one of the session's streams now, so a reload has it.
    expect((await lib.sessionView(sessionId)).lessons!.some((x) => x.id === stream.lesson.id)).toBe(true);
  });

  it("not on the day it was answered, and a tap only on its own slide", async () => {
    const l = await lessonOn(trunk[1]);
    await did(l, 0.01, [["step", "s2"], ["chose", "s2", false]]);
    expect(await comeBack()).toBeNull();
    await did(l, 4, [["step", "s3"], ["tapped", "s3", false]]);
    expect(await comeBack()).toBeNull();
    expect((await comeBack("back", trunk[1].id)).lesson.steps).toMatchObject([{ say: taps.say }]);
  });

  it("further apart once they know it alone, and the next day after a miss", async () => {
    const l = await lessonOn(trunk[1]);
    await did(l, 3.5, [["step", "s2"], ["chose", "s2", true]]);
    const { lesson } = await comeBack();
    await did(lesson, 0, [["step", lesson.steps[0].id], ["chose", lesson.steps[0].id, true]]);
    let [row] = await rows();
    expect(row).toMatchObject({ gap: 7, askings: [{ right: true }, { right: true, again: true }] });
    await db.update(recall).set({ dueAt: at(1), lastAt: at(8), offeredAt: null, askings: row.askings.map((a, i) => ({ ...a, at: at(12 - 4 * i) })) });
    const later = (await comeBack()).lesson as Lesson;
    await did(later, 0, [["step", later.steps[0].id], ["chose", later.steps[0].id, false], ["chose", later.steps[0].id, true]]);
    [row] = await rows();
    expect(row).toMatchObject({ gap: 1, askings: [{}, {}, { right: false, tries: 2, solved: true }] });
  });

  it("at the end of the course: only what was missed and never got right since", async () => {
    const l = await lessonOn(trunk[1]);
    await did(l, 0.01, [["step", "s2"], ["chose", "s2", false], ["step", "s3"], ["tapped", "s3", true]]);
    const standing = await (await route.back.GET(new Request(`http://x/?nodeId=${trunk[3].id}`), { params: Promise.resolve({ id: sessionId }) })).json();
    expect(standing).toMatchObject({ again: 1, items: [{ standing: "shaky", picked: "Water flows out", answer: "Water flows in" }, { standing: "new" }] });
    expect((await comeBack("end")).lesson.steps).toHaveLength(1);
  });

  it("belongs to one person: nobody else is asked it, or can change it", async () => {
    const l = await lessonOn(trunk[1]);
    await did(l, 2, [["step", "s2"], ["chose", "s2", false]]);
    const [row] = await rows();
    await db.update(recall).set({ ownerId: "u_other" });
    expect(await comeBack()).toBeNull();
    expect((await send(route.one.POST, { say: "known" }, row.id)).status).toBe(404);
    expect((await send(route.one.DELETE, undefined, row.id)).status).toBe(404);
    expect(await rows()).toEqual([]);
  });
});

describe("they put it right", () => {
  const missed = async () => {
    await did(await lessonOn(trunk[1]), 2, [["step", "s2"], ["chose", "s2", false]]);
    return (await rows())[0].id;
  };
  it("I know this: it isn't asked any more. Ask me again: it's the first to come", async () => {
    const id = await missed();
    expect((await send(route.one.POST, { say: "known" }, id)).status).toBe(204);
    expect(await comeBack()).toBeNull();
    expect((await send(route.one.POST, { say: "again" }, id)).status).toBe(204);
    expect((await comeBack()).lesson.steps).toHaveLength(1);
    expect((await send(route.one.POST, { say: "maybe" }, id)).status).toBe(400);
  });
  it("removes it for good", async () => {
    const id = await missed();
    expect((await send(route.one.DELETE, undefined, id)).status).toBe(204);
    expect(await rows()).toEqual([]);
    expect((await send(route.one.DELETE, undefined, id)).status).toBe(404);
  });
});

describe("signing in", () => {
  it("takes it along, and makes one of what both were asked", async () => {
    const l = await lessonOn(trunk[1]);
    await did(l, 2, [["step", "s2"], ["chose", "s2", false], ["step", "s3"], ["tapped", "s3", true]]);
    const [q] = await db.select().from(recall);
    await db.insert(recall).values({ ...q, id: "r_theirs", seq: undefined, ownerId: "u_me", lastAt: at(9), dueAt: at(6), gap: 3, askings: [{ ...q.askings[0], at: at(9), right: true }] });
    await db.transaction((tx) => moveRecall(null, "u_me", tx));
    const mine = await recallOf("u_me", "bio");
    expect(mine).toHaveLength(2);
    expect(mine.find((r) => r.id === "r_theirs")).toMatchObject({ gap: 1, askings: [{ right: true }, { right: false }] });
    expect(await rows()).toEqual([]);
  });
});

describe("he knows it", () => {
  it("has a short record, which goes with the next lesson and every answer", async () => {
    expect(await learnerNote(sessionId)).toBe("");
    const l = await lessonOn(trunk[1]);
    await did(l, 0.01, [["step", "s2"], ["chose", "s2", false], ["chose", "s2", true]]);
    const note = await learnerNote(sessionId);
    expect(note).toContain(`Slide 2, "Which way does the water go?" Today their first answer was "Water flows out". Right is "Water flows in", which they found at try 2.`);

    fake.script.lesson = () => JSON.stringify({ missed: "Why.", steps: [say("New.")] });
    await open(trunk[2]);
    fake.script.live = () => liveJson([say("You mixed up which way the water goes.")]);
    await (await startAsk(sessionId, { nodeId: trunk[2].id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "What did I get wrong so far?", source: "chat" } as never, () => {})).finished;
    const users = [fake.of("lesson")[0].user, fake.of("live")[0].user];
    for (const user of users) expect(user).toContain(note);
    // The cached part is the same for every student.
    for (const c of fake.calls) expect(c.system).not.toContain("Water flows out");
  });
});

describe("the next lesson takes up the last answer", () => {
  const ahead = () => lessonOn(trunk[2], { steps: [{ ...plain, id: "s1", say: "Now the cell." }, { ...plain, id: "s2", say: "And more." }] });
  const opening = () => JSON.stringify({ steps: [say("You thought water flows out. Here you can see why it comes in.", { move: "point", at: 2 })] });
  beforeEach(() => { fake.script.lesson_change = opening; });

  it("in one step in front of what was written already, and only once", async () => {
    const l = await lessonOn(trunk[1]);
    await ahead();
    await did(l, 0, [["step", "s2"], ["chose", "s2", false]]);
    const now = await open(trunk[2]);
    expect(now.steps.map((s) => s.id)).toEqual([expect.stringMatching(/^o\d+$/), "s1", "s2"]);
    expect(now).toMatchObject({ version: 2, steps: [{ at: 2, move: "point", check: null }, {}, {}] });
    const { user } = fake.calls[0];
    expect(user).toMatch(/^ROLE: opening/);
    for (const part of ["Water flows out", "Water flows in", "It goes to where there is more salt.", "Now the cell."]) expect(user).toContain(part);
    expect((await open(trunk[2])).version).toBe(2);
    expect(fake.calls).toHaveLength(1);
  });

  it("not when it was right, when they've begun there, or when the lesson was written after it", async () => {
    const l = await lessonOn(trunk[1]);
    const next = await ahead();
    await did(l, 0, [["step", "s2"], ["chose", "s2", true]]);
    await open(trunk[2]);
    await did(l, 0, [["step", "s3"], ["tapped", "s3", false]]);
    await did(next, 0, [["step", "s1"]]);
    await open(trunk[2]);
    expect(fake.calls).toEqual([]);
    await db.delete(trail);
    await did(l, 1, [["step", "s2"], ["chose", "s2", false]]);
    await open(trunk[2]);
    expect(fake.calls).toEqual([]);
  });

  it("leaves the lesson as it was when the model can't be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const l = await lessonOn(trunk[1]);
    await ahead();
    await did(l, 0, [["step", "s2"], ["chose", "s2", false]]);
    fake.script.lesson_change = () => new Error("402");
    expect(await open(trunk[2])).toMatchObject({ version: 1, status: "ready" });
    vi.restoreAllMocks();
    expect((await db.select().from(lessons).where(eq(lessons.nodeId, trunk[2].id)))).toHaveLength(1);
  });
});

describe("beside a course", () => {
  it("says how many questions wait there today", async () => {
    const { progressOf } = await import("../../lib/progress");
    expect(await progressOf("bio")).not.toHaveProperty("due");
    await did(await lessonOn(trunk[1]), 2, [["step", "s2"], ["chose", "s2", false], ["step", "s3"], ["tapped", "s3", true]]);
    expect((await progressOf("bio")).due).toBe(1);
  });
});
