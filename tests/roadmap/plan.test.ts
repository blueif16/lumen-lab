import "./setup";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Stands in for the model: each call takes the next reply.
const replies: string[] = [];
const asked: { role: string; user: string; system: string }[] = [];
vi.mock("../../lib/fireworks", () => ({
  callModel: async (call: { role: string; user: string; system: string }) => {
    asked.push(call);
    return { text: replies.shift() ?? "{}", record: { status: "ok" } };
  },
}));

const { checkBrief, checkPlan, makePlan, MapError, readBrief, toPlan } = await import("../../lib/roadmap/plan");
const { cutArticle } = await import("../../lib/roadmap/material");
const { p0Part, mapTemplatesMd, slideSystem, slideUser } = await import("../../lib/prompts/maps");

const section = (title: string, template = "concept_bullets") => ({ title, point: `What ${title} is about.`, template });
const unit = (title: string, ...sections: string[]) => ({ title, about: `You can explain ${title}.`, sections: sections.map((s) => section(s)) });
const good = { units: [unit("Inside a volcano", "What is a volcano?", "Magma and lava", "Why magma rises"), unit("Where volcanoes are", "Plates", "Hotspots", "The Ring of Fire")], used: [1] };
const articles = [{ title: "Volcano", url: "https://en.wikipedia.org/wiki/Volcano", text: "A volcano is…" }, { title: "Volcano (film)", url: "https://x", text: "A film." }];
const brief = { title: "How volcanoes work", audience: "children of about 9", language: "en", searches: ["Volcano"] };

beforeEach(() => { replies.length = 0; asked.length = 0; });

describe("checking a plan", () => {
  it("passes a good plan", () => expect(checkPlan(good, 2)).toEqual([]));
  it("finds too few units, slides that repeat a title, templates that don't exist and articles that aren't there", () => {
    const bad = {
      units: [{ ...unit("One", "Same idea", "Same  idea!", "Three"), sections: [section("Same idea"), section("same idea!"), section("Third", "pop_quiz")] }],
      used: [3],
    };
    const problems = checkPlan(bad, 2).join("\n");
    expect(problems).toMatch(/units: plan 3 to 8 units, not 1/);
    expect(problems).toMatch(/sections\[1\]\.title: "same idea!" is already the title of units\[0\]\.sections\[0\]/);
    expect(problems).toMatch(/sections\[2\]\.template: one of concept_bullets/);
    expect(problems).toMatch(/used: 3 isn't the number of an article/);
  });
  it("allows a check question only as the last slide of a unit", () => {
    const p = { units: [{ ...unit("A", "x"), sections: [section("Q", "check_question"), section("B"), section("C")] }, unit("B", "d", "e", "f")], used: [] };
    expect(checkPlan(p, 0).join()).toMatch(/check_question can only be the last slide/);
  });
  it("holds unit 1 of a catalog entry to its titles", () => {
    expect(checkPlan(good, 2, ["What is a volcano?", "Magma and lava", "Why magma rises"])).toEqual([]);
    expect(checkPlan(good, 2, ["Something else", "Magma and lava", "Why magma rises"]).join()).toMatch(/must be exactly these/);
  });
  it("keeps only the articles the plan used, and tidies the words", () => {
    const plan = toPlan({ ...good, units: [{ ...good.units[0], title: "  Inside   a volcano " }, good.units[1]] }, articles);
    expect(plan.used.map((a) => a.title)).toEqual(["Volcano"]);
    expect(plan.units[0].title).toBe("Inside a volcano");
    expect(plan.units[0].sections[0]).toEqual({ title: "What is a volcano?", point: "What What is a volcano? is about.", template: "concept_bullets" });
  });
});

describe("asking the model", () => {
  it("reads the brief, and null when it isn't something a course can teach", async () => {
    replies.push(JSON.stringify({ teachable: true, title: " How volcanoes work ", audience: "children of about 9", language: "EN", searches: ["Volcano", "Volcano", " Magma "] }));
    expect(await readBrief("volcanoes for my 9 year old", "t")).toEqual({ title: "How volcanoes work", audience: "children of about 9", language: "en", searches: ["Volcano", "Magma"] });
    expect(asked[0]).toMatchObject({ role: "map_plan", user: expect.stringContaining("volcanoes for my 9 year old") });
    replies.push(JSON.stringify({ teachable: false, title: "", audience: "", language: "", searches: [] }));
    expect(await readBrief("asdfgh", "t")).toBeNull();
  });
  it("asks once more with what was wrong, then gives up with words the student can read", async () => {
    replies.push("not json", JSON.stringify(good));
    expect((await makePlan({ topic: "volcanoes", brief, articles, firstUnit: null, affinityKey: "t" })).units).toHaveLength(2);
    expect(asked[1].user).toMatch(/Your last reply had these problems[\s\S]*wasn't JSON/);
    replies.push(JSON.stringify({ units: [], used: [] }), JSON.stringify({ units: [], used: [] }));
    const failed = makePlan({ topic: "volcanoes", brief, articles, firstUnit: null, affinityKey: "t" });
    await expect(failed).rejects.toBeInstanceOf(MapError);
    await expect(failed).rejects.toMatchObject({ student: expect.stringMatching(/didn't come together/) });
  });
  it("gives the plan the articles, numbered, and unit 1 when it is decided", async () => {
    replies.push(JSON.stringify(good));
    await makePlan({ topic: "volcanoes", brief, articles, firstUnit: ["What is a volcano?", "Magma and lava", "Why magma rises"], affinityKey: "t" });
    expect(asked[0].user).toContain("### [1] Volcano");
    expect(asked[0].user).toContain("### [2] Volcano (film)");
    expect(asked[0].user).toMatch(/Unit 1 is already decided[\s\S]*- Magma and lava/);
  });
  it("checks the brief's fields", () => {
    expect(checkBrief({ teachable: true, danger: false, title: "", audience: "", language: "english", searches: [""] })).toHaveLength(3);
    expect(checkBrief({ teachable: false, danger: false, title: "", audience: "", language: "", searches: [] })).toEqual([]);
  });
});

describe("the slide prompt", () => {
  it("is the same for every slide of a map, so the prompt cache serves them all, and says what is around each slide", () => {
    const units = [{ n: 1, ...toPlan(good, articles).units[0] }];
    const ctx = { brief, articles, units };
    expect(slideSystem(ctx)).toBe(slideSystem(ctx));
    expect(slideSystem(ctx)).toContain(p0Part("How slides and lessons read"));
    expect(slideSystem(ctx)).toContain("## ROLE: repair");
    expect(mapTemplatesMd()).not.toMatch(/game_sort|pop_quiz/);
    const user = slideUser(units[0], 1, "en");
    expect(JSON.parse(user.slice(user.indexOf("{"), user.lastIndexOf("}") + 1))).toMatchObject({ title: "Magma and lava", slide: "2 of 3", before: [expect.stringMatching(/^What is a volcano\?: /)], after: [expect.stringMatching(/^Why magma rises: /)] });
  });
});

describe("cutting an article", () => {
  it("drops the reading lists and cuts at the end of a paragraph", () => {
    const text = `Intro paragraph.\n\n== History ==\nIt began.\n\n=== Early ===\nOld times.\n\n== See also ==\nA list.\n\n=== More ===\nMore list.\n\n== References ==\nRefs.`;
    expect(cutArticle(text, 1000)).toBe("Intro paragraph.\n\n== History ==\nIt began.\n\n=== Early ===\nOld times.");
    const long = `${"A sentence here. ".repeat(50)}\n\n${"B ".repeat(400)}`;
    const cut = cutArticle(long, 1000);
    expect(cut.length).toBeLessThanOrEqual(1004);
    expect(cut.endsWith("[…]")).toBe(true);
  });
});
