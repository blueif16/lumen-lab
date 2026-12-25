import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PRESET_OUTPUT, type PresetOutput } from "../../lib/interactions";
import type { AskEvent, AskStreamEvent, Preset, RepairRequest, TreeNode } from "../../lib/types";
import { biology } from "./courses";
import { buildFromHandoff, fake, handoff, liveJson, making, say, slideHtml, tick } from "./fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-orch-"));
// The keys of the cache are Fireworks' own; with Claude there is one.
vi.stubEnv("MODEL_PROVIDER", "fireworks");
vi.mock("../../lib/model", () => import("./fake-model"));
const PICTURE = "data:image/webp;base64,AAAA";
vi.mock("../../lib/picture", () => ({ readPicture: async (id?: string) => (id === "pic_there" ? PICTURE : null) }));

const { db, answers, events, nodes, sessions } = await import("../../lib/db");
const { seedCourse } = await import("./seed");
const { savePack } = await import("../../lib/ingest/pack");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { promoteAnswer, repairNode, shapesUnder, startAsk } = await import("../../lib/orchestrator");
const askRoute = (await import("../../app/api/sessions/[id]/ask/route")).POST;

let sessionId = "";
let trunk: TreeNode[] = [];
const p2 = async () => (await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1))[0].p2;
const view = () => lib.sessionView(sessionId);
const branches = async () => (await view()).nodes.filter((n) => n.kind === "branch");

const ask = (over: Partial<AskEvent> = {}): AskEvent => ({
  nodeId: trunk[2].id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Why?", source: "popover", ...over,
});
async function run(over: Partial<AskEvent> = {}, onEvent?: (e: AskStreamEvent) => void) {
  const seen: AskStreamEvent[] = [];
  const { eventId, finished } = await startAsk(sessionId, ask(over), (e) => { seen.push(e); onEvent?.(e); });
  await finished;
  return { seen, types: seen.map((e) => e.type), eventId };
}
const silent = () => vi.spyOn(console, "error").mockImplementation(() => {});

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.restoreAllMocks();
  fake.reset();
  sessionId = (await lib.createSession("bio")).id;
  await lib.warmedUp(sessionId);
  trunk = (await view()).nodes;
  fake.calls = [];
  fake.peak = 0;
  fake.script.slide_builder = buildFromHandoff;
  fake.script.live = () => liveJson([say("Because water follows the solute.")]);
});

describe("sessions", () => {
  it("starts with one trunk node per slide and warms the cache with the exact system prompt", async () => {
    const s = await lib.createSession("bio");
    expect(s.nodes.map((n) => n.label)).toEqual(["1", "2", "3", "4", "5"]);
    expect(s.nodes[0].html).toContain("<h1>What every cell has</h1>");
    expect(s).toMatchObject({ packVersion: 1, updateAvailable: false, courseTitle: biology.title });
    await lib.warmedUp(s.id);
    const warmups = fake.of("warmup").map((c) => c.affinityKey);
    expect(warmups).toHaveLength(8);
    expect(new Set(warmups).size).toBe(4);
    await (await startAsk(s.id, ask({ nodeId: s.nodes[0].id }), () => {})).finished;
    expect(fake.of("live")[0].system).toBe(fake.of("warmup")[0].system);
    expect(fake.of("live")[0].affinityKey).toBe(`bio:${s.id}`);
  });

  it("keeps the cache key that answers fastest, for every call, and the first one when none can be timed", async () => {
    const slow = [300, 200, 90, 400];
    fake.totalMs = (o) => slow[Number(o.affinityKey.split(":")[2] ?? 0)];
    const s = await lib.createSession("bio");
    await lib.warmedUp(s.id);
    fake.script.live = () => liveJson([making("A")]);
    await (await startAsk(s.id, ask({ nodeId: s.nodes[0].id }), () => {})).finished;
    for (const role of ["live", "slide_builder"] as const) expect(fake.of(role).at(-1)!.affinityKey).toBe(`bio:${s.id}:2`);

    silent();
    fake.script.warmup = () => new Error("down");
    const cold = await lib.createSession("bio");
    await lib.warmedUp(cold.id);
    expect(lib.affinityKey(await lib.getSession(cold.id))).toBe(`bio:${cold.id}`);
  });

  it("uses the first key that answers while the others are still being tried, and the fastest once they are", async () => {
    const goOn = Promise.withResolvers<void>();
    // Key 1 answers at once, the others and its own second call only later. Key 3 turns out to be the fastest.
    fake.script.warmup = async (o) => {
      const again = fake.of("warmup").filter((c) => c.affinityKey === o.affinityKey).length > 1;
      if (again || !o.affinityKey.endsWith(":1")) await goOn.promise;
      return "";
    };
    fake.totalMs = (o) => (o.affinityKey.endsWith(":3") ? 50 : 100);
    const s = await lib.createSession("bio");
    await vi.waitFor(async () => expect(lib.affinityKey(await lib.getSession(s.id))).toBe(`bio:${s.id}:1`));
    goOn.resolve();
    await lib.warmedUp(s.id);
    expect(lib.affinityKey(await lib.getSession(s.id))).toBe(`bio:${s.id}:3`);
  });

  it("warms up again only when a session is opened after a long time", async () => {
    const before = fake.of("warmup").length;
    await view();
    await view();
    expect(fake.of("warmup")).toHaveLength(before);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60_000);
    await view();
    await view();
    await lib.warmedUp(sessionId);
    expect(fake.of("warmup")).toHaveLength(before + 8);
  });

  it("moves a course and its open sessions to today's kit without calling that new slides", async () => {
    await seedCourse("old", biology, "(templates from before)");
    const s = await lib.createSession("old");
    expect(s).toMatchObject({ packVersion: 2, updateAvailable: false });
    expect(await lib.systemFor(await lib.getSession(s.id))).not.toContain("(templates from before)");
    // Opened before the kit changed.
    await db.update(sessions).set({ packVersion: 1 }).where(eq(sessions.id, s.id));
    expect(await lib.sessionView(s.id)).toMatchObject({ packVersion: 2, updateAvailable: false });
    expect((await lib.createSession("old")).packVersion).toBe(2); // once is enough
    await lib.warmedUp(s.id);
  });

  it("says on every stream that it's still there while there is nothing to tell, and stops when the work or the listener is gone", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const work = Promise.withResolvers<void>();
      const res = lib.eventStream((send) => { send({ type: "accepted" }); return work.promise; });
      vi.advanceTimersByTime(2 * lib.BEAT_MS);
      work.resolve();
      expect(await res.text()).toBe(`event: accepted\ndata: {"type":"accepted"}\n\n${": still here\n\n".repeat(2)}`);
      expect(vi.getTimerCount()).toBe(0);
      const left = lib.eventStream(() => new Promise<void>(() => {}));
      expect(vi.getTimerCount()).toBe(1);
      await left.body!.cancel();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers slides that were added, and leaves the choice to the student", async () => {
    const pack = await seedCourse("grown", biology, SLIDE_TEMPLATES_MD);
    const s = await lib.createSession("grown");
    await lib.warmedUp(s.id);
    await savePack("grown", { ...pack.json, records: [...pack.json.records, { ...pack.json.records[0], order: 6 }] });
    expect(await lib.sessionView(s.id)).toMatchObject({ packVersion: 1, updateAvailable: true });
    expect(await lib.refreshSession(s.id)).toMatchObject({ packVersion: 2, updateAvailable: false });
    await lib.warmedUp(s.id);
  });

  it("gives back every question, oldest first, also one that only built slides", async () => {
    expect((await view()).asks).toEqual([]);
    const one = await run({ preset: "quiz", question: null });
    const two = await run({ nodeId: trunk[0].id, question: "And this?", source: "chat", selection: { kind: "text", bbox: null, text: "cytoplasm" } });
    const asks = [
      { eventId: one.eventId, nodeId: trunk[2].id, source: "popover", preset: "quiz", question: null, selection: { kind: "slide", bbox: null, text: "" } },
      { eventId: two.eventId, nodeId: trunk[0].id, source: "chat", preset: null, question: "And this?", selection: { kind: "text", bbox: null, text: "cytoplasm" } },
    ].map((a) => ({ ...a, createdAt: expect.any(Number) }));
    expect((await view()).asks).toEqual(asks);
    expect((await lib.refreshSession(sessionId)).asks).toEqual(asks);
    expect((await lib.createSession("bio")).asks).toEqual([]);
  });

  it("allows ten questions a minute", async () => {
    const got: boolean[] = [];
    for (let i = 0; i < 12; i++) got.push(await lib.takeAskSlot("rate", 1000 + i));
    expect(got.filter(Boolean)).toHaveLength(10);
    expect(await lib.takeAskSlot("rate", 61_001)).toBe(true);
    expect(await lib.takeAskSlot("other", 1000)).toBe(true);
  });

  it("counts two questions at once one after the other, so ten a minute holds across servers", async () => {
    const got = await Promise.all(Array.from({ length: 14 }, () => lib.takeAskSlot("rate-at-once", 5000)));
    expect(got.filter(Boolean)).toHaveLength(10);
  });

  it("answers unknown ids with a 404 and an unready course with a 409", async () => {
    expect((await lib.respond(() => lib.sessionView("nope"))).status).toBe(404);
    expect((await lib.respond(() => lib.createSession("nope"))).status).toBe(404);
    await expect(startAsk(sessionId, ask({ nodeId: "nope" }), () => {})).rejects.toThrow(lib.HttpError);
  });
});

describe("one question", () => {
  it("is one call and its comparison with the course, and streams in the order the page expects", async () => {
    fake.script.live = () => liveJson([say("First this."), say("Then that."), making("A")]);
    const { seen, types, eventId } = await run();
    expect(types).toEqual([
      // The slide starts while the steps after the first are still being compared (docs/design/answers.md).
      "accepted", "lesson.started", "lesson.step", "answer.started", "answer.delta", "slide.started", "lesson.step", "answer.delta",
      "lesson.step", "answer.delta", "lesson.ready", "answer.done", "slide.ready", "done",
    ]);
    expect(fake.calls.map((c) => c.role).sort()).toEqual(["live", "router", "router", "slide_builder"]);

    // The steps are a lesson of their own beside the slide's, and the transcript says the same.
    const [aside] = (await view()).lessons!;
    const made = (await branches())[0];
    expect(aside).toMatchObject({ nodeId: trunk[2].id, aside: { eventId, after: null }, version: 1, status: "ready" });
    expect(aside.steps.map((x) => x.id)).toEqual([1, 2, 3].map((n) => `${aside.id}.${n}`));
    expect(aside.steps[2].act).toEqual({ type: "make", nodeId: made.id });
    expect(seen.findLast((e) => e.type === "lesson.ready")).toEqual({ type: "lesson.ready", lesson: aside });
    const text = "First this.\n\nThen that.\n\nI'll make A.";
    expect(seen.flatMap((e) => (e.type === "answer.delta" ? [e.text] : [])).join("")).toBe(text);
    expect((await view()).nodes[2].answers).toMatchObject([{ text, status: "ready", eventId, question: "Why?" }]);
    expect(made).toMatchObject({
      label: "3.a", title: "A", status: "ready", parentId: trunk[2].id, template: "concept_bullets", summary: "A in one line.",
      html: '<section class="concept_bullets" data-slide><h1>A</h1><p>Body of A.</p>\n</section>',
    });
    expect((await db.select().from(events).where(eq(events.id, eventId)).limit(1))[0]!.timings).toMatchObject({ repairs: 0, fallbacks: 0, slideReadyMs: [expect.any(Number)] });
  });

  it("shows a step and starts a slide while the reply is still being written", async () => {
    fake.script.live = () => liveJson([say("One."), making("A"), say("Two.")]);
    const open: string[] = [];
    let writing = true;
    const reply = fake.script.live;
    fake.script.live = (o, nth) => { const { onDelta } = o; let got = ""; o.onDelta = (t) => { got += t; writing = !got.includes("Two."); onDelta?.(t); }; return reply(o, nth); };
    await run({}, (e) => { if (writing) open.push(e.type); });
    expect(open.slice(0, 3)).toEqual(["accepted", "lesson.started", "lesson.step"]);
    expect(open).toContain("slide.started");
  });

  it("makes three slides at most, side by side, and keeps the sentence of one too many", async () => {
    fake.script.live = () => liveJson(["A", "B", "C", "D"].map((t) => making(t)));
    // Each call stays open until all three are, however busy the machine is.
    fake.script.slide_builder = async (o) => { for (let i = 0; i < 200 && fake.peak < 3; i++) await tick(10); return buildFromHandoff(o); };
    await run();
    expect(fake.peak).toBeGreaterThanOrEqual(3);
    expect((await branches()).map((n) => [n.label, n.title, n.status])).toEqual([["3.a", "A", "ready"], ["3.b", "B", "ready"], ["3.c", "C", "ready"]]);
    expect(JSON.parse(JSON.stringify(fake.of("slide_builder").map((c) => handoff(c).siblingTitles)))).toEqual([[], ["A"], ["A", "B"]]);
    const steps = (await view()).lessons![0].steps;
    expect(steps[3]).toMatchObject({ say: "I'll make D." });
    expect(steps[3]).not.toHaveProperty("act");
  });

  it("goes on when one slide fails", async () => {
    silent();
    fake.script.live = () => liveJson([say("This."), making("A"), making("B")]);
    fake.script.slide_builder = (o) => (handoff(o).title === "A" ? new Error("timed out") : buildFromHandoff(o));
    const { types } = await run();
    expect(types.filter((t) => t === "slide.failed")).toHaveLength(1);
    expect(types.at(-1)).toBe("done");
    expect((await branches()).map((n) => n.status)).toEqual(["failed", "ready"]);
    expect(await p2()).not.toContain("Slide 3.a");
  });

  it("keeps the steps of an answer that stops partway, and says so", async () => {
    silent();
    fake.script.live = () => ({ text: liveJson([say("Because."), say("And so.")]).slice(0, 190), status: "truncated" });
    const { seen, types } = await run();
    const [aside] = (await view()).lessons!;
    expect(aside).toMatchObject({ status: "failed", steps: [{ say: "Because." }] });
    expect(seen.find((e) => e.type === "lesson.failed")).toEqual({ type: "lesson.failed", nodeId: trunk[2].id, lessonId: aside.id });
    expect(seen.find((e) => e.type === "answer.done")).toMatchObject({ answer: { status: "failed", text: "Because." } });
    expect(types).not.toContain("error");
    expect(await p2()).toBe("");
  });

  it("says only that it didn't work when nothing came", async () => {
    silent();
    for (const reply of ["Sorry.", new Error("503")]) {
      fake.script.live = () => reply;
      expect((await run()).types).toEqual(["accepted", "error", "done"]);
    }
    expect((await view()).lessons).toEqual([]);
    expect((await view()).nodes[2].answers).toEqual([]);
  });

  it("finishes and saves when the student has left", async () => {
    fake.script.live = () => liveJson([say("This."), making("A")]);
    await (await startAsk(sessionId, ask(), (e) => { if (e.type !== "accepted") throw new TypeError("stream closed"); })).finished;
    expect(await branches()).toMatchObject([{ status: "ready" }]);
    expect((await view()).nodes[2].answers).toMatchObject([{ status: "ready" }]);
    expect((await view()).lessons).toMatchObject([{ status: "ready" }]);
  });

  it("goes to a slide that is there, and nowhere else", async () => {
    const go = (slide: string) => say("It's over there.", { act: { type: "go", slide } });
    fake.script.live = () => liveJson([go("Slide 2"), go("9"), go("3")]);
    await run();
    expect((await view()).lessons![0].steps.map((x) => x.act)).toEqual([{ type: "go", nodeId: trunk[1].id, stepId: null }, undefined, undefined]);
  });

  it("is told how it was asked, and that the companion was cut short", async () => {
    await run({ source: "voice", cut: true });
    await run({ source: "drop", question: null, selection: { kind: "text", bbox: null, text: "Cell" } });
    const [voice, drop] = fake.of("live").map(handoff);
    expect(voice).toMatchObject({ student: expect.stringContaining("out loud"), interrupted: true, question: "Why?" });
    expect(drop).toMatchObject({ student: expect.stringContaining("said nothing"), selection: { text: "Cell" } });
    expect(drop).not.toHaveProperty("question");
    // Nothing was asked yet, so there is nothing to remember.
    expect((await p2()).trim().split("\n")).toHaveLength(1);
  });
});

describe("a question in place of another", () => {
  const replacing = async (replaces: string, over: Partial<AskEvent> = {}) => run({ question: "Why does it swell?", replaces, ...over });

  it("takes the first one back, as if it had never been asked", async () => {
    await run({ question: "Earlier." });
    const before = await p2();
    fake.script.live = () => liveJson([say("Half a thought."), making("A")]);
    const first = await run({ question: "Why does" });
    const made = (await branches())[0].id;
    expect(await p2()).not.toBe(before);
    await db.update(nodes).set({ status: "failed" }).where(eq(nodes.id, made));
    fake.script.live = () => liveJson([say("It takes in water.")]);
    const second = await replacing(first.eventId);
    expect((await view()).asks.map((a) => a.question)).toEqual(["Earlier.", "Why does it swell?"]);
    expect((await view()).nodes[2].answers.map((a) => a.eventId)).not.toContain(first.eventId);
    expect((await view()).lessons!.map((l) => l.aside!.eventId)).toEqual([expect.any(String), second.eventId]);
    expect(await branches()).toEqual([]);
    expect(await p2()).not.toContain("Half a thought");
    expect((await p2()).startsWith(before)).toBe(true);
    expect(fake.of("live").at(-1)!.system).not.toContain("Half a thought");
  });

  it("stops one that is still being answered: nothing of it is sent or saved any more", async () => {
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    fake.script.live = (o) => (o.user.includes("swell") ? liveJson([say("It takes in water.")]) : held.then(() => liveJson([say("Too late."), making("A")])));
    const seen: AskStreamEvent[] = [];
    const first = await startAsk(sessionId, ask({ question: "Why does" }), (e) => seen.push(e));
    await tick();
    await replacing(first.eventId);
    expect(fake.of("live")[0].signal!.aborted).toBe(true);
    release();
    await first.finished;
    expect(seen.map((e) => e.type)).toEqual(["accepted", "done"]);
    expect((await view()).lessons).toHaveLength(1);
    expect(await branches()).toEqual([]);
    expect(await p2()).not.toContain("Too late");
  });

  it("keeps a slide that is finished, and can't take back anything of another session", async () => {
    fake.script.live = () => liveJson([making("A")]);
    const first = await run();
    await replacing(first.eventId);
    expect((await branches()).filter((n) => n.title === "A")).toHaveLength(2); // the first one, and its own
    const other = await lib.createSession("bio");
    await (await startAsk(other.id, ask({ nodeId: other.nodes[0].id, replaces: (await view()).asks[0].eventId }), () => {})).finished;
    expect((await view()).asks).toHaveLength(1);
    await lib.warmedUp(other.id);
  });

  it("doesn't count as one more question", async () => {
    const post = (body: AskEvent) => askRoute(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: sessionId }) });
    let last = "";
    for (let i = 0; i < 12; i++) {
      const res = await post(ask(last ? { replaces: last } : {}));
      expect(res.status).toBe(200);
      last = (await res.text()).match(/"eventId":"(e_\w+)"/)![1];
    }
    expect((await view()).asks).toHaveLength(1);
  });
});

describe("a button without typed words", () => {
  const presets = Object.entries(PRESET_OUTPUT) as [Preset, PresetOutput][];

  it.each(presets)("%s makes what its icon promises, with one call that writes", async (preset, output) => {
    const { seen, types } = await run({ preset, question: null });
    expect(fake.calls.filter((c) => c.role !== "router")).toHaveLength(1);
    const { steps } = (await view()).lessons![0];
    if (output.kind === "text") {
      expect(handoff(fake.of("live")[0])).toMatchObject({ slide: "Slide 3", student: "pressed a button", wants: expect.stringMatching(/^The student wants/) });
      expect(types).not.toContain("slide.started");
      return;
    }
    // The slide starts at once, and one step says so.
    expect(types.slice(0, 5)).toEqual(["accepted", "slide.started", "lesson.started", "lesson.step", "answer.started"]);
    expect(handoff(fake.of("slide_builder")[0])).toMatchObject({ parent: "Slide 3", brief: expect.stringMatching(/^The student wants/) });
    expect(seen.find((e) => e.type === "slide.started")?.node.template).toBe(output.template);
    expect(steps).toMatchObject([{ act: { type: "make", nodeId: (await branches())[0].id }, pace: "press" }]);
    expect((await p2()).trim().split("\n")).toHaveLength(1); // the slide's own line
  });

  it("gives the slide the title its builder wrote", async () => {
    const { seen } = await run({ preset: "visual", question: null });
    expect(handoff(fake.calls[0])).not.toHaveProperty("title");
    expect(seen.find((e) => e.type === "slide.started")?.node.title).toBe(`Show me visually: ${trunk[2].title}`);
    expect(seen.find((e) => e.type === "slide.ready")?.node.title).toBe("A title of its own");
    expect((await branches())[0]).toMatchObject({ title: "A title of its own", status: "ready" });
    expect(await p2()).toContain('- Slide 3.a "A title of its own": A title of its own in one line.');
  });

  it("asks for a title when the builder wrote none", async () => {
    fake.script.slide_builder = () => '<section data-slide class="concept_diagram"><p>Water moves.</p></section>';
    fake.script.repair = () => slideHtml("Water moves in");
    await run({ preset: "visual", question: null });
    expect(fake.of("repair")[0].user).toContain("no heading");
    expect((await branches())[0]).toMatchObject({ title: "Water moves in", repairs: 1, fallback: false });
  });

  it("never shows the student the instruction behind the button", async () => {
    silent();
    fake.script.slide_builder = fake.script.repair = () => "Sorry.";
    const { types } = await run({ preset: "example", question: null });
    expect(types).toContain("slide.failed");
    expect((await branches())[0]).toMatchObject({ status: "failed", html: "" });
    fake.script.slide_builder = buildFromHandoff;
    const node = await repairNode((await branches())[0].id, { reason: "retry", issues: [] });
    expect(handoff(fake.of("slide_builder")[1])).not.toHaveProperty("title");
    expect(node).toMatchObject({ status: "ready", title: "A title of its own" });
  });

  it("leaves the choice to the model when the student typed something too", async () => {
    await run({ preset: "visual", question: "But only the left half" });
    expect(handoff(fake.of("live")[0])).toMatchObject({ wants: expect.stringMatching(/^The student wants to see it/), question: "But only the left half" });
    expect(fake.of("slide_builder")).toHaveLength(0);
  });
});

describe("labels", () => {
  it("go on from earlier questions, and never repeat when two run at once", async () => {
    fake.script.live = (o) => {
      const t = handoff(o).question === "first" ? "F" : "S";
      return { text: liveJson([making(`${t}1`), making(`${t}2`)]), chunk: 11 };
    };
    await Promise.all([run({ question: "first" }), run({ question: "second" })]);
    expect((await branches()).map((n) => n.label)).toEqual(["3.a", "3.b", "3.c", "3.d"]);
    expect(new Set((await branches()).map((n) => n.title))).toEqual(new Set(["F1", "F2", "S1", "S2"]));
    await run({ question: "third" });
    expect((await branches()).at(-1)!.label).toBe("3.f");
    const { id } = (await branches())[1];
    await run({ nodeId: id });
    expect((await branches()).filter((n) => n.parentId === id).map((n) => n.label)).toEqual(["3.b.1", "3.b.2"]);
  });
});

describe("the session path", () => {
  it("is one snapshot for all calls of a question, and only grows", async () => {
    fake.script.live = () => liveJson([say("Because."), making("A"), making("B")]);
    await run();
    expect(new Set(fake.calls.map((c) => c.system)).size).toBe(1);
    const before = fake.calls[0].system, path1 = await p2();
    expect(path1.trim().split("\n")).toHaveLength(3);
    expect(path1).toContain('- Slide 3.a "A": A in one line. (student asked "Why?")\n');
    expect(path1).toContain("- On slide 3 the student asked \"Why?\". Answered: Because. I'll make A. I'll make B.\n");
    fake.calls = [];
    await run({ question: "And then?" });
    expect(fake.calls[0].system).toBe(before + path1);
    expect((await p2()).startsWith(path1)).toBe(true);
  });

  it("never carries generated HTML into a prompt, except the slide being repaired", async () => {
    fake.script.live = () => liveJson([making("A")]);
    await run();
    const child = (await branches())[0];
    await run({ nodeId: child.id, question: "What is this?" });
    for (const c of fake.calls) expect(c.system + c.user).not.toContain("Body of A.</p>");
    expect(fake.of("live")[1].user).toContain("Body of A.");
  });
});

describe("what the student selected", () => {
  it("is read from the shapes under the box, not from what the client sent", async () => {
    await run({ selection: { kind: "region", bbox: [0.1, 0.3, 0.2, 0.4], text: "made up" } });
    const sent = fake.of("live")[0].user;
    expect(sent).toContain("Osmosis is the diffusion of water");
    expect(sent).not.toContain("made up");
    expect(sent).not.toContain("Hypotonic");
    expect((await view()).nodes[2].answers[0].selection.text).toMatch(/^Osmosis is the diffusion/);
  });

  it("says what is there when the spot has no words", async () => {
    await run({ nodeId: trunk[3].id, selection: { kind: "region", bbox: [0.1, 0.5, 0.3, 0.8], text: "" } });
    expect(fake.of("live")[0].user).toContain("(a part without words: image)");
  });

  it("finds shapes for a tap, a partial box and a box around everything", () => {
    const shapes = biology.slides[2].shapes;
    const hit = (b: [number, number, number, number]) => shapesUnder(shapes, b).map((s) => s.kind);
    expect(hit([0.6, 0.5, 0.6, 0.5])).toEqual(["table"]);
    expect(hit([0.3, 0.3, 0.7, 0.8])).toEqual(["text", "table"]);
    expect(hit([0.05, 0.17, 0.48, 0.3])).toEqual(["text"]);
    expect(hit([0, 0, 1, 1])).toEqual(["title", "text", "table"]);
    expect(hit([0.4, 0.95, 0.6, 0.99])).toEqual([]);
    expect(hit([0.95, 0.85, 0.52, 0.22])).toEqual(["table"]);
  });

  // Measured on a real uploaded slide: one drawing with a description, its labels as shapes of their own, a line of text below.
  const real = ([
    ["title", "Title", [0.05, 0.103, 0.829, 0.215]], ["image", "What the whole drawing shows", [0.05, 0.267, 0.95, 0.789]],
    ["text", "front", [0.056, 0.371, 0.081, 0.391]], ["text", "back", [0.13, 0.371, 0.15, 0.391]],
    ["text", "wrist L", [0.056, 0.451, 0.091, 0.471]], ["text", "wrist R", [0.13, 0.451, 0.165, 0.471]],
    ["text", "action expert", [0.54, 0.536, 0.637, 0.564]], ["text", "300M", [0.541, 0.57, 0.564, 0.592]],
    ["text", "The line below", [0.092, 0.837, 0.921, 0.904]],
  ] as const).map(([kind, text, bbox], i) => ({ id: `s${i}`, kind, text, bbox: [...bbox] as [number, number, number, number] }));
  const card = [
    { id: "c", kind: "other" as const, text: "Everything on the card", bbox: [0.1, 0.3, 0.5, 0.8] as [number, number, number, number] },
    { id: "p1", kind: "text" as const, text: "First paragraph", bbox: [0.12, 0.32, 0.48, 0.54] as [number, number, number, number] },
    { id: "p2", kind: "text" as const, text: "Second paragraph", bbox: [0.12, 0.56, 0.48, 0.78] as [number, number, number, number] },
  ];
  const texts = (shapes: typeof real | typeof card, b: [number, number, number, number]) => shapesUnder(shapes, b).map((s) => s.text);

  it.each<[string, typeof real | typeof card, [number, number, number, number], string[]]>([
    ["a tap on a label in a drawing", real, [0.54, 0.5356, 0.6375, 0.5644], ["action expert"]],
    ["a box around several labels", real, [0.05, 0.36, 0.17, 0.48], ["front", "back", "wrist L", "wrist R"]],
    ["a part of the drawing without words", real, [0.2, 0.68, 0.35, 0.77], ["What the whole drawing shows"]],
    ["a tap on the drawing itself", real, [0.05, 0.267, 0.95, 0.789], ["What the whole drawing shows", "front", "back", "wrist L", "wrist R", "action expert", "300M"]],
    ["a tap on the line below it", real, [0.092, 0.837, 0.921, 0.904], ["The line below"]],
    ["a tap on a paragraph that fills a third of its card", card, [0.12, 0.32, 0.48, 0.54], ["First paragraph"]],
    ["a tap on the card", card, [0.1, 0.3, 0.5, 0.8], ["Everything on the card", "First paragraph", "Second paragraph"]],
    ["a box over the end of one paragraph and the start of the next", card, [0.2, 0.48, 0.45, 0.62], ["First paragraph", "Second paragraph"]],
  ])("is what was pointed at, not what surrounds it: %s", (_, shapes, box, want) => {
    expect(texts(shapes, box)).toEqual(want);
  });
});

describe("repair", () => {
  const broken = (o: Parameters<typeof buildFromHandoff>[0]) => buildFromHandoff(o).replace("</section>", "<iframe></iframe></section>");
  const one = () => { fake.script.live = () => liveJson([making("A")]); };
  const layout: RepairRequest = { reason: "check", issues: [{ kind: "layout", message: "Text runs off the canvas" }] };
  const crash: RepairRequest = { reason: "check", issues: [{ kind: "error", message: "x is not defined" }] };

  it("repairs a slide that fails the check, once", async () => {
    one();
    fake.script.slide_builder = broken;
    fake.script.repair = () => slideHtml("A", "Fixed.");
    const { eventId } = await run();
    expect(await branches()).toMatchObject([{ status: "ready", repairs: 1, fallback: false, summary: "Fixed." }]);
    expect(fake.of("repair")[0].user).toMatch(/<iframe>, which isn't allowed[\s\S]*<iframe><\/iframe>/);
    expect((await db.select().from(events).where(eq(events.id, eventId)).limit(1))[0]!.timings).toMatchObject({ repairs: 1, fallbacks: 0 });
  });

  it("tells the repair that a slide was cut off", async () => {
    one();
    fake.script.slide_builder = (o) => ({ text: buildFromHandoff(o).slice(0, 80), status: "truncated" });
    fake.script.repair = () => slideHtml("A");
    await run();
    expect(fake.of("repair")[0].user).toContain("cut off before its end");
  });

  it.each([
    ["is wrong again", () => slideHtml("A", "s", "<iframe></iframe>")],
    ["fails as a call", () => new Error("503")],
  ])("uses the plain slide when the repair %s", async (_name, repair) => {
    silent();
    one();
    fake.script.slide_builder = broken;
    fake.script.repair = repair;
    await run();
    expect(fake.of("repair")).toHaveLength(1);
    expect(await branches()).toMatchObject([{ status: "ready", fallback: true, repairs: 1 }]);
    expect((await branches())[0].html).toContain("<h1>A</h1>");
    expect((await branches())[0].html).not.toContain("iframe");
  });

  it("tells a broken game instead of playing it, and a retry makes the game again", async () => {
    silent();
    const game = (reason: string) => `<section data-slide class="game_sort" lang="en"><h1>A</h1><p class="lead">Put each card in its group.</p><div class="body">
      <h3>In</h3><ul><li><b>Oxygen</b><p>${reason}</p></li><li><b>Water</b><p>Nothing pushes it.</p></li></ul>
      <h3>Out</h3><ul><li><b>Sodium</b><p>A pump takes it out.</p></li><li><b>Waste</b><p>There is more of it inside.</p></li></ul></div>
      <p class="source">From slide 3</p><!-- summary: Four cards to sort. --></section>`;
    fake.script.live = () => liveJson([making("A", { format: "sort", material: "Four things, two groups." })]);
    fake.script.slide_builder = fake.script.repair = () => game("");
    await run();
    const { id } = (await branches())[0];
    expect((await branches())[0]).toMatchObject({ status: "ready", fallback: true, template: "concept_bullets" });
    expect((await branches())[0].summary).not.toContain("cards");
    fake.script.slide_builder = () => game("There is less of it inside.");
    expect(await repairNode(id, { reason: "retry", issues: [] })).toMatchObject({ status: "ready", fallback: false, template: "game_sort", summary: "Four cards to sort." });
  });

  it("repairs once for the browser's check, then accepts layout issues and replaces errors", async () => {
    one();
    fake.script.repair = () => slideHtml("A", "Shorter.");
    await run();
    const id = (await branches())[0].id;
    const [first, same] = await Promise.all([repairNode(id, layout), repairNode(id, layout)]);
    expect(first).toMatchObject({ repairs: 1, summary: "Shorter.", fallback: false });
    expect(same).toEqual(first);
    expect(fake.of("repair")).toHaveLength(1);
    expect(await repairNode(id, layout)).toMatchObject({ summary: "Shorter.", fallback: false });
    expect(await repairNode(id, crash)).toMatchObject({ status: "ready", fallback: true });
    expect(await repairNode(id, crash)).toMatchObject({ fallback: true });
    expect(fake.of("repair")).toHaveLength(1);
  });

  it("builds a failed slide again from what was saved", async () => {
    silent();
    fake.script.live = () => liveJson([making("A"), making("B")]);
    fake.script.slide_builder = (o, n) => (n === 1 ? new Error("timed out") : buildFromHandoff(o));
    await run({ question: "How?" });
    const failed = (await branches())[1];
    expect(failed).toMatchObject({ status: "failed", title: "B" });
    const path = await p2();
    expect(await repairNode(failed.id, { reason: "retry", issues: [] })).toMatchObject({ status: "ready", label: "3.b", error: null });
    expect(handoff(fake.of("slide_builder")[2])).toMatchObject({
      title: "B", template: "concept_bullets", brief: "About B.", studentQuestion: "How?", siblingTitles: ["A"],
    });
    expect((await p2()).startsWith(path)).toBe(true);
    expect((await p2()).slice(path.length)).toContain("Slide 3.b");
  });

  it("refuses trunk slides", async () => {
    await expect(repairNode(trunk[0].id, layout)).rejects.toMatchObject({ status: 400 });
  });
});

describe("making an answer into a slide", () => {
  it("takes one builder call, and gives the same slide every time", async () => {
    await run();
    const answer = (await view()).nodes[2].answers[0];
    fake.script.slide_builder = async () => {
      await tick(10);
      return '<section data-slide class="comparison"><h1>Its own title</h1><!-- summary: In short. --></section>';
    };
    const [one, two] = await Promise.all([promoteAnswer(answer.id), promoteAnswer(answer.id)]);
    const three = await promoteAnswer(answer.id);
    expect(one).toMatchObject({ label: "3.a", title: "Its own title", status: "ready", template: "comparison", parentId: trunk[2].id });
    expect(two).toEqual(one);
    expect(three).toEqual(one);
    expect(fake.of("slide_builder")).toHaveLength(1);
    expect(handoff(fake.of("slide_builder")[0]).brief).toContain("Because water follows the solute.");
    expect((await view()).nodes[2].answers[0].promotedNodeId).toBe(one.id);
  });

  it("tries again after a failure, in the same place", async () => {
    silent();
    await run();
    const { id } = (await view()).nodes[2].answers[0];
    fake.script.slide_builder = (_o, n) => (n === 0 ? new Error("503") : slideHtml("Mine").replace("<section", '<section class="concept_bullets"'));
    expect(await promoteAnswer(id)).toMatchObject({ status: "failed", label: "3.a" });
    expect(await promoteAnswer(id)).toMatchObject({ status: "ready", label: "3.a", title: "Mine" });
    expect(await branches()).toHaveLength(1);
  });
});

describe("work that was cut off", () => {
  it("is marked failed once nothing has been written for a while, so it can be retried; work going on elsewhere is left alone", async () => {
    const branch = await lib.addBranch({ sessionId, parent: await lib.getNode(trunk[0].id), title: "T", brief: "B", template: "comparison", eventId: null });
    await db.insert(answers).values({
      id: "a_stuck", sessionId, nodeId: trunk[0].id, eventId: "e", source: "chat", selection: ask().selection, status: "streaming", createdAt: 1,
    });
    // The next look (a minute on): the answer was cut off long ago, the slide is still being made (on this server or another).
    (globalThis as unknown as { __learneaseSessions: { swept: number } }).__learneaseSessions.swept = 0;
    await lib.failStale();
    expect((await lib.getNode(branch.id)).status).toBe("pending");
    expect((await db.select().from(answers).where(eq(answers.id, "a_stuck")))[0].status).toBe("failed");
    // Its server stopped: nothing has written the slide for longer than any request may run. Another server looks.
    await db.update(nodes).set({ updatedAt: Date.now() - lib.STALE_MS - 1 }).where(eq(nodes.id, branch.id));
    delete (globalThis as Record<string, unknown>).__learneaseSessions;
    vi.resetModules();
    const fresh = await import("../../lib/sessions");
    const seen = await fresh.sessionView(sessionId);
    expect(seen.nodes.find((n) => n.id === branch.id)?.status).toBe("failed");
    expect(seen.nodes[0].answers).toMatchObject([{ status: "failed" }]);
    expect(await repairNode(branch.id, { reason: "retry", issues: [] })).toMatchObject({ status: "ready" });
    expect((await db.select().from(nodes).where(eq(nodes.id, branch.id)).limit(1))[0]!.error).toBeNull();
  });
});

describe("a drawing", () => {
  const strokes: [number, number][][] = [[[0.1, 0.1], [0.2, 0.2]]];
  const drawing = (picture?: string) => ({ kind: "drawing" as const, bbox: [0.1, 0.1, 0.2, 0.2] as [number, number, number, number], text: "cytoplasm", strokes, picture });

  it("shows its picture to whoever answers and to whoever builds, and says what it is", async () => {
    fake.script.live = () => liveJson([making("One")]);
    await run({ selection: drawing("pic_there") });
    for (const role of ["live", "slide_builder"] as const) {
      expect(fake.of(role)[0].picture, role).toBe(PICTURE);
      expect(fake.of(role)[0].user, role).toContain("drew on it with a pen");
    }
    expect((await view()).asks[0].selection).toMatchObject({ kind: "drawing", strokes, text: "cytoplasm" });
  });

  it("isn't shown to a repair, which is about the new slide", async () => {
    let first = true;
    fake.script.slide_builder = (o) => { const bad = first; first = false; return bad ? slideHtml("X", "x", '<img src="http://a.b/c.png">') : buildFromHandoff(o); };
    fake.script.repair = () => slideHtml("Show me visually");
    await run({ selection: drawing("pic_there"), preset: "visual", question: null });
    expect(fake.of("repair").map((c) => c.picture)).toEqual([null]);
  });

  it("is seen again when its slide is made a second time", async () => {
    fake.script.slide_builder = () => new Error("down");
    silent();
    await run({ selection: drawing("pic_there"), preset: "visual", question: null });
    fake.script.slide_builder = buildFromHandoff;
    await repairNode((await branches())[0].id, { reason: "retry", issues: [] });
    expect(fake.of("slide_builder").at(-1)).toMatchObject({ picture: PICTURE, user: expect.stringContaining("drew on it with a pen") });
  });

  it("goes ahead on words alone when the picture is missing, without promising one", async () => {
    for (const picture of [undefined, "pic_gone"]) await run({ selection: drawing(picture) });
    for (const c of fake.calls) {
      expect(c.picture).toBeNull();
      expect(c.user).not.toContain("magenta");
    }
    expect(fake.of("live")).toHaveLength(2);
  });
});
