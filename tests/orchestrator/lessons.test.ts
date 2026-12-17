import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskEvent, AskStreamEvent, Lesson, LessonRequest, LessonStreamEvent, Play, Target, TrailEvent, TreeNode, WrittenStep } from "../../lib/types";
import { biology } from "./courses";
import { answerAction, fake, planJson, slidePlan, slidesAction, tick } from "./fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-lessons-"));
vi.mock("../../lib/fireworks", () => import("./fake-model"));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null }));

const { db, lessons, nodes, sessions, trail } = await import("../../lib/db");
const { seedCourse } = await import("./seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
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
/** A step as the model writes it. It may give a thing's number, its first words, or both. */
type Reply = Omit<WrittenStep, "at" | "to" | "check"> & { at: string | number | null; to: string | number | null; check: { at: string | number; right: string; wrong: string } | null };
const step = (say: string, over: Partial<Reply> = {}): Reply =>
  ({ say, move: "point", at: 2, to: null, face: "attentive", pace: "press", check: null, ...over });
const script = (...steps: unknown[]) => JSON.stringify({ missed: "Why.", steps });
const change = (steps: unknown[], rest: unknown[] | null = null, said: string[] = []) => JSON.stringify({ steps, said, rest });

let sessionId = "";
let trunk: TreeNode[] = [];
const view = () => lib.sessionView(sessionId);
const silent = () => vi.spyOn(console, "error").mockImplementation(() => {});

async function teachOn(over: Partial<LessonRequest> = {}) {
  const seen: LessonStreamEvent[] = [];
  await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open", ...over }, (e) => seen.push(e)).finished;
  return { seen, types: seen.map((e) => e.type), lesson: seen.flatMap((e) => (e.type === "lesson.ready" ? [e.lesson] : []))[0] };
}
const post = (handler: typeof route.lessons, body: unknown, id = sessionId) =>
  handler(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const ids = (l: Lesson) => l.steps.map((s) => s.id);
const says = (l: Lesson) => l.steps.map((s) => s.say);

beforeAll(() => { seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.restoreAllMocks();
  fake.reset();
  await route.prefs.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ teaching: true, off: [] }) }));
  sessionId = lib.createSession("bio").id;
  await lib.warmedUp(sessionId);
  trunk = view().nodes;
  fake.calls = [];
  fake.script.lesson = () => script(step("One."), step("Two.", { at: 4 }), step("Three.", { at: null, move: "none" }));
});

describe("a step", () => {
  const read = (over: Partial<Reply>, playing = false) => readStep(step("x", over), { targets, playing });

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

  it.each<[string, Partial<Reply>]>([
    ["at", { at: 9 }], ["to", { move: "trace", to: 9 }], ["check", { pace: "click", check: { at: 9, right: "a", wrong: "b" } }],
    ["at, while nothing is pointed at", { move: "none", at: 9 }],
    ["check, when its words are nowhere", { pace: "click", check: { at: "4 Nucleus", right: "a", wrong: "b" } }],
  ])("is dropped when a number isn't in the list: %s", (_, over) => {
    expect(read(over)).toMatch(/isn't on the slide/);
  });

  it.each<[string, Partial<Reply>, Partial<WrittenStep>]>([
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

  it("is dropped when it isn't one", () => {
    for (const raw of [null, {}, step(""), step("x".repeat(400)), { ...step("x"), face: "thinking" }]) expect(readStep(raw, { targets, playing: false })).toBeTypeOf("string");
  });
});

describe("a slide's lesson", () => {
  it("comes step by step while it's being written, is saved, and then comes back whole", async () => {
    let before = 0;
    fake.script.lesson = () => ({ text: script(step("One."), step("Two.", { at: 4 })), chunk: 9 });
    const seen: LessonStreamEvent[] = [];
    await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open" }, (e) => {
      seen.push(e);
      if (e.type === "lesson.step") before ||= fake.inFlight;
    }).finished;
    expect(before).toBe(1);
    expect(seen.map((e) => e.type)).toEqual(["lesson.started", "lesson.step", "lesson.step", "lesson.ready"]);
    expect(seen[0]).toMatchObject({ lesson: { version: 1, status: "writing", steps: [], nodeId: trunk[2].id } });
    const { lesson } = seen[3] as { lesson: Lesson };
    expect(lesson).toMatchObject({ version: 1, status: "ready", steps: [{ id: "s1", say: "One.", detour: false, anchors: [targets[1]] }, { id: "s2", say: "Two." }] });

    const again = await teachOn();
    expect(again.seen).toEqual([{ type: "lesson.ready", lesson }]);
    expect(fake.of("lesson")).toHaveLength(1);
    expect(view().lessons).toEqual([lesson]);
  });

  it("has one writer: whoever comes later gets the steps so far and then the rest", async () => {
    const late: LessonStreamEvent[] = [];
    let joined: Promise<void> | undefined;
    await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open" }, (e) => {
      if (e.type === "lesson.step" && !joined) joined = teach(sessionId, { nodeId: trunk[2].id, targets: [], reason: "open" }, (x) => late.push(x)).finished;
    }).finished;
    await joined;
    expect(fake.of("lesson")).toHaveLength(1);
    const steps = late.flatMap((e) => (e.type === "lesson.started" ? e.lesson.steps : e.type === "lesson.step" ? [e.step] : []));
    expect(late[0]).toMatchObject({ type: "lesson.started", lesson: { steps: [{ say: "One." }] } });
    expect(late.at(-1)).toMatchObject({ type: "lesson.ready", lesson: { steps } });
    expect(steps).toHaveLength(3);
  });

  it("keeps the ending when the model writes too many steps", async () => {
    fake.script.lesson = () => script(...Array.from({ length: 11 }, (_, i) => step(`Step ${i + 1}.`)));
    expect(says((await teachOn()).lesson)).toEqual([1, 2, 3, 4, 5, 6, 7, 11].map((n) => `Step ${n}.`));
  });

  it("leaves out a step that can't be used, and keeps the others", async () => {
    silent();
    fake.script.lesson = () => script(step("One."), step("Wrong.", { at: 77 }), { say: "Half a step" }, step("Two."));
    const { lesson, seen } = await teachOn();
    expect(says(lesson)).toEqual(["One.", "Two."]);
    expect(JSON.stringify(seen)).not.toContain('"at":77');
  });

  it("keeps the steps of a reply that breaks off, because the student may be looking at them", async () => {
    silent();
    fake.script.lesson = () => ({ text: script(step("One."), step("Two.")).slice(0, 190), status: "truncated" });
    const { types, lesson } = await teachOn();
    expect(types).toEqual(["lesson.started", "lesson.step", "lesson.ready"]);
    expect(lesson).toMatchObject({ status: "ready", steps: [{ say: "One." }] });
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
    await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open" }, () => { throw new TypeError("stream closed"); }).finished;
    expect(view().lessons).toMatchObject([{ status: "ready", steps: [{}, {}, {}] }]);
  });

  it("sends the same cached prompt as every other call, and what varies in the user message", async () => {
    await teachOn();
    const [call] = fake.of("lesson");
    expect(call.system).toBe(lib.systemFor(lib.getSession(sessionId)));
    expect(call.user.split("\n")[0]).toBe("ROLE: lesson");
    expect(call.user).toContain("3 in [arrow]");
    expect(call.user).toContain(`"next": "Slide 4: ${trunk[3].title}"`);
    expect(call.user).not.toContain("bbox");
    await teachOn({ nodeId: trunk[4].id });
    expect(fake.of("lesson")[1].user).toContain('"next": null');
  });

  it("is one or two steps on a quiz, and the last slide of a branch leads back", async () => {
    const quiz = lib.addBranch({ sessionId, parent: lib.getNode(trunk[2].id), title: "Try it", brief: "", template: "pop_quiz", eventId: null });
    lib.updateNode(quiz.id, { status: "ready", html: '<section data-slide class="pop_quiz" lang="es"></section>' });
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
    const other = lib.createSession("bio");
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
    expect(db.select().from(trail).where(eq(trail.sessionId, sessionId)).all().map((r) => r.event)).toEqual(body.events);
    expect(view().places).toEqual([body.place]);
    await post(route.trail, { events: [], place: placeOn(lesson, "s3", true) });
    await post(route.trail, { events: [stepEvent(lesson, "s1", 3)], place: null });
    expect(view().places).toEqual([placeOn(lesson, "s3", true)]);
  });

  it("leaves out a row about a slide that isn't here, instead of holding back the rest", async () => {
    const { lesson } = await teachOn();
    const stray = { ...stepEvent(lesson, "s1"), nodeId: "n_elsewhere" };
    expect((await post(route.trail, { events: [stray, stepEvent(lesson, "s1")], place: { ...placeOn(lesson, "s1"), nodeId: "n_elsewhere" } })).status).toBe(204);
    expect(db.select().from(trail).where(eq(trail.sessionId, sessionId)).all()).toHaveLength(1);
    expect(view().places).toEqual([]);
    expect((await post(route.trail, { events: [{ type: "jumped" }], place: null })).status).toBe(400);
    expect((await post(route.trail, { events: [], place: null }, "nope")).status).toBe(404);
  });
});

describe("prefs", () => {
  const put = (body: unknown) => route.prefs.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify(body) }));
  it("are kept, and come with every session", async () => {
    expect(await (await route.prefs.GET()).json()).toEqual({ teaching: true, off: [] });
    expect(await (await put({ teaching: false, off: ["gap", "show"] })).json()).toEqual({ teaching: false, off: ["show", "gap"] });
    expect(await (await route.prefs.GET()).json()).toEqual({ teaching: false, off: ["show", "gap"] });
    expect(view().prefs).toEqual({ teaching: false, off: ["show", "gap"] });
  });
  it("keep how the companion looks", async () => {
    const look = { shape: "glance", color: "pink" };
    expect(await (await put({ teaching: true, off: [], look })).json()).toEqual({ teaching: true, off: [], look });
    expect(view().prefs).toEqual({ teaching: true, off: [], look });
    expect((await put({ teaching: true, off: [], look: { shape: "cat", color: "pink" } })).status).toBe(400);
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
  const { finished, eventId } = startAsk(sessionId, ask, (e) => { seen.push(e); onEvent?.(e); });
  await finished;
  return { seen, eventId, changed: seen.find((e) => e.type === "lesson.changed") };
}
const show = () => planJson("Showing it", { type: "show", brief: "Go over the arrow." });

describe("a question that changes the lesson", () => {
  beforeEach(() => {
    fake.script.router = show;
    fake.script.lesson_change = () => change([step("Because.", { at: 3 }), step("So it goes in.")]);
    fake.script.answer = () => "In words.";
  });

  it("adds steps after the one they're on, and leaves every other step as it was", async () => {
    const { lesson } = await teachOn();
    const { changed, seen, eventId } = await askOn(lesson, "s1");
    expect(changed).toMatchObject({ after: "s1", lesson: { id: lesson.id, version: 2, status: "ready" } });
    const next = changed!.lesson;
    expect(ids(next)).toEqual(["s1", "s4", "s5", "s2", "s3"]);
    expect(next.steps.map((s) => s.detour)).toEqual([false, true, true, false, false]);
    for (const s of lesson.steps) expect(JSON.stringify(next.steps.find((x) => x.id === s.id))).toBe(JSON.stringify(s));
    expect(seen.at(-1)!.type).toBe("done");
    expect(fake.of("answer")).toHaveLength(0);

    expect(view().lessons).toEqual([next]);
    expect(db.select().from(lessons).where(eq(lessons.id, lesson.id)).all().map((r) => [r.version, r.eventId, r.steps.length])).toEqual([[1, null, 3], [2, eventId, 5]]);
    expect(db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!.p2).toBe('- On slide 3 the student asked "Why?". Shown on that slide: Because. So it goes in.\n');
    const { user } = fake.of("lesson_change")[0];
    expect(user).toMatch(/The step they are on:\n- One\. \[at: Water moves\]\n\nSteps still to come:\n- s2: Two\./);
    expect(view().asks[0]).not.toHaveProperty("targets");
  });

  it("tells every agent what had just been said", async () => {
    const { lesson } = await teachOn();
    fake.script.router = () => planJson("x", answerAction(), slidesAction(slidePlan("a", "A")));
    await askOn(lesson, "s2");
    for (const role of ["router", "answer", "slide_builder"] as const) expect(fake.of(role)[0].user, role).toContain('"justSaid": "Two."');
  });

  it("can rewrite what is still to come, but never a step they have seen", async () => {
    const { lesson } = await teachOn();
    // They went on to the second step and back to the first.
    await post(route.trail, { events: [stepEvent(lesson, "s1", 1), stepEvent(lesson, "s2", 2)], place: placeOn(lesson, "s1") });
    fake.script.lesson_change = () => change([step("Because.")], [step("A new end.")]);
    const { changed } = await askOn(lesson, "s1");
    expect(says(changed!.lesson)).toEqual(["One.", "Because.", "Two.", "A new end."]);
    expect(changed!.lesson.steps.at(-1)).toMatchObject({ id: "s5", detour: false });
    expect(fake.of("lesson_change")[0].user).toMatch(/Steps still to come:\n- s3: Three\./);
  });

  it("takes out steps that became needless, but none they have seen and never the ending", async () => {
    const { lesson } = await teachOn();
    fake.script.lesson_change = () => change([step("Two, and why.")], null, ["s1", "s2", "s3", "s9"]);
    const { changed } = await askOn(lesson, "s1");
    expect(says(changed!.lesson)).toEqual(["One.", "Two, and why.", "Three."]);
  });

  it("doesn't say a step that is still to come twice", async () => {
    const { lesson } = await teachOn();
    fake.script.lesson_change = () => change([step("Because."), step("Two.")]);
    expect(says((await askOn(lesson, "s1")).changed!.lesson)).toEqual(["One.", "Because.", "Two.", "Three."]);
  });

  it("doesn't take away a step the student reached while it was being written", async () => {
    const { lesson } = await teachOn();
    fake.script.lesson_change = async () => {
      await post(route.trail, { events: [stepEvent(lesson, "s2", 5)], place: placeOn(lesson, "s2") });
      return change([step("Because.")], [step("A new end.")]);
    };
    const { changed } = await askOn(lesson, "s1");
    expect(says(changed!.lesson)).toEqual(["One.", "Because.", "Two.", "A new end."]);
  });

  it("keeps both when two questions come at once, one version after the other", async () => {
    const { lesson } = await teachOn();
    fake.script.lesson_change = (_, n) => change([step(`Reply ${n}.`)]);
    const [a, b] = await Promise.all([askOn(lesson, "s1"), askOn(lesson, "s1", { question: "And?" })]);
    const versions = [a, b].map((r) => r.changed!.lesson.version).sort();
    expect(versions).toEqual([2, 3]);
    const last = view().lessons![0];
    expect(last.steps).toHaveLength(5);
    expect(new Set(ids(last)).size).toBe(5);
  });

  it("waits for a lesson that is still being written", async () => {
    let asked: ReturnType<typeof askOn> | undefined;
    const seen: LessonStreamEvent[] = [];
    await teach(sessionId, { nodeId: trunk[2].id, targets, reason: "open" }, (e) => {
      seen.push(e);
      if (e.type === "lesson.step" && !asked) asked = askOn((seen[0] as { lesson: Lesson }).lesson, "s1");
    }).finished;
    const { changed } = await asked!;
    expect(says(changed!.lesson)).toEqual(["One.", "Because.", "So it goes in.", "Two.", "Three."]);
  });

  it("answers in writing when the steps don't come", async () => {
    silent();
    const { lesson } = await teachOn();
    fake.script.lesson_change = () => "Sorry.";
    const { seen, changed } = await askOn(lesson, "s1");
    expect(changed).toBeUndefined();
    expect(seen.find((e) => e.type === "answer.done")).toMatchObject({ answer: { text: "In words.", status: "ready" } });
    expect(view().lessons).toEqual([lesson]);
  });

  it("isn't possible without a lesson or without anything to point at", async () => {
    const { lesson } = await teachOn();
    const formats = () => JSON.parse(fake.of("router").at(-1)!.user.split("\n\n")[0].slice("ROLE: router\n".length)).formats as string[];
    fake.script.router = () => planJson("x", answerAction());
    await askOn(lesson, "s1");
    expect(formats()).toContain("show");
    for (const run of [() => askOn(null, ""), () => askOn(lesson, "s1", { targets: [] }), () => askOn(lesson, "s99")]) {
      await run();
      expect(formats()).not.toContain("show");
    }
  });
});

describe("a chosen format", () => {
  it("skips the router, also with typed words, and says what they had before", async () => {
    fake.script.router = () => planJson("x", answerAction());
    fake.script.answer = () => "First go.";
    await askOn(null, "");
    const answer = view().nodes[2].answers[0];
    fake.script.slide_builder = () => '<section data-slide class="comparison"><h1>Two sides</h1><!-- summary: S. --></section>';
    const { seen } = await askOn(null, "", { format: "comparison", insteadOf: answer.id });
    expect(fake.of("router")).toHaveLength(1);
    expect(fake.of("slide_builder")[0].user).toContain('a written answer, \\"First go.\\"');
    expect(seen.find((e) => e.type === "slide.started")).toMatchObject({ node: { template: "comparison", title: `Side by side: ${trunk[2].title}` } });
    expect(seen.find((e) => e.type === "slide.ready")).toMatchObject({ node: { title: "Two sides", status: "ready" } });
  });

  it("that is switched off becomes the nearest one that's on", async () => {
    await route.prefs.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ teaching: true, off: ["comparison", "points"] }) }));
    fake.script.answer = () => "In words.";
    const { seen } = await askOn(null, "", { format: "comparison", question: null });
    expect(seen.find((e) => e.type === "plan")).toMatchObject({ plan: { actions: [{ type: "answer" }] } });
    expect(fake.of("answer")[0].user).toContain("chose the format");
  });
});

describe("after a quiz or a game", () => {
  let quiz: TreeNode;
  const html = '<section data-slide class="pop_quiz" lang="en"><p>Which way?</p><script>secret()</script><details class="right">In</details></section>';
  beforeEach(() => {
    quiz = lib.addBranch({ sessionId, parent: lib.getNode(trunk[2].id), title: "Try it", brief: "", template: "pop_quiz", eventId: null });
    db.update(nodes).set({ status: "ready", html }).where(eq(nodes.id, quiz.id)).run();
    fake.script.lesson = () => script(step("Pick one.", { at: 1 }), step("Then press on.", { at: null, move: "none" }));
    fake.script.lesson_change = () => change([step("Water goes in, because.", { at: 5 })]);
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

  it("changes nothing when the game isn't over or the steps don't come", async () => {
    silent();
    const { lesson } = await teachOn({ nodeId: quiz.id });
    await post(route.trail, played(play("Out", false)));
    expect((await teachOn({ nodeId: quiz.id, reason: "played" })).seen).toEqual([{ type: "lesson.ready", lesson }]);
    await post(route.trail, played(play("Out", false), play("In", true, { done: true })));
    fake.script.lesson_change = () => "Sorry.";
    expect((await teachOn({ nodeId: quiz.id, reason: "played" })).types).toEqual(["lesson.failed"]);
    expect(view().lessons).toEqual([lesson]);
  });

  it("doesn't hand the answers to whoever writes the lesson before it", async () => {
    await teachOn({ nodeId: quiz.id });
    expect(fake.of("lesson")[0].user).not.toContain("details");
  });
});

describe("after a restart", () => {
  it("keeps the steps of a lesson that was being written, and lets an empty one be written again", async () => {
    const row = { version: 1, sessionId, status: "writing" as const, createdAt: 1 };
    const kept = { id: "s1", detour: false, anchors: [], ...(step("One.") as WrittenStep) };
    db.insert(lessons).values([{ ...row, id: "l_some", nodeId: trunk[0].id, steps: [kept] }, { ...row, id: "l_none", nodeId: trunk[1].id }]).run();
    delete (globalThis as Record<string, unknown>).__learneaseSessions;
    vi.resetModules();
    const fresh = await import("../../lib/sessions");
    expect(fresh.sessionView(sessionId).lessons).toMatchObject([{ status: "ready", steps: [kept] }, { status: "failed", steps: [] }]);
    await tick();
  });
});
