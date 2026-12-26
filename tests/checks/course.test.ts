// A course's plan and its slides, held against the articles before anyone learns from them. The model is scripted; the
// checks, the repairs, the slide check, the render in Chromium and the record in the database are the real ones.
import "../roadmap/setup";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Section } from "../../lib/roadmap/records";

vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
const { fake } = await import("../orchestrator/fake-model");
const { checks, db } = await import("../../lib/db");
const { settlePlan, strangeNumbers, usable } = await import("../../lib/roadmap/plan-check");
const { makeSlide } = await import("../../lib/roadmap/slides");
const { withBrowser } = await import("../../lib/ingest/browser");

const COURSE = "c_checks0001";
beforeEach(async () => {
  fake.reset();
  await db.delete(checks);
  for (const m of ["log", "warn", "error"] as const) if (!process.env.LOUD) vi.spyOn(console, m).mockImplementation(() => {});
});

const articles = [{ title: "Tide", url: "https://en.wikipedia.org/wiki/Tide", text: "A tidal day is the time the Moon takes to return to the same meridian. The tidal day lasts 24 hours and 50 minutes. High tides are 12 hours and 25 minutes apart." }];
const section = (title: string, point = `About ${title}.`, template: Section["template"] = "concept_bullets"): Section => ({ title, point, template });
const unit = (title: string, ...sections: Section[]) => ({ title, about: `You can explain ${title}.`, sections });
const plan = () => ({
  units: [unit("Two tides a day", section("The Moon pulls the water"), section("A day on the Moon lasts 24 hours 50 minutes"), section("Why there are two")), unit("Big tides", section("Sun and Moon in line"), section("Sun and Moon at right angles"))],
  used: [],
});
const finding = (over: object = {}) => ({ at: "1.2", part: "title", says: "A lunar day is 24 h 50 min", quote: "The tidal day lasts 24 hours and 50 minutes.", why: "That is the tidal day, not a day on the Moon.", instead: "A tidal day lasts 24 hours 50 minutes", ...over });
const settle = (firstUnit: string[] | null = null) => settlePlan(plan(), { articles, firstUnit, affinityKey: "t", courseId: COURSE });

describe("a plan against its articles", () => {
  it("writes a false title again and looks at that line once more", async () => {
    fake.script.map_plan = (_, nth) => JSON.stringify({ wrong: nth === 0 ? [finding()] : [] });
    const done = await settle();
    expect(done.outcome).toBe("fixed");
    expect(done.plan.units[0].sections[1].title).toBe("A tidal day lasts 24 hours 50 minutes");
    expect(done.plan.units[1]).toEqual(plan().units[1]);
    const second = fake.calls[1].user.split("The plan:")[1];
    expect(second).toContain("1.2 title: A tidal day lasts");
    expect(second).not.toContain("1.1 title");
    expect(await db.select().from(checks)).toMatchObject([{ kind: "plan", courseId: COURSE, verdict: "wrong", outcome: "fixed", calls: 2, before: "1.2 title: A day on the Moon lasts 24 hours 50 minutes" }]);
  });
  it("leaves a slide out when its new wording is false too, but never leaves a unit with too few", async () => {
    fake.script.map_plan = () => JSON.stringify({ wrong: [finding({ quote: "" }), finding({ at: "2.1", quote: "", instead: "Still false" })] });
    const { plan: now, outcome } = await settle();
    expect(outcome).toBe("left_out");
    expect(now.units[0].sections.map((s) => s.title)).toEqual(["The Moon pulls the water", "Why there are two"]);
    expect(now.units[1].sections).toHaveLength(2);
  });
  it("keeps the titles our own list of courses decided, and notes what is wrong with one", async () => {
    fake.script.map_plan = () => JSON.stringify({ wrong: [finding()] });
    const done = await settle(plan().units[0].sections.map((s) => s.title));
    expect(done).toMatchObject({ outcome: "noted", plan: plan() });
    expect(fake.calls).toHaveLength(1);
  });
  it("doesn't believe a quotation that is in no article, or a line that isn't in the plan", () => {
    expect(usable([finding(), finding({ quote: "The tidal  day lasts 24 hours, and 50 minutes" }), finding({ quote: "The Moon turns once a month." }), finding({ at: "4.1" }), finding({ part: "about" })] as never, plan(), articles)).toHaveLength(2);
  });
  it("drops a correction that would break the plan's own rules, and takes the slide out instead", async () => {
    fake.script.map_plan = (_, nth) => JSON.stringify({ wrong: nth === 0 ? [finding({ instead: "Why there are two" })] : [] });
    expect((await settle()).plan.units[0].sections.map((s) => s.title)).toEqual(["The Moon pulls the water", "Why there are two"]);
  });
  it("keeps the plan when it can't be checked", async () => {
    fake.script.map_plan = () => new Error("402 no money");
    expect(await settle()).toMatchObject({ verdict: "unchecked", outcome: "kept", plan: plan() });
  });
  it("gives up in time when the model hangs, so the step that makes the plan doesn't end with it", async () => {
    fake.script.map_plan = (o) => new Promise<string>((_, no) => {
      const giveUp = () => no(new Error("given up"));
      if (o.signal!.aborted) giveUp();
      else o.signal!.addEventListener("abort", giveUp);
    });
    expect(await settlePlan(plan(), { articles, firstUnit: null, affinityKey: "t", courseId: COURSE, withinMs: 50 })).toMatchObject({ verdict: "unchecked", outcome: "kept", plan: plan() });
  });
  it("notes a line that is false twice in a unit with no slide to spare", async () => {
    fake.script.map_plan = () => JSON.stringify({ wrong: [finding({ at: "2.1", quote: "", instead: "Still false" })] });
    expect((await settle()).outcome).toBe("noted");
  });
  it("points out the numbers no article has, however they are written", () => {
    expect(strangeNumbers("In 1,500 km and 24 hours 50", [{ text: "1500 km, 24 h" }])).toEqual(["50"]);
  });
});

/* ---------- slides ---------- */

const svg = (label: string) => `<section data-slide class="concept_diagram" lang="en"><h1>Light bends towards the upright in water</h1><div class="body">
<svg viewBox="0 0 1000 600" role="img"><title>A ray going into water</title><rect x="50" y="300" width="900" height="260" class="fill-1"/><line x1="200" y1="60" x2="500" y2="300" class="stroke-2"/><line x1="500" y1="300" x2="600" y2="540" class="stroke-2"/><text x="520" y="280">${label}</text></svg>
<ul class="points"><li><h3>In air</h3><p>Light is fast.</p></li><li><h3>In water</h3><p>Light is slower.</p></li></ul></div>
<!-- summary: How light bends. --></section>`;
const flow = `<section data-slide class="concept_diagram" lang="en"><h1>Light bends towards the upright in water</h1><div class="body">
<figure><div class="flow"><div class="box" id="a"><b>Light in air</b></div><div class="box" id="b"><b>Light in water</b></div><div class="box" id="c"><b>Path turns</b></div><ul class="arrows"><li data-from="a" data-to="b">slows down</li><li data-from="b" data-to="c"></li></ul></div></figure></div>
<!-- summary: Light slows down and bends. --></section>`;
const question = (b: string) => `<section data-slide class="check_question" lang="en"><h1>Light bends towards the upright in water</h1><div class="body"><p class="question">What happens to light in water?</p><div class="options">
<details class="right"><summary>It slows down</summary><p>Yes, it does.</p></details><details><summary>${b}</summary><p>No, look at the slide before.</p></details><details><summary>It stops</summary><p>Then no light would reach the fish.</p></details></div></div><!-- summary: A question. --></section>`;
const FALSE = { what: "The ray in water leans away from the upright.", why: "Light bends towards the upright when it enters water.", fix: "Draw the lower ray steeper." };
const looks = (...found: object[][]) => (_: unknown, nth: number) => JSON.stringify({ shows: "A ray.", wrong: found[Math.min(nth, found.length - 1)] });
const POINT = "Light slows down in water, so its path turns towards the upright.";
const run = (template: Section["template"]) => {
  const u = { n: 1, title: "Light", sections: [section("Light bends towards the upright in water", POINT, template), section("Another")] };
  return withBrowser((browser) => makeSlide(browser, { courseId: COURSE, brief: { title: "Light", audience: "adults", language: "en", searches: [] }, articles, units: [{ ...u, about: "" }] }, u, 0));
};

describe("a course's slide, looked at before it is kept", () => {
  it("goes to a model that sees, as a picture, and stays as it is when it holds", async () => {
    fake.script.map_slide = () => svg("ray");
    fake.script.router = looks([]);
    const made = await run("concept_diagram");
    expect(made).toMatchObject({ fallback: false, repairs: 0 });
    expect(fake.of("router")).toHaveLength(1);
    expect(fake.of("router")[0].picture).toMatch(/^data:image\/webp;base64,/);
    expect(fake.of("router")[0].system).toBe(fake.of("map_slide")[0].system); // the cached articles serve the check too
    expect(await db.select().from(checks)).toMatchObject([{ kind: "slide", verdict: "holds", outcome: "kept", calls: 1, before: null }]);
  }, 120_000);
  it("is repaired with what is false, and looked at again", async () => {
    fake.script.map_slide = () => svg("first try");
    fake.script.repair = () => svg("put right");
    fake.script.router = looks([FALSE], []);
    const made = await run("concept_diagram");
    expect(fake.of("repair")[0].user).toContain(FALSE.why);
    expect(made!.html).toContain("put right");
    expect(await db.select().from(checks)).toMatchObject([{ verdict: "wrong", outcome: "fixed", before: expect.stringContaining("first try") }]);
  }, 120_000);
  it("is told with boxes and arrows when the drawing is still false", async () => {
    fake.script.map_slide = () => svg("one");
    fake.script.repair = (_, nth) => (nth === 0 ? svg("two") : flow);
    fake.script.router = looks([FALSE], [FALSE], []);
    const made = await run("concept_diagram");
    expect(made!.html).toContain("slows down");
    expect(made!.html).not.toMatch(/\btwo\b/);
    expect(await db.select().from(checks)).toMatchObject([{ outcome: "redrawn" }]);
  }, 120_000);
  it("becomes the plan's own point when nothing true came of it, without the false words", async () => {
    fake.script.map_slide = () => svg("false words");
    fake.script.repair = () => svg("false words");
    fake.script.router = looks([FALSE]);
    const made = await run("concept_diagram");
    expect(made!.fallback).toBe(true);
    expect(made!.html).toContain("its path turns towards the upright");
    expect(made!.html).not.toContain("false words");
    expect(await db.select().from(checks)).toMatchObject([{ outcome: "plain" }]);
  }, 120_000);
  it("is left out when it is a question with two right answers, twice", async () => {
    fake.script.map_slide = () => question("It gets slower");
    fake.script.repair = () => question("Its speed drops");
    fake.script.router = () => JSON.stringify({ questions: [{ question: 1, because: "Both say the same.", fits: [1, 2, 3] }] });
    expect(await run("check_question")).toBeNull();
    expect(fake.of("repair")[0].user).toContain("More than one answer can be right");
    expect(fake.of("router")[0].picture).toBeNull();
    expect(await db.select().from(checks)).toMatchObject([{ outcome: "left_out" }]);
  }, 120_000);
});
