// Where the block lands: after the course pack and before the session path in every session prompt, so that people who
// study the same course share P0 and P1 in the cache; and in the prompts that make a course, only when it's theirs alone.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { biology } from "../orchestrator/courses";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-prefs-prompts-"));
vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null, startPicture: () => "pic_x", keepingPicture: async () => {} }));

const { db, courses, nodes } = await import("../../lib/db");
const { fake, liveJson, say } = await import("../orchestrator/fake-model");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const { assembleSystem, buildSystem, getP0 } = await import("../../lib/prompts/build");
const { getSession, systemFor, warmedUp } = await import("../../lib/sessions");
const { courseLearning, savePrefs } = await import("../../lib/prefs");
const { DEFAULT_LEARNING, KINDS, LEARNING_HEADING, learningBlock, withTick } = await import("../../lib/learning");
const { planSystem, PLAN_SYSTEM, slideSystem } = await import("../../lib/prompts/maps");
const r = {
  sessions: await import("../../app/api/sessions/route"),
  ask: await import("../../app/api/sessions/[id]/ask/route"),
  lessons: await import("../../app/api/sessions/[id]/lessons/route"),
  prefs: await import("../../app/api/prefs/route"),
};
type Learning = import("../../lib/learning").Learning;

const only = (ids: string[], over: Partial<Learning> = {}): Learning =>
  KINDS.reduce((l, k) => withTick(l, k, ids.includes(k.id)), { ...DEFAULT_LEARNING, ...over });
const mine = only(["flashcards", "lab"], { pace: "slower", visual: true });
const block = learningBlock({ learning: mine, off: [] });

function browser() {
  const token = newToken();
  const req = (method = "GET", body?: unknown) => new Request("http://localhost:3126/x", {
    method, headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" }, ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { req, id: async () => (await personFor(token)).id };
}
const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });

let markdown = "";
beforeAll(async () => {
  markdown = (await seedCourse("bio", biology, SLIDE_TEMPLATES_MD)).markdown;
});
beforeEach(() => fake.reset());

describe("in the session's system prompt", () => {
  it("sits right after the course pack and before the session path", () => {
    const system = assembleSystem(markdown, "- a line\n", block);
    const [pack, learning, p2] = [system.indexOf("# Course pack"), system.indexOf(LEARNING_HEADING), system.indexOf("# Session path")];
    expect(pack).toBeGreaterThan(0);
    expect(learning).toBeGreaterThan(pack + markdown.length);
    expect(p2).toBeGreaterThan(learning + block.length);
    expect(system.endsWith("# Session path\n\n- a line\n")).toBe(true);
  });

  it("leaves P0 and the pack the same for everyone who studies the course, whatever they set", () => {
    const shared = `${getP0()}\n\n# Course pack\n\n${markdown}`;
    for (const learning of ["", block, learningBlock({ learning: { ...DEFAULT_LEARNING, pace: "faster" }, off: [] })]) {
      expect(assembleSystem(markdown, "", learning).startsWith(shared)).toBe(true);
    }
  });

  it("changes nothing for someone who set nothing", () => {
    expect(assembleSystem(markdown, "p2", "")).toBe(`${getP0()}\n\n# Course pack\n\n${markdown}\n\n# Session path\n\np2`);
  });

  it("is built again when it changes, and the session path still only grows at the end", async () => {
    const at = (p2: string, learning: string) => buildSystem({ sessionId: "s_moving", courseId: "bio", packVersion: 1, p2, learning });
    const before = await at("- one\n", "");
    expect(before).not.toContain(LEARNING_HEADING);
    const set = await at("- one\n", block);
    expect(set).toBe(assembleSystem(markdown, "- one\n", block));
    expect(await at("- one\n- two\n", block)).toBe(`${set}- two\n`);
    expect(await at("- one\n- two\n", "")).toBe(assembleSystem(markdown, "- one\n- two\n", ""));
  });
});

describe("through the app, with each person's own cookie", () => {
  const ann = browser(), bob = browser();
  let annSession = "", bobSession = "";

  beforeAll(async () => {
    for (const [who, id] of [[ann, "c_ann"], [bob, "c_bob"]] as const) {
      await seedCourse(id, biology, SLIDE_TEMPLATES_MD);
      await db.update(courses).set({ ownerId: (await who.id()) }).where(eq(courses.id, id));
    }
    annSession = (await (await r.sessions.POST(ann.req("POST", { courseId: "c_ann" }))).json()).id;
    bobSession = (await (await r.sessions.POST(bob.req("POST", { courseId: "c_bob" }))).json()).id;
    await Promise.all([warmedUp(annSession), warmedUp(bobSession)]);
  });

  it("is saved by PUT /api/prefs and given back by GET", async () => {
    const put = await r.prefs.PUT(ann.req("PUT", { teaching: true, off: [], learning: mine }));
    expect(put.status).toBe(200);
    expect((await (await r.prefs.GET(ann.req())).json()).learning).toEqual(mine);
    expect((await r.prefs.PUT(ann.req("PUT", { teaching: true, off: [], learning: { ...mine, pace: "sprint" } }))).status).toBe(400);
  });

  it("is in the owner's lesson and answer prompts from the next call, and in nobody else's", async () => {
    await r.prefs.PUT(ann.req("PUT", { teaching: true, off: [], learning: mine }));
    fake.script.lesson = () => JSON.stringify({ missed: "x", stops: [], try: null, steps: [say("Water goes in.")] });
    fake.script.live = () => liveJson([say("Because it does.")]);
    for (const [who, id] of [[ann, annSession], [bob, bobSession]] as const) {
      const node = (await db.select().from(nodes).where(eq(nodes.sessionId, id)).limit(1))[0]!;
      const lesson = await r.lessons.POST(who.req("POST", { nodeId: node.id, targets: [], reason: "open" }), params({ id }));
      expect(lesson.status).toBe(200);
      await lesson.text();
      const ask = { nodeId: node.id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "Why?", source: "popover" };
      await (await r.ask.POST(who.req("POST", ask), params({ id }))).text();
    }
    const calls = fake.calls.filter((c) => c.role === "lesson" || c.role === "live");
    const annCalls = calls.filter((c) => c.affinityKey.includes(annSession)), bobCalls = calls.filter((c) => c.affinityKey.includes(bobSession));
    expect(annCalls.map((c) => c.role).sort()).toEqual(["lesson", "live"]);
    // Bob has set nothing, so his lesson is the slide's own, which is written for nobody in particular.
    expect(bobCalls.map((c) => c.role)).toEqual(["live"]);
    const anyones = calls.filter((c) => c.role === "lesson" && !annCalls.includes(c));
    expect(anyones).toHaveLength(1);
    expect(anyones[0].system).not.toContain(LEARNING_HEADING);
    for (const c of annCalls) {
      expect(c.system).toContain(`\n\n${block}\n\n# Session path\n\n`);
      expect(c.system.indexOf(LEARNING_HEADING)).toBeGreaterThan(c.system.indexOf("# Course pack"));
    }
    for (const c of bobCalls) expect(c.system).not.toContain(LEARNING_HEADING);
  });

  it("is in a board's prompt too, which starts with the session's", async () => {
    await r.prefs.PUT(ann.req("PUT", { teaching: true, off: [], learning: mine }));
    const { boardSystem } = await import("../../lib/prompts/board");
    const system = boardSystem(await systemFor(await getSession(annSession)), "");
    expect(system.indexOf(block)).toBeGreaterThan(system.indexOf("# Course pack"));
    expect(system.indexOf(block)).toBeLessThan(system.lastIndexOf("\n\n# Board\n\n"));
  });

  it("follows a change in the settings with the very next prompt", async () => {
    await r.prefs.PUT(ann.req("PUT", { teaching: true, off: [], learning: { ...DEFAULT_LEARNING, pace: "faster" } }));
    const system = await systemFor(await getSession(annSession));
    expect(system).toContain("Pace: faster");
    expect(system).not.toContain("Pace: slower");
    await r.prefs.PUT(ann.req("PUT", { teaching: true, off: [], learning: DEFAULT_LEARNING }));
    expect(await systemFor(await getSession(annSession))).not.toContain(LEARNING_HEADING);
  });
});

describe("in the prompts that make a course", () => {
  const brief = { title: "Volcanoes", audience: "adults new to the topic", language: "en", searches: ["Volcano"] };
  const ctx = { brief, articles: [], units: [{ n: 1, title: "U", about: "You can.", sections: [{ title: "A", point: "B", template: "concept_bullets" as const }] }] };

  it("comes after the plan's instructions, which every map shares", () => {
    expect(planSystem("")).toBe(PLAN_SYSTEM);
    const learning = learningBlock({ learning: mine, off: [] }, "course");
    expect(planSystem(learning)).toBe(`${PLAN_SYSTEM}\n\n${learning}`);
  });

  it("comes after a slide's instructions and before the course, and the slide prompt is unchanged without it", () => {
    const learning = learningBlock({ learning: mine, off: [] }, "course");
    const plain = slideSystem(ctx), withIt = slideSystem({ ...ctx, learning });
    expect(withIt).toBe(plain.replace("\n# The course\n", `\n${learning}\n\n# The course\n`));
    expect(withIt.indexOf(LEARNING_HEADING)).toBeLessThan(withIt.indexOf("# The course"));
    expect(withIt.indexOf(LEARNING_HEADING)).toBeGreaterThan(withIt.indexOf("## ROLE: repair"));
  });

  it("is the owner's only for a course that is theirs alone, never for one from the library or the install's own", async () => {
    const who = (await browser().id());
    await savePrefs({ teaching: true, off: [], learning: mine }, who);
    for (const [id, ownerId, catalog] of [["c_own", who, null], ["c_lib", null, "vlas"], ["c_install", null, null]] as const) {
      await db.insert(courses).values({ id, title: id, latestPackVersion: 0, createdAt: 1, ownerId, catalog });
    }
    expect(await courseLearning("c_own")).toBe(learningBlock({ learning: mine, off: [] }, "course"));
    expect(await courseLearning("c_own")).toContain("The student this course is for");
    expect(await courseLearning("c_lib")).toBe("");
    expect(await courseLearning("c_install")).toBe("");
    expect(await courseLearning("c_nowhere")).toBe("");
  });
});
