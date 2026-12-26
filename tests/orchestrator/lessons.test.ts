import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskEvent, AskStreamEvent, Lesson, LessonRequest, LessonStreamEvent, Play, Target, TrailEvent, TreeNode, WrittenStep } from "../../lib/types";
import { biology } from "./courses";
import { GAMES } from "../frame/harness/samples";
import { fake, liveJson, making, say, tick, type Written } from "./fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-lessons-"));
vi.mock("../../lib/model", () => import("./fake-model"));
// Who he is (lib/teaching/intro.ts) stands in front of a session's first lesson. It has its own tests (tests/lesson/intro.test.ts); these are about the slide's lesson.
vi.mock("../../lib/teaching/intro", async (real) => ({ ...(await real<object>()), introStep: async () => null }));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null }));

const { db, lessons, nodes, preparedLessons, trail } = await import("../../lib/db");
const { seedCourse } = await import("./seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { getPrefs, remember, unremember } = await import("../../lib/prefs");
const { teach } = await import("../../lib/agents/teacher");
const { readStep } = await import("../../lib/agents/lesson");
const { startAsk } = await import("../../lib/orchestrator");
const route = {
  lessons: (await import("../../app/api/sessions/[id]/lessons/route")).POST,
  trail: (await import("../../app/api/sessions/[id]/trail/route")).POST,
  prefs: await import("../../app/api/prefs/route"),
};

const targets: Target[] = [
  { n: 1, kind: "title", text: "Osmosis" }, { n: 2, kind: "text", text: "Water moves" }, { n: 3, kind: "arrow", text: "in" },
  { n: 4, kind: "box", text: "Cell" }, { n: 5, kind: "option", text: "It swells" },
];
const step = (words: string, over: Partial<Written> = {}) => say(words, { move: "point", at: 2, ...over });
const script = (...steps: unknown[]) => JSON.stringify({ missed: "Why.", steps });
const choose = { type: "choose", options: [{ label: "In", right: true, reply: "Yes." }, { label: "Out", right: false, reply: "Look at the arrow." }] };

let sessionId = "";
let trunk: TreeNode[] = [];
const view = () => lib.sessionView(sessionId);
const silent = () => vi.spyOn(console, "error").mockImplementation(() => {});

async function teachOn(over: Partial<LessonRequest> = {}) {
  const seen: LessonStreamEvent[] = [];
  await (await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open", ...over }, (e) => seen.push(e))).finished;
  return { seen, types: seen.map((e) => e.type), lesson: seen.flatMap((e) => (e.type === "lesson.ready" ? [e.lesson] : []))[0] };
}
const post = (handler: typeof route.lessons, body: unknown, id = sessionId) =>
  handler(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const ids = (l: Lesson) => l.steps.map((s) => s.id);
const says = (l: Lesson) => l.steps.map((s) => s.say);

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.restoreAllMocks();
  fake.reset();
  await db.delete(preparedLessons); // a slide's lesson is written once, and here each test wants to see it written
  await route.prefs.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ teaching: true, off: [], wishes: "" }) }));
  sessionId = (await lib.createSession("bio")).id;
  await lib.warmedUp(sessionId);
  trunk = (await view()).nodes;
  fake.calls = [];
  fake.script.lesson = () => script(step("One."), step("Two.", { at: 4 }), step("Three.", { at: null, move: "none" }));
});

describe("a step", () => {
  const read = (over: Partial<Written>, playing = false) => readStep(step("x", over), { targets, playing });

  it("keeps what its numbers stood for", () => {
    expect(read({ move: "trace", at: 3, to: 4 })).toMatchObject({ move: "trace", at: 3, to: 4, anchors: [targets[2], targets[3]] });
    expect(read({ at: null, move: "none", pace: "click", check: { at: 4, right: "Yes.", wrong: "Look again." } }))
      .toMatchObject({ pace: "click", check: { n: 4, right: "Yes.", wrong: "Look again." }, anchors: [targets[3]] });
  });

  it.each<[string, string | number, number | null]>([
    ["number and words", "4 Cell", 4], ["only a number", "4", 4], ["only words", "It swells", 5],
    ["the number next to the right one", "3 Cell", 4], ["words that are cut", "2 Water mo…", 2], ["words that are nowhere, so nothing is sure", "4 Nucleus", null],
  ])("finds its thing by %s", (_, at, n) => {
    expect(read({ at })).toMatchObject({ at: n, move: n ? "point" : "none", say: "x" });
  });

  it("keeps its sentence when there's no such thing to point at, and is dropped when there's no such thing to find", () => {
    expect(read({ at: 9 })).toMatchObject({ say: "x", move: "none", at: null, anchors: [] });
    expect(read({ move: "trace", to: 9 })).toMatchObject({ say: "x", move: "point", at: 2, to: null });
    for (const at of [9, "4 Nucleus"]) expect(read({ pace: "click", check: { at, right: "a", wrong: "b" } })).toMatch(/isn't on the slide/);
  });

  it("draws on the things that are there, and leaves out the other marks", () => {
    const draw = (marks: unknown[], playing = false) => readStep({ ...step("x", { at: null, move: "none" }), act: { type: "draw", marks } }, { targets, playing });
    const ring = (at: unknown, text: string | null = null) => ({ move: "ring", at, to: null, text });
    expect(draw([ring("3 Cell", "1"), ring("9 Nucleus"), { move: "trace", at: 2, to: "4 Cell", text: "in" }, { move: "trace", at: 2, to: null, text: null }, ring(5, "")])).toMatchObject({
      act: { type: "draw", marks: [ring(4, "1"), { move: "trace", at: 2, to: 4, text: "in" }, ring(5)] }, anchors: [targets[3], targets[1], targets[4]], at: null,
    });
    expect(draw([ring(1), ring(5)], true)).toMatchObject({ act: { marks: [ring(1)] } }); // 5 is an option of the quiz
    expect(draw([ring("9 Nucleus")])).not.toHaveProperty("act");
  });

  it.each<[string, Partial<Written>, Partial<WrittenStep>]>([
    ["no number, so no move", { at: null }, { move: "none", at: null }],
    ["no move, so no number", { move: "none" }, { move: "none", at: null }],
    ["a line that goes nowhere is a point", { move: "trace", to: null }, { move: "point", to: null }],
    ["only a line has an end", { move: "ring", to: 3 }, { move: "ring", at: 2, to: null }],
    ["a click with nothing to find waits for a press", { pace: "click" }, { pace: "press", check: null }],
    ["only a click has something to find", { check: { at: 4, right: "a", wrong: "b" } }, { pace: "press", check: null }],
    ["the cursor doesn't stand on what they have to find", { at: 4, pace: "click", check: { at: 4, right: "a", wrong: "b" } }, { move: "none", at: null, pace: "click" }],
  ])("is put right: %s", (_, over, want) => {
    expect(read(over)).toMatchObject(want);
  });

  it("never points at an option, or asks for a tap, while a quiz is on", () => {
    expect(read({ at: 5 }, true)).toMatchObject({ move: "none", at: null, anchors: [] });
    expect(read({ at: 1 }, true)).toMatchObject({ move: "point", at: 1 });
    expect(read({ pace: "click", check: { at: 4, right: "a", wrong: "b" } }, true)).toMatchObject({ pace: "press", check: null });
    expect(read({ at: 5 })).toMatchObject({ at: 5 });
  });

  it("carries what the course doesn't have, and a bad note about that never costs the step", () => {
    const note = (added: unknown) => readStep({ ...step("x"), added }, { targets, playing: false });
    expect(note(" sand holds the dirt back ")).toMatchObject({ say: "x", added: "sand holds the dirt back" });
    for (const none of [null, undefined, "", 7, "x".repeat(400)]) {
      expect(note(none)).toMatchObject({ say: "x" });
      expect(note(none)).not.toHaveProperty("added");
    }
  });

  it("asks one thing at a time, and loses only what it does when that can't be used", () => {
    const doing = (act: unknown, over: Partial<Written> = {}) => readStep({ ...step("x", over), act }, { targets, playing: false });
    expect(doing(choose)).toMatchObject({ say: "x", act: choose });
    expect(doing(choose, { pace: "click", check: { at: 4, right: "a", wrong: "b" } })).toMatchObject({ pace: "press", check: null, act: choose });
    for (const bad of [{ type: "dance" }, { type: "choose", options: choose.options.map((o) => ({ ...o, right: false })) }, { type: "offer", options: [] }]) {
      expect(doing(bad)).toMatchObject({ say: "x", at: 2 });
      expect(doing(bad)).not.toHaveProperty("act");
    }
  });

  it("is dropped when it isn't one", () => {
    for (const raw of [null, {}, step(""), step("x".repeat(400)), { ...step("x"), face: "thinking" }]) expect(readStep(raw, { targets, playing: false })).toBeTypeOf("string");
  });
});

describe("a slide's lesson", () => {
  it("comes step by step while it's being written, is saved, and then comes back whole", async () => {
    let before = 0;
    fake.script.lesson = () => ({ text: script(step("One."), step("Two.", { at: 4 })), chunk: 9 });
    const seen: LessonStreamEvent[] = [];
    await (await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open" }, (e) => {
      seen.push(e);
      if (e.type === "lesson.step") before ||= fake.inFlight;
    })).finished;
    expect(before).toBe(1);
    expect(seen.map((e) => e.type)).toEqual(["lesson.started", "lesson.step", "lesson.step", "lesson.ready"]);
    expect(seen[0]).toMatchObject({ lesson: { version: 1, status: "writing", steps: [], nodeId: trunk[2].id } });
    const { lesson } = seen[3] as { lesson: Lesson };
    expect(lesson).toMatchObject({ version: 1, status: "ready", steps: [{ id: "s1", say: "One.", detour: false, anchors: [targets[1]] }, { id: "s2", say: "Two." }] });

    const again = await teachOn();
    expect(again.seen).toEqual([{ type: "lesson.ready", lesson }]);
    expect(fake.of("lesson")).toHaveLength(1);
    expect((await view()).lessons).toEqual([lesson]);
  });

  it("can ask and offer, but makes no slides and goes nowhere", async () => {
    silent();
    fake.script.lesson = () => script(step("One.", { act: choose }), making("A"), step("Three.", { act: { type: "go", slide: "1" } }));
    const { lesson } = await teachOn();
    expect(says(lesson)).toEqual(["One.", "I'll make A.", "Three."]);
    expect(lesson.steps.map((s) => s.act?.type)).toEqual(["choose", undefined, undefined]);
    expect((await view()).nodes.every((n) => n.kind === "trunk")).toBe(true);
  });

  it("has one writer: whoever comes later gets the steps so far and then the rest", async () => {
    const late: LessonStreamEvent[] = [];
    let joined: Promise<boolean> | undefined;
    await (await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open" }, (e) => {
      if (e.type === "lesson.step" && !joined) joined = teach(sessionId, { nodeId: trunk[2].id, targets: [], reason: "open" }, (x) => late.push(x)).then((run) => run.finished);
    })).finished;
    expect(await joined).toBe(false); // whoever asked first is counted
    expect(fake.of("lesson")).toHaveLength(1);
    const steps = late.flatMap((e) => (e.type === "lesson.started" ? e.lesson.steps : e.type === "lesson.step" ? [e.step] : []));
    expect(late[0]).toMatchObject({ type: "lesson.started", lesson: { steps: [{ say: "One." }] } });
    expect(late.at(-1)).toMatchObject({ type: "lesson.ready", lesson: { steps } });
    expect(steps).toHaveLength(3);
  });

  it("is written again when the slide was corrected while it was being written, also for whoever asks meanwhile", async () => {
    const { id, html } = trunk[2];
    const right = html.replace("</section>", "<p>What is so.</p></section>");
    let again: ReturnType<typeof teachOn> | undefined;
    const seen: LessonStreamEvent[] = [];
    await (await teach(sessionId, { nodeId: id, targets, reason: "open" }, (e) => {
      seen.push(e);
      if (e.type === "lesson.step") again ??= db.update(nodes).set({ html: right }).where(eq(nodes.id, id)).then(() => teachOn());
    })).finished;
    expect(seen.at(-1)).toEqual({ type: "lesson.failed", nodeId: id });
    const { lesson } = await again!;
    const rows = await db.select().from(lessons).where(eq(lessons.nodeId, id)).orderBy(lessons.seq);
    expect(rows.map((r) => [r.id === lesson.id, r.status])).toEqual([[false, "failed"], [true, "ready"]]);
    expect(fake.of("lesson")).toHaveLength(2);
  });

  it("keeps the ending when the model writes too many steps", async () => {
    fake.script.lesson = () => script(...Array.from({ length: 11 }, (_, i) => step(`Step ${i + 1}.`)));
    expect(says((await teachOn()).lesson)).toEqual([1, 2, 3, 4, 5, 6, 7, 11].map((n) => `Step ${n}.`));
  });

  it("leaves out a step that can't be used, and keeps the others", async () => {
    silent();
    fake.script.lesson = () => script(step("One."), step("Find it.", { pace: "click", check: { at: 77, right: "a", wrong: "b" } }), { say: "Half a step" }, step("Two."));
    const { lesson, seen } = await teachOn();
    expect(says(lesson)).toEqual(["One.", "Two."]);
    expect(JSON.stringify(seen)).not.toContain("77");
  });

  it("keeps the steps of a reply that breaks off, because the student may be looking at them", async () => {
    silent();
    fake.script.lesson = () => ({ text: script(step("One."), step("Two.")).slice(0, 190), status: "truncated" });
    const { types, lesson } = await teachOn();
    expect(types).toEqual(["lesson.started", "lesson.step", "lesson.step", "lesson.ready"]);
    expect(lesson).toMatchObject({ status: "ready", steps: [{ say: "One." }, { id: "s2" }] });
  });

  it("says at its end that a lesson broke off, in the language he speaks, and the rest comes when they want it", async () => {
    silent();
    const breaks = (...steps: Partial<Written>[]) => (o: { onDelta?: (t: string) => void }) => { o.onDelta?.(script(...steps.map((s) => step(s.say!))).slice(0, -2)); return new Error("connection lost"); };
    fake.script.lesson = breaks({ say: "Das Wasser geht dahin, wo mehr Salz ist." }, { say: "Und das ist der Grund für die Falten." });
    const { lesson } = await teachOn();
    expect(says(lesson)).toEqual(["Das Wasser geht dahin, wo mehr Salz ist.", "Und das ist der Grund für die Falten.", "Hier wurde ich unterbrochen, deshalb habe ich dir noch nicht alles zu dieser Folie erzählt. Soll ich weitermachen?"]);
    const { act } = lesson.steps[2];
    expect(act).toEqual({ type: "offer", options: [{ label: "Ja, mach weiter", question: "Erklär diese Folie bitte da weiter, wo du aufgehört hast.", format: null }] });

    // They pick it: he sees what he had said, and what he offered.
    await post(route.trail, { events: [], place: placeOn(lesson, "s3") });
    fake.script.live = () => liveJson([say("Weiter geht es mit der Zelle.")]);
    await askOn(lesson, "s3", { question: act!.type === "offer" ? act!.options[0].question : null, source: "option" });
    const { user } = fake.of("live")[0];
    for (const has of ["wo du aufgehört hast", "Und das ist der Grund für die Falten.", "Hier wurde ich unterbrochen"]) expect(user).toContain(has);
    // One that came whole has nothing of the kind, and neither has the word about a game that isn't over.
    fake.script.lesson = () => script(step("One."), step("Two."));
    expect(says((await teachOn({ nodeId: trunk[1].id })).lesson)).toEqual(["One.", "Two."]);
  });

  it("asks once more when nothing usable came, and then fails without stopping a later try", async () => {
    silent();
    fake.script.lesson = (_, n) => (n === 0 ? "Sorry." : script(step("One.")));
    expect((await teachOn()).types).toEqual(["lesson.started", "lesson.step", "lesson.ready"]);

    fake.script.lesson = () => "Sorry.";
    const other = { nodeId: trunk[1].id };
    const { seen } = await teachOn(other);
    expect(seen.map((e) => e.type)).toEqual(["lesson.started", "lesson.failed"]);
    expect(seen[1]).toEqual({ type: "lesson.failed", nodeId: trunk[1].id });
    fake.script.lesson = () => new Error("503");
    expect((await teachOn(other)).types).toEqual(["lesson.started", "lesson.failed"]);
    fake.script.lesson = () => script(step("One."));
    expect((await teachOn(other)).lesson).toMatchObject({ status: "ready", version: 1 });
  });

  it("is finished and saved when the student has left", async () => {
    await (await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open" }, () => { throw new TypeError("stream closed"); })).finished;
    expect((await view()).lessons).toMatchObject([{ status: "ready", steps: [{}, {}, {}] }]);
  });

  it("sends the same cached prompt as every other call, and what varies in the user message", async () => {
    await teachOn();
    const [call] = fake.of("lesson");
    expect(call.system).toBe(await lib.systemFor(await lib.getSession(sessionId)));
    expect(call.user.split("\n")[0]).toBe("ROLE: lesson");
    expect(call.user).toContain("3 in [arrow]");
    expect(call.user).toContain(`"next": "Slide 4: ${trunk[3].title}"`);
    expect(call.user).not.toContain("bbox");
    await teachOn({ nodeId: trunk[4].id });
    expect(fake.of("lesson")[1].user).toContain('"next": null');
  });

  it("is one or two steps on a quiz, and the last slide of a branch leads back", async () => {
    const quiz = await lib.addBranch({ sessionId, parent: await lib.getNode(trunk[2].id), title: "Try it", brief: "", template: "pop_quiz", eventId: null });
    await lib.updateNode(quiz.id, { status: "ready", html: '<section data-slide class="pop_quiz" lang="es"></section>' });
    fake.script.lesson = () => script(step("One.", { at: 5 }), step("Two."), step("Three."));
    const { lesson } = await teachOn({ nodeId: quiz.id });
    expect(lesson.steps).toMatchObject([{ say: "One.", move: "none", at: null }, { say: "Three." }]);
    const { user } = fake.of("lesson")[0];
    expect(user).toContain("about to play");
    expect(user).toContain("back to Slide 3");
    expect(user).toContain('("es")');
  });

  it("answers as SSE, and refuses a slide from elsewhere", async () => {
    const res = await post(route.lessons, { nodeId: trunk[2].id, targets, reason: "open" });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = (await res.text()).trim().split("\n\n").map((m) => JSON.parse(m.split("\ndata: ")[1]) as LessonStreamEvent);
    expect(events.map((e) => e.type)).toEqual(["lesson.started", "lesson.step", "lesson.step", "lesson.step", "lesson.ready"]);
    const other = await lib.createSession("bio");
    await lib.warmedUp(other.id);
    expect((await post(route.lessons, { nodeId: trunk[2].id, targets, reason: "open" }, other.id)).status).toBe(404);
    expect((await post(route.lessons, { nodeId: trunk[2].id })).status).toBe(400);
  });
});

/* ---------- what the student did ---------- */

const stepEvent = (lesson: Lesson, stepId: string, at = 1): TrailEvent =>
  ({ type: "step", nodeId: lesson.nodeId, lessonId: lesson.id, stepId, at, by: "next", target: [0, 0, 1, 1] });
const placeOn = (lesson: Lesson, stepId: string, done = false) => ({ nodeId: lesson.nodeId, lessonId: lesson.id, stepId, done });
const play = (item: string, right: boolean, over: Partial<Play> = {}): Play => ({ item, right, tries: 1, got: 1, total: 2, done: false, ...over });

describe("the trail", () => {
  it("is saved in order, once, with the place", async () => {
    const { lesson } = await teachOn();
    const body = { events: [stepEvent(lesson, "s1", 1), stepEvent(lesson, "s2", 2)], place: placeOn(lesson, "s2") };
    expect((await post(route.trail, body)).status).toBe(204);
    expect((await post(route.trail, body)).status).toBe(204); // the first reply got lost
    expect((await db.select().from(trail).where(eq(trail.sessionId, sessionId))).map((r) => r.event)).toEqual(body.events);
    expect((await view()).places).toEqual([body.place]);
    await post(route.trail, { events: [], place: placeOn(lesson, "s3", true) });
    await post(route.trail, { events: [stepEvent(lesson, "s1", 3)], place: null });
    expect((await view()).places).toEqual([placeOn(lesson, "s3", true)]);
  });

  it("leaves out a row about a slide that isn't here, instead of holding back the rest", async () => {
    const { lesson } = await teachOn();
    const stray = { ...stepEvent(lesson, "s1"), nodeId: "n_elsewhere" };
    expect((await post(route.trail, { events: [stray, stepEvent(lesson, "s1")], place: { ...placeOn(lesson, "s1"), nodeId: "n_elsewhere" } })).status).toBe(204);
    expect((await db.select().from(trail).where(eq(trail.sessionId, sessionId)))).toHaveLength(1);
    expect((await view()).places).toEqual([]);
    expect((await post(route.trail, { events: [{ type: "jumped" }], place: null })).status).toBe(400);
    expect((await post(route.trail, { events: [], place: null }, "nope")).status).toBe(404);
  });
});

describe("prefs", () => {
  const put = (body: unknown) => route.prefs.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify(body) }));
  it("are kept, and come with every session", async () => {
    expect(await (await route.prefs.GET(new Request("http://x"))).json()).toEqual({ teaching: true, off: [] });
    expect(await (await put({ teaching: false, off: ["gap", "show"] })).json()).toEqual({ teaching: false, off: ["show", "gap"] });
    expect(await (await route.prefs.GET(new Request("http://x"))).json()).toEqual({ teaching: false, off: ["show", "gap"] });
    expect((await view()).prefs).toEqual({ teaching: false, off: ["show", "gap"] });
  });
  it("keep how the companion looks", async () => {
    const look = { shape: "glance", color: "pink" };
    expect(await (await put({ teaching: true, off: [], look })).json()).toEqual({ teaching: true, off: [], look });
    expect((await view()).prefs).toEqual({ teaching: true, off: [], look });
    expect((await put({ teaching: true, off: [], look: { shape: "cat", color: "pink" } })).status).toBe(400);
  });
  it("keep what the student wishes until somebody clears it", async () => {
    await put({ teaching: true, off: [], wishes: " Go slowly. " });
    expect((await view()).prefs).toMatchObject({ wishes: "Go slowly." });
    expect(await (await put({ teaching: false, off: [] })).json()).toMatchObject({ teaching: false, wishes: "Go slowly." });
    expect(await (await put({ teaching: true, off: [], wishes: "" })).json()).not.toHaveProperty("wishes");
  });
  it("add what the companion remembers, and make room without touching the student's own words", async () => {
    const own = "x".repeat(3800);
    await put({ teaching: true, off: [], wishes: own });
    for (const t of ["Likes drawings.", "Likes drawings.", "Has an\n exam."]) await remember(t);
    expect((await getPrefs()).wishes).toBe(`${own}\nRemembered: Likes drawings.\nRemembered: Has an exam.`);
    await remember("y".repeat(140));
    expect((await getPrefs()).wishes!.split("\n")).toEqual([own, "Remembered: Has an exam.", `Remembered: ${"y".repeat(140)}`]);
    await unremember("Has an exam.");
    expect((await getPrefs()).wishes).not.toContain("exam");
    const full = "x".repeat(4000);
    await put({ teaching: true, off: [], wishes: full });
    await remember("No room.");
    expect((await getPrefs()).wishes).toBe(full);
    await put({ teaching: true, off: [], wishes: "" });
  });
  it("can't switch written answers off", async () => {
    expect((await put({ teaching: true, off: ["answer"] })).status).toBe(400);
    expect((await put({ off: [] })).status).toBe(400);
  });
});

/* ---------- changes ---------- */

async function askOn(lesson: Lesson | null, stepId: string, over: Partial<AskEvent> = {}, onEvent?: (e: AskStreamEvent) => void) {
  const seen: AskStreamEvent[] = [];
  const ask: AskEvent = {
    nodeId: trunk[2].id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Why?", source: "popover", targets,
    ...(lesson && { lesson: { lessonId: lesson.id, version: lesson.version, stepId } }), ...over,
  };
  const { finished, eventId } = await startAsk(sessionId, ask, (e) => { seen.push(e); onEvent?.(e); });
  await finished;
  return { seen, eventId, changed: seen.find((e) => e.type === "lesson.changed") };
}
describe("a question during a lesson", () => {
  beforeEach(() => { fake.script.live = () => liveJson([step("Because.", { at: 3 }), step("So it goes in.")]); });

  it("is answered beside it, and the lesson stays as it was", async () => {
    const { lesson } = await teachOn();
    const { seen, eventId, changed } = await askOn(lesson, "s2");
    expect(changed).toBeUndefined();
    const aside = seen.flatMap((e) => (e.type === "lesson.ready" ? [e.lesson] : []))[0];
    expect(aside).toMatchObject({ aside: { eventId, after: "s2" }, steps: [{ say: "Because.", at: 3, anchors: [targets[2]] }, { say: "So it goes in." }] });
    expect((await view()).lessons).toEqual([lesson, aside]);
    // Opened again, the slide still has its own lesson.
    expect((await teachOn()).lesson).toEqual(lesson);
    expect((await view()).asks[0]).not.toHaveProperty("targets");
  });

  it("tells the model where they are: what was said, what they did, and what is still to come", async () => {
    fake.script.lesson = () => script(step("One."), step("Two.", { at: null, move: "none", act: choose }), step("Three."), step("Four."));
    const { lesson } = await teachOn();
    const option = lesson.steps[1].act!.type === "choose" ? lesson.steps[1].act!.options.findIndex((o) => !o.right) : -1;
    const chose: TrailEvent = { type: "chose", nodeId: lesson.nodeId, lessonId: lesson.id, stepId: "s2", at: 2, option, right: false };
    await post(route.trail, { events: [stepEvent(lesson, "s1", 1), stepEvent(lesson, "s2", 1), chose, stepEvent(lesson, "s3", 3)], place: null });
    await askOn(lesson, "s3");
    expect(fake.of("live")[0].user).toMatch(
      /oldest first:\n- One\. \[at: 2 Water moves\]\n- Two\. \[it asks them to pick: .*Right: "In"\. Then they picked "Out", which is wrong\]\n\nThe step they are on:\n- Three\. .*\n\nSteps of the lesson still to come:\n- s4: Four\./,
    );
  });

  it("goes on from an answer: the next question knows it, and stays beside the same step", async () => {
    const { lesson } = await teachOn();
    const aside = (await askOn(lesson, "s2")).seen.flatMap((e) => (e.type === "lesson.ready" ? [e.lesson] : []))[0];
    await post(route.trail, { events: [stepEvent(lesson, "s1", 1), stepEvent(lesson, "s2", 2), stepEvent(aside, aside.steps[0].id, 3)], place: null });
    const { seen } = await askOn(aside, aside.steps[1].id, { question: "And then?" });
    expect(seen.find((e) => e.type === "lesson.started")).toMatchObject({ lesson: { aside: { after: "s2" } } });
    const { user } = fake.of("live")[1];
    expect(user).toMatch(/- Two\..*\n- Because\..*\n\nThe step they are on:\n- So it goes in\./);
    expect(user).toMatch(/still to come:\n- s3: Three\./);
  });

  it("works while the lesson is still being written, without one, and where teaching is off", async () => {
    let asked: ReturnType<typeof askOn> | undefined;
    await (await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open" }, (e) => {
      if (e.type === "lesson.step") asked ??= askOn(null, "");
    })).finished;
    expect((await asked!).seen.map((e) => e.type)).toContain("lesson.ready");
    await route.prefs.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ teaching: false, off: [] }) }));
    const { seen } = await askOn(null, "", { nodeId: trunk[1].id });
    expect(seen.find((e) => e.type === "lesson.started")).toMatchObject({ lesson: { nodeId: trunk[1].id, aside: { after: null } } });
  });

  it("remembers what the student is like, tells every later call, and forgets it with the question", async () => {
    fake.script.live = () => liveJson([say("Then slower.", { act: { type: "remember", text: "Wants to go slowly.", asked: true } }), say("How was that?", { act: { type: "reply" } })]);
    const { seen, eventId } = await askOn(null, "", { question: "I'm tired" });
    const aside = seen.flatMap((e) => (e.type === "lesson.ready" ? [e.lesson] : []))[0];
    expect(aside.steps.map((s) => s.act)).toEqual([{ type: "remember", text: "Wants to go slowly.", asked: true }, { type: "reply" }]);
    await teachOn();
    await askOn(aside, aside.steps[1].id, { question: "Fine." });
    for (const role of ["lesson", "live"] as const) expect(fake.of(role).at(-1)!.user).toContain("You asked: Wants to go slowly.");
    expect(fake.of("live")[1].system).not.toContain("You asked:");
    expect(fake.of("live")[1].user).toContain("- How was that? [it asks for their own words]");
    fake.script.live = () => liveJson([say("Hm.")]);
    await askOn(null, "", { replaces: eventId });
    expect((await getPrefs()).wishes).toBeUndefined();
  });

  it("doesn't change the lessons for what he noted about them himself: only his answers know it", async () => {
    fake.script.live = () => liveJson([say("A nurse, nice.", { act: { type: "remember", text: "Is a nurse.", asked: false } })]);
    await askOn(null, "", { question: "I'm a nurse" });
    await teachOn();
    await askOn(null, "", { question: "And why?" });
    expect(fake.of("lesson")).toHaveLength(1);
    expect(fake.of("lesson")[0].user).not.toContain("Is a nurse.");
    expect(fake.of("live").at(-1)!.user).toContain("Remembered: Is a nurse.");
  });

  it("takes out steps that became needless, but none they have seen and never the ending", async () => {
    const { lesson } = await teachOn();
    fake.script.live = () => liveJson([step("Two, and why.")], { said: ["s1", "s2", "s3", "s9"] });
    const { changed, seen, eventId } = await askOn(lesson, "s1");
    expect(changed).toMatchObject({ after: "s1", lesson: { id: lesson.id, version: 2, status: "ready" } });
    expect(says(changed!.lesson)).toEqual(["One.", "Three."]);
    expect(seen.map((e) => e.type).slice(-4)).toEqual(["lesson.ready", "answer.done", "lesson.changed", "done"]);
    expect((await db.select().from(lessons).where(eq(lessons.id, lesson.id)).orderBy(lessons.version)).map((r) => [r.version, r.eventId, r.steps.length])).toEqual([[1, null, 3], [2, eventId, 2]]);
  });

  it("can rewrite what is still to come, but never a step they have seen, even while it was being written", async () => {
    const { lesson } = await teachOn();
    fake.script.live = async () => {
      await post(route.trail, { events: [stepEvent(lesson, "s1", 1), stepEvent(lesson, "s2", 5)], place: placeOn(lesson, "s2") });
      return liveJson([step("I'll say it in easier words.")], { rest: [step("Easier."), step("A new end.")] });
    };
    const { changed } = await askOn(lesson, "s1");
    expect(says(changed!.lesson)).toEqual(["One.", "Two.", "Easier.", "A new end."]);
    expect(ids(changed!.lesson)).toEqual(["s1", "s2", "s4", "s5"]);
    for (const s of lesson.steps.slice(0, 2)) expect(JSON.stringify(changed!.lesson.steps.find((x) => x.id === s.id))).toBe(JSON.stringify(s));
  });

  it("leaves the lesson alone when the reply broke off before its end", async () => {
    silent();
    const { lesson } = await teachOn();
    const whole = liveJson([step("Easier now.")], { rest: [step("Easier."), step("A new end.")] });
    fake.script.live = () => ({ text: whole.slice(0, whole.indexOf("A new end")), status: "truncated" });
    expect((await askOn(lesson, "s1")).changed).toBeUndefined();
    expect((await view()).lessons![0]).toEqual(lesson);
  });
});

describe("a chosen format", () => {
  it("starts at once, also with typed words, and says what they had before", async () => {
    fake.script.live = () => liveJson([say("First go.")]);
    await askOn(null, "");
    const answer = (await view()).nodes[2].answers[0];
    fake.script.slide_builder = () => '<section data-slide class="comparison"><h1>Two sides</h1><!-- summary: S. --></section>';
    const { seen } = await askOn(null, "", { format: "comparison", insteadOf: answer.id });
    expect(fake.of("live")).toHaveLength(1);
    expect(fake.of("slide_builder")[0].user).toContain('a written answer, \\"First go.\\"');
    expect(seen.find((e) => e.type === "slide.started")).toMatchObject({ node: { template: "comparison", title: `Side by side: ${trunk[2].title}` } });
    expect(seen.find((e) => e.type === "slide.ready")).toMatchObject({ node: { title: "Two sides", status: "ready" } });
  });

  it("that is switched off becomes the nearest one that's on, and words when there is none", async () => {
    await route.prefs.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ teaching: true, off: ["comparison", "points"] }) }));
    fake.script.live = () => liveJson([say("In words.")]);
    const { seen } = await askOn(null, "", { format: "comparison", question: null });
    expect(seen.some((e) => e.type === "slide.started")).toBe(false);
    expect(fake.of("live")[0].user).toContain("The student wants to see things side by side");
    expect(fake.of("live")[0].user).toContain("switched off: points");
  });
});

describe("after a quiz or a game", () => {
  let quiz: TreeNode;
  const html = '<section data-slide class="pop_quiz" lang="en"><p>Which way?</p><script>secret()</script><details class="right">In</details></section>';
  beforeEach(async () => {
    quiz = await lib.addBranch({ sessionId, parent: await lib.getNode(trunk[2].id), title: "Try it", brief: "", template: "pop_quiz", eventId: null });
    await db.update(nodes).set({ status: "ready", html }).where(eq(nodes.id, quiz.id));
    fake.script.lesson = () => script(step("Pick one.", { at: 1 }), step("Then press on.", { at: null, move: "none" }));
    fake.script.lesson_change = () => script(step("Water goes in, because.", { at: 5 }));
  });
  const played = (...plays: Play[]) => ({ events: plays.map((p, i): TrailEvent => ({ type: "played", nodeId: quiz.id, at: 100 + i, play: p })), place: null });

  it("adds steps about what went wrong, in place of those they never got to", async () => {
    const { lesson } = await teachOn({ nodeId: quiz.id });
    await post(route.trail, { ...played(play("Out", false), play("In", true, { tries: 2, got: 2, done: true })), place: placeOn(lesson, "s1") });
    const { seen, types, lesson: after } = await teachOn({ nodeId: quiz.id, reason: "played" });
    expect(types).toEqual(["lesson.started", "lesson.step", "lesson.ready"]);
    expect(seen[0]).toMatchObject({ lesson: { id: lesson.id, version: 2, steps: [lesson.steps[0]] } });
    expect(after.steps[0]).toEqual(lesson.steps[0]);
    expect(after.steps[1]).toMatchObject({ id: "s3", say: "Water goes in, because.", at: 5, detour: false });
    const { user } = fake.of("lesson_change")[0];
    expect(user).toMatch(/What went wrong, in order:\n- "Out" .*\(try 1\)\n\nRight at the first try: \d of \d/);
    expect(user).toContain('<details class="right">');
    expect(user).not.toContain("secret()");

    // Asked again, after a reload.
    const again = await teachOn({ nodeId: quiz.id, reason: "played" });
    expect(again.seen).toEqual([{ type: "lesson.ready", lesson: after }]);
    expect(fake.of("lesson_change")).toHaveLength(1);
  });

  it("on a guess he hears how far off it was, with the answer, and never that it was wrong", async () => {
    await db.update(nodes).set({ html: GAMES.game_guess }).where(eq(nodes.id, quiz.id));
    await teachOn({ nodeId: quiz.id });
    await post(route.trail, played(
      play("How long does sunlight take to reach us? → 35 minutes", false),
      play("How much of the Earth's surface is under water? → 68 %", true, { got: 2, done: true }),
    ));
    await teachOn({ nodeId: quiz.id, reason: "played" });
    const { user } = fake.of("lesson_change")[0];
    expect(user).toContain(`No guess is a mistake: go by how far off it was, and by the idea that leads there.
- How long does sunlight take to reach us? They guessed 35 minutes, far off. It is 8 minutes, on a scale from 0 to 60.
- How much of the Earth's surface is under water? They guessed 68 %, close. It is 71 %, on a scale from 0 to 100.

Close: 1 of 2`);
    expect(user).not.toMatch(/went wrong|wrong place|wrong choice|first try/);
  });

  it("changes nothing when the game isn't over or the steps don't come", async () => {
    silent();
    const { lesson } = await teachOn({ nodeId: quiz.id });
    await post(route.trail, played(play("Out", false)));
    expect((await teachOn({ nodeId: quiz.id, reason: "played" })).seen).toEqual([{ type: "lesson.ready", lesson }]);
    await post(route.trail, played(play("Out", false), play("In", true, { done: true })));
    fake.script.lesson_change = () => "Sorry.";
    expect((await teachOn({ nodeId: quiz.id, reason: "played" })).types).toEqual(["lesson.failed"]);
    expect((await view()).lessons).toEqual([lesson]);
  });

  it("doesn't hand the answers to whoever writes the lesson before it", async () => {
    await teachOn({ nodeId: quiz.id });
    expect(fake.of("lesson")[0].user).not.toContain("details");
  });
});

describe("after a restart", () => {
  it("keeps the steps of a lesson that was being written and says at its end that he was cut off, and lets an empty one be written again", async () => {
    const row = { version: 1, sessionId, status: "writing" as const, createdAt: 1 };
    const kept = { id: "s1", detour: false, anchors: [], ...(step("One.") as WrittenStep) };
    await db.insert(lessons).values([{ ...row, id: "l_some", nodeId: trunk[0].id, steps: [kept] }, { ...row, id: "l_none", nodeId: trunk[1].id }]);
    delete (globalThis as Record<string, unknown>).__learneaseSessions;
    vi.resetModules();
    const fresh = await import("../../lib/sessions");
    expect((await fresh.sessionView(sessionId)).lessons).toMatchObject([{ status: "ready", steps: [kept, { id: "s2", act: { type: "offer" } }] }, { status: "failed", steps: [] }]);
    await tick();
  });
});
