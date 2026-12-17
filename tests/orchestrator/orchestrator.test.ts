import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PRESET_OUTPUT, type PresetOutput } from "../../lib/interactions";
import type { AskEvent, AskStreamEvent, Preset, RepairRequest, TreeNode } from "../../lib/types";
import { biology } from "./courses";
import {
  answerAction, buildFromHandoff, fake, handoff, planJson, slideHtml, slidePlan, slidesAction, tick,
} from "./fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-orch-"));
vi.mock("../../lib/fireworks", () => import("./fake-model"));
const PICTURE = "data:image/webp;base64,AAAA";
vi.mock("../../lib/picture", () => ({ readPicture: async (id?: string) => (id === "pic_there" ? PICTURE : null) }));

const { db, answers, events, nodes, sessions } = await import("../../lib/db");
const { seedCourse } = await import("./seed");
const { savePack } = await import("../../lib/ingest/pack");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { promoteAnswer, repairNode, shapesUnder, startAsk } = await import("../../lib/orchestrator");

let sessionId = "";
let trunk: TreeNode[] = [];
const p2 = () => db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!.p2;
const view = () => lib.sessionView(sessionId);
const branches = () => view().nodes.filter((n) => n.kind === "branch");

const ask = (over: Partial<AskEvent> = {}): AskEvent => ({
  nodeId: trunk[2].id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Why?", source: "popover", ...over,
});
async function run(over: Partial<AskEvent> = {}, onEvent?: (e: AskStreamEvent) => void) {
  const seen: AskStreamEvent[] = [];
  const { eventId, finished } = startAsk(sessionId, ask(over), (e) => { seen.push(e); onEvent?.(e); });
  await finished;
  return { seen, types: seen.map((e) => e.type), eventId };
}
const at = (types: string[], type: string) => types.indexOf(type);
const silent = () => vi.spyOn(console, "error").mockImplementation(() => {});

beforeAll(() => { seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.restoreAllMocks();
  fake.reset();
  sessionId = lib.createSession("bio").id;
  await lib.warmedUp(sessionId);
  trunk = view().nodes;
  fake.calls = [];
  fake.peak = 0;
  fake.script.slide_builder = buildFromHandoff;
  fake.script.answer = () => "Because water follows the solute.\n\nFrom slide 3";
});

describe("sessions", () => {
  it("starts with one trunk node per slide and warms the cache with the exact system prompt", async () => {
    const s = lib.createSession("bio");
    expect(s.nodes.map((n) => n.label)).toEqual(["1", "2", "3", "4", "5"]);
    expect(s.nodes[0].html).toContain("<h1>What every cell has</h1>");
    expect(s).toMatchObject({ packVersion: 1, updateAvailable: false, courseTitle: biology.title });
    await lib.warmedUp(s.id);
    const warmups = fake.of("warmup").map((c) => c.affinityKey);
    expect(warmups).toHaveLength(8);
    expect(new Set(warmups).size).toBe(4);
    fake.script.router = () => planJson("x", answerAction());
    await startAsk(s.id, ask({ nodeId: s.nodes[0].id }), () => {}).finished;
    expect(fake.of("router")[0].system).toBe(fake.of("warmup")[0].system);
    expect(fake.of("router")[0].affinityKey).toBe(`bio:${s.id}`);
  });

  it("keeps the cache key that answers fastest, for every call, and the first one when none can be timed", async () => {
    const slow = [300, 200, 90, 400];
    fake.totalMs = (o) => slow[Number(o.affinityKey.split(":")[2] ?? 0)];
    const s = lib.createSession("bio");
    await lib.warmedUp(s.id);
    fake.script.router = () => planJson("x", answerAction());
    await startAsk(s.id, ask({ nodeId: s.nodes[0].id }), () => {}).finished;
    for (const role of ["router", "answer"] as const) expect(fake.of(role).at(-1)!.affinityKey).toBe(`bio:${s.id}:2`);

    silent();
    fake.script.warmup = () => new Error("down");
    const cold = lib.createSession("bio");
    await lib.warmedUp(cold.id);
    expect(lib.affinityKey(lib.getSession(cold.id))).toBe(`bio:${cold.id}`);
  });

  it("warms up again only when a session is opened after a long time", async () => {
    const before = fake.of("warmup").length;
    view();
    view();
    expect(fake.of("warmup")).toHaveLength(before);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60_000);
    view();
    view();
    await lib.warmedUp(sessionId);
    expect(fake.of("warmup")).toHaveLength(before + 8);
  });

  it("moves a course and its open sessions to today's kit without calling that new slides", async () => {
    seedCourse("old", biology, "(templates from before)");
    const s = lib.createSession("old");
    expect(s).toMatchObject({ packVersion: 2, updateAvailable: false });
    expect(lib.systemFor(lib.getSession(s.id))).not.toContain("(templates from before)");
    // Opened before the kit changed.
    db.update(sessions).set({ packVersion: 1 }).where(eq(sessions.id, s.id)).run();
    expect(lib.sessionView(s.id)).toMatchObject({ packVersion: 2, updateAvailable: false });
    expect(lib.createSession("old").packVersion).toBe(2); // once is enough
    await lib.warmedUp(s.id);
  });

  it("offers slides that were added, and leaves the choice to the student", async () => {
    const pack = seedCourse("grown", biology, SLIDE_TEMPLATES_MD);
    const s = lib.createSession("grown");
    await lib.warmedUp(s.id);
    savePack("grown", { ...pack.json, records: [...pack.json.records, { ...pack.json.records[0], order: 6 }] });
    expect(lib.sessionView(s.id)).toMatchObject({ packVersion: 1, updateAvailable: true });
    expect(lib.refreshSession(s.id)).toMatchObject({ packVersion: 2, updateAvailable: false });
    await lib.warmedUp(s.id);
  });

  it("gives back every question, oldest first, also one that only built slides", async () => {
    expect(view().asks).toEqual([]);
    fake.script.router = () => planJson("x", answerAction());
    const one = await run({ preset: "quiz", question: null });
    const two = await run({ nodeId: trunk[0].id, question: "And this?", source: "chat", selection: { kind: "text", bbox: null, text: "cytoplasm" } });
    const asks = [
      { eventId: one.eventId, nodeId: trunk[2].id, source: "popover", preset: "quiz", question: null, selection: { kind: "slide", bbox: null, text: "" } },
      { eventId: two.eventId, nodeId: trunk[0].id, source: "chat", preset: null, question: "And this?", selection: { kind: "text", bbox: null, text: "cytoplasm" } },
    ].map((a) => ({ ...a, createdAt: expect.any(Number) }));
    expect(view().asks).toEqual(asks);
    expect(lib.refreshSession(sessionId).asks).toEqual(asks);
    expect(lib.createSession("bio").asks).toEqual([]);
  });

  it("allows ten questions a minute", () => {
    const got = Array.from({ length: 12 }, (_, i) => lib.takeAskSlot("rate", 1000 + i));
    expect(got.filter(Boolean)).toHaveLength(10);
    expect(lib.takeAskSlot("rate", 61_001)).toBe(true);
    expect(lib.takeAskSlot("other", 1000)).toBe(true);
  });

  it("answers unknown ids with a 404 and an unready course with a 409", async () => {
    expect((await lib.respond(() => lib.sessionView("nope"))).status).toBe(404);
    expect((await lib.respond(() => lib.createSession("nope"))).status).toBe(404);
    expect(() => startAsk(sessionId, ask({ nodeId: "nope" }), () => {})).toThrow(lib.HttpError);
  });
});

describe("one question", () => {
  it("streams in the agreed order and saves everything", async () => {
    fake.script.router = () => planJson("Two things", answerAction("b", 60), slidesAction(slidePlan("a", "First"), slidePlan("b", "Second")));
    const { seen, types, eventId } = await run();
    expect(types.slice(0, 2)).toEqual(["accepted", "status"]);
    expect(types.at(-1)).toBe("done");
    for (const type of ["accepted", "status", "plan", "done"]) expect(types.filter((t) => t === type)).toHaveLength(1);
    expect(at(types, "answer.started")).toBeLessThan(at(types, "answer.delta"));
    expect(types.lastIndexOf("answer.delta")).toBeLessThan(at(types, "answer.done"));
    expect(at(types, "slide.started")).toBeLessThan(at(types, "slide.ready"));
    expect(at(types, "answer.started")).toBeLessThan(at(types, "plan"));

    const text = seen.flatMap((e) => (e.type === "answer.delta" ? [e.text] : [])).join("");
    const node = view().nodes.find((n) => n.id === trunk[2].id)!;
    expect(node.answers).toMatchObject([{ text, status: "ready", eventId, question: "Why?" }]);
    expect(branches().map((n) => [n.label, n.title, n.status, n.parentId])).toEqual([
      ["3.a", "First", "ready", trunk[2].id], ["3.b", "Second", "ready", trunk[2].id],
    ]);
    expect(branches()[0]).toMatchObject({
      html: '<section class="concept_bullets" data-slide><h1>First</h1><p>Body of First.</p>\n</section>', summary: "First in one line.",
    });
    const saved = db.select().from(events).where(eq(events.id, eventId)).get()!;
    expect(saved.plan?.actions).toHaveLength(2);
    expect(saved.timings).toMatchObject({ repairs: 0, fallbacks: 0, planSource: "model", slideReadyMs: [expect.any(Number), expect.any(Number)] });
  });

  it("starts an agent while the router is still writing", async () => {
    const plan = planJson("x", answerAction(), slidesAction(slidePlan("a", "A")));
    fake.script.router = () => ({ text: plan, chunk: 5 });
    let answerWasRunning = false;
    await run({}, (e) => { if (e.type === "slide.started") answerWasRunning = fake.of("answer").length === 1; });
    expect(answerWasRunning).toBe(true);
  });

  it("builds independent slides side by side, with at most four calls at once", async () => {
    fake.script.router = () => planJson("x", answerAction(), slidesAction(slidePlan("a", "A"), slidePlan("b", "B"), slidePlan("c", "C")));
    // Each call stays open until all four are, however busy the machine is.
    const together = async () => { for (let i = 0; i < 200 && fake.peak < 4; i++) await tick(10); };
    fake.script.slide_builder = async (o) => { await together(); return buildFromHandoff(o); };
    fake.script.answer = async () => { await together(); return "Yes."; };
    const { eventId } = await run();
    expect(fake.peak).toBe(4);
    expect(db.select().from(events).where(eq(events.id, eventId)).get()!.timings).toMatchObject({ parallelism: 4 });
  });

  it("builds a dependent slide after the one it needs, and tells it what that one shows", async () => {
    fake.script.router = () => planJson("x", slidesAction(slidePlan("a", "A"), slidePlan("b", "B", "a")));
    const { seen } = await run();
    const order = seen.flatMap((e) => (e.type === "slide.ready" ? [e.node.title] : []));
    expect(order).toEqual(["A", "B"]);
    const [a, b] = fake.of("slide_builder").map(handoff);
    expect(a.dependsOnSummary).toBeUndefined();
    expect(b.dependsOnSummary).toBe("A in one line.");
    // Both placeholders were there from the start.
    const types = seen.map((e) => e.type);
    expect(types.lastIndexOf("slide.started")).toBeLessThan(at(types, "slide.ready"));
  });

  it("goes on when one part fails, also with a slide that depended on it", async () => {
    silent();
    fake.script.router = () => planJson("x", answerAction(), slidesAction(slidePlan("a", "A"), slidePlan("b", "B", "a"), slidePlan("c", "C")));
    fake.script.slide_builder = (o) => (handoff(o).title === "A" ? new Error("timed out") : buildFromHandoff(o));
    const { types } = await run();
    expect(types.filter((t) => t === "slide.failed")).toHaveLength(1);
    expect(types.filter((t) => t === "slide.ready")).toHaveLength(2);
    expect(types.at(-1)).toBe("done");
    expect(branches().map((n) => n.status)).toEqual(["failed", "ready", "ready"]);
    expect(p2()).not.toContain("Slide 3.a");
  });

  it("marks an answer that stops partway as failed and keeps what there is", async () => {
    silent();
    fake.script.router = () => planJson("x", answerAction());
    fake.script.answer = () => ({ text: "Because wat", status: "truncated" });
    const { seen } = await run();
    expect(seen.find((e) => e.type === "answer.done")).toMatchObject({ answer: { status: "failed", text: "Because wat" } });
  });

  it("finishes and saves when the student has left", async () => {
    fake.script.router = () => planJson("x", answerAction(), slidesAction(slidePlan("a", "A")));
    await startAsk(sessionId, ask(), (e) => { if (e.type !== "accepted") throw new TypeError("stream closed"); }).finished;
    expect(branches()).toMatchObject([{ status: "ready" }]);
    expect(view().nodes[2].answers).toMatchObject([{ status: "ready" }]);
  });
});

describe("a button without typed words", () => {
  const presets = Object.entries(PRESET_OUTPUT) as [Preset, PresetOutput][];

  it.each(presets)("%s skips the router and makes what its icon promises", async (preset, output) => {
    const { seen, types, eventId } = await run({ preset, question: null });
    expect(fake.of("router")).toHaveLength(0);
    const part = output.kind === "text" ? "answer" : "slide";
    expect(types.slice(0, 4)).toEqual(["accepted", "status", `${part}.started`, "plan"]);
    expect(types.at(-1)).toBe("done");
    expect(fake.calls).toHaveLength(1);
    expect(handoff(fake.calls[0])).toMatchObject({ parent: "Slide 3", brief: expect.stringMatching(/^The student wants/) });
    const started = seen.find((e) => e.type === "slide.started");
    expect(started?.node.template).toBe(output.kind === "slide" ? output.template : undefined);
    expect(db.select().from(events).where(eq(events.id, eventId)).get()!.timings).toMatchObject({ planSource: "direct" });
  });

  it("gives the slide the title its builder wrote", async () => {
    const { seen } = await run({ preset: "visual", question: null });
    expect(handoff(fake.calls[0])).not.toHaveProperty("title");
    expect(seen.find((e) => e.type === "slide.started")?.node.title).toBe(`Show me visually: ${trunk[2].title}`);
    expect(seen.find((e) => e.type === "slide.ready")?.node.title).toBe("A title of its own");
    expect(branches()[0]).toMatchObject({ title: "A title of its own", status: "ready" });
    expect(p2()).toContain('- Slide 3.a "A title of its own": A title of its own in one line.');
  });

  it("asks for a title when the builder wrote none", async () => {
    fake.script.slide_builder = () => '<section data-slide class="concept_diagram"><p>Water moves.</p></section>';
    fake.script.repair = () => slideHtml("Water moves in");
    await run({ preset: "visual", question: null });
    expect(fake.of("repair")[0].user).toContain("no heading");
    expect(branches()[0]).toMatchObject({ title: "Water moves in", repairs: 1, fallback: false });
  });

  it("never shows the student the instruction behind the button", async () => {
    silent();
    fake.script.slide_builder = fake.script.repair = () => "Sorry.";
    const { types } = await run({ preset: "example", question: null });
    expect(types).toContain("slide.failed");
    expect(branches()[0]).toMatchObject({ status: "failed", html: "" });
    fake.script.slide_builder = buildFromHandoff;
    const node = await repairNode(branches()[0].id, { reason: "retry", issues: [] });
    expect(handoff(fake.of("slide_builder")[1])).not.toHaveProperty("title");
    expect(node).toMatchObject({ status: "ready", title: "A title of its own" });
  });

  it("goes through the router when the student typed something too", async () => {
    fake.script.router = () => planJson("x", answerAction());
    await run({ preset: "visual", question: "But only the left half" });
    expect(handoff(fake.of("router")[0])).toMatchObject({ button: "visual", question: "But only the left half" });
    expect(fake.of("answer")).toHaveLength(1);
    expect(fake.of("slide_builder")).toHaveLength(0);
  });
});

describe("labels", () => {
  it("go on from earlier questions, and never repeat when two run at once", async () => {
    fake.script.router = (o) => {
      const t = o.user.includes("first") ? "F" : "S";
      return { text: planJson("x", slidesAction(slidePlan("a", `${t}1`), slidePlan("b", `${t}2`))), chunk: 11 };
    };
    await Promise.all([run({ question: "first" }), run({ question: "second" })]);
    expect(branches().map((n) => n.label)).toEqual(["3.a", "3.b", "3.c", "3.d"]);
    expect(new Set(branches().map((n) => n.title))).toEqual(new Set(["F1", "F2", "S1", "S2"]));
    await run({ question: "third" });
    expect(branches().at(-1)!.label).toBe("3.f");
    const { id } = branches()[1];
    await run({ nodeId: id });
    expect(branches().filter((n) => n.parentId === id).map((n) => n.label)).toEqual(["3.b.1", "3.b.2"]);
  });
});

describe("the session path", () => {
  it("is one snapshot for all calls of a question, and only grows", async () => {
    fake.script.router = () => planJson("x", answerAction(), slidesAction(slidePlan("a", "A"), slidePlan("b", "B", "a")));
    await run();
    expect(new Set(fake.calls.map((c) => c.system)).size).toBe(1);
    const before = fake.calls[0].system, path1 = p2();
    expect(path1.trim().split("\n")).toHaveLength(3);
    expect(path1).toContain('- Slide 3.a "A": A in one line. (student asked "Why?")\n');
    expect(path1).toContain("- On slide 3 the student asked \"Why?\". Answered: Because water follows the solute. From slide 3\n");
    fake.calls = [];
    await run({ question: "And then?" });
    expect(fake.calls[0].system).toBe(before + path1);
    expect(p2().startsWith(path1)).toBe(true);
  });

  it("never carries generated HTML into a prompt, except the slide being repaired", async () => {
    fake.script.router = () => planJson("x", slidesAction(slidePlan("a", "A")));
    await run();
    const child = branches()[0];
    await run({ nodeId: child.id, question: "What is this?" });
    for (const c of fake.calls) expect(c.system + c.user).not.toContain("Body of A.</p>");
    expect(fake.of("router")[1].user).toContain("Body of A.");
  });
});

describe("what the student selected", () => {
  it("is read from the shapes under the box, not from what the client sent", async () => {
    fake.script.router = () => planJson("x", answerAction());
    await run({ selection: { kind: "region", bbox: [0.1, 0.3, 0.2, 0.4], text: "made up" } });
    const sent = fake.of("router")[0].user;
    expect(sent).toContain("Osmosis is the diffusion of water");
    expect(sent).not.toContain("made up");
    expect(sent).not.toContain("Hypotonic");
    expect(view().nodes[2].answers[0].selection.text).toMatch(/^Osmosis is the diffusion/);
  });

  it("says what is there when the spot has no words", async () => {
    fake.script.router = () => planJson("x", answerAction());
    await run({ nodeId: trunk[3].id, selection: { kind: "region", bbox: [0.1, 0.5, 0.3, 0.8], text: "" } });
    expect(fake.of("router")[0].user).toContain("(a part without words: image)");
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
  const one = () => { fake.script.router = () => planJson("x", slidesAction(slidePlan("a", "A"))); };
  const layout: RepairRequest = { reason: "check", issues: [{ kind: "layout", message: "Text runs off the canvas" }] };
  const crash: RepairRequest = { reason: "check", issues: [{ kind: "error", message: "x is not defined" }] };

  it("repairs a slide that fails the check, once", async () => {
    one();
    fake.script.slide_builder = broken;
    fake.script.repair = () => slideHtml("A", "Fixed.");
    const { eventId } = await run();
    expect(branches()).toMatchObject([{ status: "ready", repairs: 1, fallback: false, summary: "Fixed." }]);
    expect(fake.of("repair")[0].user).toMatch(/<iframe>, which isn't allowed[\s\S]*<iframe><\/iframe>/);
    expect(db.select().from(events).where(eq(events.id, eventId)).get()!.timings).toMatchObject({ repairs: 1, fallbacks: 0 });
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
    expect(branches()).toMatchObject([{ status: "ready", fallback: true, repairs: 1 }]);
    expect(branches()[0].html).toContain("<h1>A</h1>");
    expect(branches()[0].html).not.toContain("iframe");
  });

  it("tells a broken game instead of playing it, and a retry makes the game again", async () => {
    silent();
    const game = (reason: string) => `<section data-slide class="game_sort" lang="en"><h1>A</h1><p class="lead">Put each card in its group.</p><div class="body">
      <h3>In</h3><ul><li><b>Oxygen</b><p>${reason}</p></li><li><b>Water</b><p>Nothing pushes it.</p></li></ul>
      <h3>Out</h3><ul><li><b>Sodium</b><p>A pump takes it out.</p></li><li><b>Waste</b><p>There is more of it inside.</p></li></ul></div>
      <p class="source">From slide 3</p><!-- summary: Four cards to sort. --></section>`;
    fake.script.router = () => planJson("x", slidesAction({ ...slidePlan("a", "A"), template: "game_sort" }));
    fake.script.slide_builder = fake.script.repair = () => game("");
    await run();
    const { id } = branches()[0];
    expect(branches()[0]).toMatchObject({ status: "ready", fallback: true, template: "concept_bullets" });
    expect(branches()[0].summary).not.toContain("cards");
    fake.script.slide_builder = () => game("There is less of it inside.");
    expect(await repairNode(id, { reason: "retry", issues: [] })).toMatchObject({ status: "ready", fallback: false, template: "game_sort", summary: "Four cards to sort." });
  });

  it("repairs once for the browser's check, then accepts layout issues and replaces errors", async () => {
    one();
    fake.script.repair = () => slideHtml("A", "Shorter.");
    await run();
    const id = branches()[0].id;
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
    fake.script.router = () => planJson("x", slidesAction(slidePlan("a", "A"), slidePlan("b", "B", "a")));
    fake.script.slide_builder = (o, n) => (n === 1 ? new Error("timed out") : buildFromHandoff(o));
    await run({ question: "How?" });
    const failed = branches()[1];
    expect(failed).toMatchObject({ status: "failed", title: "B" });
    const path = p2();
    expect(await repairNode(failed.id, { reason: "retry", issues: [] })).toMatchObject({ status: "ready", label: "3.b", error: null });
    expect(handoff(fake.of("slide_builder")[2])).toMatchObject({
      title: "B", template: "concept_bullets", brief: "About B.", studentQuestion: "How?", dependsOnSummary: "A in one line.",
    });
    expect(p2().startsWith(path)).toBe(true);
    expect(p2().slice(path.length)).toContain("Slide 3.b");
  });

  it("refuses trunk slides", async () => {
    await expect(repairNode(trunk[0].id, layout)).rejects.toMatchObject({ status: 400 });
  });
});

describe("making an answer into a slide", () => {
  it("takes one builder call, and gives the same slide every time", async () => {
    fake.script.router = () => planJson("x", answerAction());
    await run();
    const answer = view().nodes[2].answers[0];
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
    expect(view().nodes[2].answers[0].promotedNodeId).toBe(one.id);
  });

  it("tries again after a failure, in the same place", async () => {
    silent();
    fake.script.router = () => planJson("x", answerAction());
    await run();
    const { id } = view().nodes[2].answers[0];
    fake.script.slide_builder = (_o, n) => (n === 0 ? new Error("503") : slideHtml("Mine").replace("<section", '<section class="concept_bullets"'));
    expect(await promoteAnswer(id)).toMatchObject({ status: "failed", label: "3.a" });
    expect(await promoteAnswer(id)).toMatchObject({ status: "ready", label: "3.a", title: "Mine" });
    expect(branches()).toHaveLength(1);
  });
});

describe("after a restart", () => {
  it("marks unfinished work as failed, so it can be retried", async () => {
    const branch = lib.addBranch({ sessionId, parent: lib.getNode(trunk[0].id), title: "T", brief: "B", template: "comparison", eventId: null });
    db.insert(answers).values({
      id: "a_stuck", sessionId, nodeId: trunk[0].id, eventId: "e", source: "chat", selection: ask().selection, status: "streaming", createdAt: 1,
    }).run();
    lib.recoverInterrupted(); // already ran in this process, so nothing changes
    expect(lib.getNode(branch.id).status).toBe("pending");
    delete (globalThis as Record<string, unknown>).__learneaseSessions;
    vi.resetModules();
    const fresh = await import("../../lib/sessions");
    const seen = fresh.sessionView(sessionId);
    expect(seen.nodes.find((n) => n.id === branch.id)?.status).toBe("failed");
    expect(seen.nodes[0].answers).toMatchObject([{ status: "failed" }]);
    expect(await repairNode(branch.id, { reason: "retry", issues: [] })).toMatchObject({ status: "ready" });
    expect(db.select().from(nodes).where(eq(nodes.id, branch.id)).get()!.error).toBeNull();
  });
});

describe("a drawing", () => {
  const strokes: [number, number][][] = [[[0.1, 0.1], [0.2, 0.2]]];
  const drawing = (picture?: string) => ({ kind: "drawing" as const, bbox: [0.1, 0.1, 0.2, 0.2] as [number, number, number, number], text: "cytoplasm", strokes, picture });

  it("shows its picture to the router and to everyone the router sends, and says what it is", async () => {
    fake.script.router = () => planJson("x", answerAction(), slidesAction(slidePlan("a", "One")));
    await run({ selection: drawing("pic_there") });
    for (const role of ["router", "answer", "slide_builder"] as const) {
      expect(fake.of(role)[0].picture, role).toBe(PICTURE);
      expect(fake.of(role)[0].user, role).toContain("drew on it with a pen");
    }
    expect(view().asks[0].selection).toMatchObject({ kind: "drawing", strokes, text: "cytoplasm" });
  });

  it("goes straight to the agent with a button", async () => {
    await run({ selection: drawing("pic_there"), preset: "simpler", question: null });
    expect(fake.of("router")).toHaveLength(0);
    expect(fake.of("answer")[0].picture).toBe(PICTURE);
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
    await repairNode(branches()[0].id, { reason: "retry", issues: [] });
    expect(fake.of("slide_builder").at(-1)).toMatchObject({ picture: PICTURE, user: expect.stringContaining("drew on it with a pen") });
  });

  it("goes ahead on words alone when the picture is missing, without promising one", async () => {
    fake.script.router = () => planJson("x", answerAction());
    for (const picture of [undefined, "pic_gone"]) await run({ selection: drawing(picture) });
    for (const c of fake.calls) {
      expect(c.picture).toBeNull();
      expect(c.user).not.toContain("magenta");
    }
    expect(fake.of("answer")).toHaveLength(2);
  });
});
