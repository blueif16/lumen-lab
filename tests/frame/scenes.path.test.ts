// A drawing on its way from the student's question to their slide, through the real orchestrator, builder and checks. The model
// is the stand-in's words; everything after them is what the app does.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskStreamEvent } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake } from "../orchestrator/fake-model";
import { SCENES } from "../../app/design/scenes/examples";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-scenes-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { answerTo } = await import("../../scripts/stand-in-model");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { startAsk } = await import("../../lib/orchestrator");

let sessionId = "";
async function ask(question: string) {
  const seen: AskStreamEvent[] = [];
  const { nodes } = await lib.sessionView(sessionId);
  await (await startAsk(sessionId, { nodeId: nodes[0].id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question, source: "popover" }, (e) => { seen.push(e); })).finished;
  return seen.flatMap((e) => (e.type === "slide.ready" || e.type === "slide.failed" ? [e.node] : []));
}

beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  fake.reset();
  sessionId = (await lib.createSession("bio")).id;
  await lib.warmedUp(sessionId);
  fake.calls = [];
  for (const role of ["live", "slide_builder", "repair"] as const) fake.script[role] = (o) => answerTo(o.user) ?? "";
});

describe("a drawing the page works out", () => {
  it.each(["pulley", "moon", "same fraction"])("comes when the student asks for it: %s", async (name) => {
    const [slide] = await ask(`Can you draw the ${name} for me?`);
    const wanted = SCENES.find((s) => s.id === name.replace(" ", "-"))!;
    expect(slide).toMatchObject({ status: "ready", title: wanted.title, template: "concept_diagram", fallback: false, repairs: 0 });
    expect(slide.html).toContain('<script type="application/json" class="scene">');
    expect(slide.summary).toContain(wanted.scene.title);
  });
  it("goes back with the reason when it can't be true, and comes right after one repair", async () => {
    const right = answerTo('ROLE: slide_builder\n{"title": "x", "brief": "Draw it as a scene: burning."}')!;
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.script.slide_builder = () => right.replace('"n":2,"of":"O2"', '"n":1,"of":"O2"');
    fake.script.repair = () => right;
    const [slide] = await ask("draw the burning");
    expect(fake.of("repair")[0].user).toContain("This reaction isn't balanced. O: 2 before and 4 after.");
    expect(slide).toMatchObject({ status: "ready", fallback: false, repairs: 1 });
    expect(slide.html).toContain('"n":2,"of":"O2"');
  });
  it("becomes a plain slide of its sentences when the repair is wrong as well, without gaps and without the names of a drawing nobody sees", async () => {
    const wrong = answerTo('ROLE: slide_builder\n{"title": "x", "brief": "Draw it as a scene: burning."}')!.replace('"n":2,"of":"O2"', '"n":1,"of":"O2"');
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.script.slide_builder = fake.script.repair = () => wrong;
    const [slide] = await ask("draw the burning");
    expect(slide).toMatchObject({ status: "ready", fallback: true, template: "concept_bullets" });
    expect(slide.html).toContain("The carbon: The carbon atom leaves with two of the oxygen atoms.");
    expect(slide.html).not.toMatch(/…|\{\w| · |<p>\d\. |"draw"/);
  });
  it("is told to later calls in words, with its numbers and not as JSON", async () => {
    await ask("draw the pulley");
    const [node] = (await lib.sessionView(sessionId)).nodes.filter((n) => n.kind === "branch");
    fake.calls = [];
    await (await startAsk(sessionId, { nodeId: node.id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Why?", source: "popover" }, () => {})).finished;
    const { user } = fake.of("live")[0];
    expect(user).toContain("so 120 N are enough");
    expect(user).not.toContain('"draw"');
    expect(user).not.toMatch(/\{pull\./);
  });
});
