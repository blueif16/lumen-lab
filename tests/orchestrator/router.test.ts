import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterInput } from "../../lib/prompts/build";
import { FORMATS, type Format, type TemplateName } from "../../lib/types";
import { answerAction, fake, planJson, slidePlan, slidesAction } from "./fake-model";

vi.mock("../../lib/fireworks", () => import("./fake-model"));
const { givenTitle, planDirect, runRouter } = await import("../../lib/router");

const input: RouterInput = {
  label: "4", title: "Osmosis", selection: { kind: "slide", text: "" }, preset: null, question: "Why?", formats: [...FORMATS], off: [],
};

async function route(over: Partial<RouterInput> = {}) {
  const log: string[] = [];
  const result = await runRouter(
    { system: "S", input: { ...input, ...over }, affinityKey: "k", eventId: "e", packVersion: 1, gate: (run) => run() },
    {
      onStatus: (l) => log.push(`status ${l}`),
      onAnswer: (a) => log.push(`answer ${a.maxWords}`),
      onShow: (a) => log.push(`show ${a.brief}`),
      onSlide: (s) => log.push(`slide ${s.key}${s.dependsOn ? `<-${s.dependsOn}` : ""}`),
    },
  );
  return { log, ...result };
}

beforeEach(() => fake.reset());

describe("runRouter", () => {
  it("hands over the status line, then each part, and returns the same plan", async () => {
    const plan = planJson("Working", answerAction("b", 90), slidesAction(slidePlan("a", "A"), slidePlan("b", "B", "a")));
    fake.script.router = () => plan;
    const r = await route();
    expect(r.log).toEqual(["status Working", "answer 90", "slide a", "slide b<-a"]);
    expect(r.plan).toEqual(JSON.parse(plan));
    expect(r.source).toBe("model");
    expect(fake.calls).toHaveLength(1);
  });

  it("starts nothing beyond three slides", async () => {
    fake.script.router = () => planJson("x", slidesAction(...["a", "b", "c", "d", "e"].map((k) => slidePlan(k, `Title ${k}`))));
    const r = await route();
    expect(r.log).toEqual(["status x", "slide a", "slide b", "slide c"]);
    expect(fake.calls).toHaveLength(1);
  });

  it("puts a slide after the one it depends on, whichever the model wrote first", async () => {
    fake.script.router = () => planJson("x", slidesAction(slidePlan("a", "A", "b"), slidePlan("b", "B")));
    expect((await route()).log).toEqual(["status x", "slide b", "slide a<-b"]);
  });

  it.each([
    ["a missing slide", [slidePlan("a", "A", "zzz")], ["slide a"]],
    ["itself", [slidePlan("a", "A", "a")], ["slide a"]],
    ["a circle", [slidePlan("a", "A", "b"), slidePlan("b", "B", "a")], ["slide a", "slide b<-a"]],
    ["a circle of three", [slidePlan("a", "A", "c"), slidePlan("b", "B", "a"), slidePlan("c", "C", "b")], ["slide a", "slide b<-a", "slide c<-b"]],
    ["a slide over the limit", [slidePlan("a", "A"), slidePlan("b", "B"), slidePlan("c", "C", "d"), slidePlan("d", "D")], ["slide a", "slide b", "slide c"]],
  ])("drops a dependency on %s", async (_name, slides, expected) => {
    fake.script.router = () => planJson("x", slidesAction(...slides));
    expect((await route()).log.slice(1)).toEqual(expected);
  });

  it("gives two slides with the same key their own keys, and drops a repeated title", async () => {
    fake.script.router = () => planJson("x", slidesAction(slidePlan("a", "A"), slidePlan("a", "B"), slidePlan("c", "a.")));
    expect((await route()).log.slice(1)).toEqual(["slide a", "slide a2"]);
  });

  it("keeps the word limit in range and starts one answer at most", async () => {
    fake.script.router = () => planJson("x", answerAction("b", 5000), answerAction("again", 50));
    expect((await route()).log.slice(1)).toEqual(["answer 160"]);
  });

  it("retries once after a broken reply and never starts a part twice", async () => {
    const full = planJson("First", answerAction(), slidesAction(slidePlan("a", "A"), slidePlan("b", "B")));
    fake.script.router = (_o, nth) => (nth === 0 ? full.slice(0, full.indexOf('"key":"b"')) : full.replace("First", "Second"));
    const r = await route();
    expect(r.log).toEqual(["status First", "answer 80", "slide a", "slide b"]);
    expect(r.source).toBe("retry");
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1].system).toBe(fake.calls[0].system);
    expect(fake.calls[1].user.startsWith(fake.calls[0].user)).toBe(true);
    expect(fake.calls[1].user).toContain('the answer; slide "a" (A)');
  });

  it("keeps what had started when the retry breaks too", async () => {
    const full = planJson("x", answerAction(), slidesAction(slidePlan("a", "A")));
    fake.script.router = () => full.slice(0, full.indexOf('"slides"'));
    const r = await route();
    expect(r.log).toEqual(["status x", "answer 80"]);
    expect(fake.calls).toHaveLength(2);
    expect(r.plan.actions).toHaveLength(1);
  });

  it.each([
    ["nonsense", () => "I can't do that."],
    ["no actions", () => planJson("x")],
    ["an unknown template", () => planJson("x", slidesAction({ ...slidePlan("a", "A"), template: "poster" }))],
  ])("falls back to the button's plan after two replies with %s", async (_name, reply) => {
    fake.script.router = reply;
    const quiz = await route({ preset: "quiz" });
    expect(quiz.source).toBe("preset");
    expect(fake.calls).toHaveLength(2);
    expect(quiz.log.filter((l) => l.startsWith("status"))).toHaveLength(1);
    expect(quiz.plan.actions).toMatchObject([{ type: "slides", slides: [{ template: "check_question", dependsOn: null }] }]);
    expect((await route({ preset: "visual" })).plan.actions).toMatchObject([{ slides: [{ template: "concept_diagram" }] }]);
    expect((await route()).plan.actions).toMatchObject([{ type: "answer" }]);
  });

  it("goes straight to the fallback when the call itself failed, because callModel has already retried", async () => {
    fake.script.router = () => new Error("503");
    const r = await route({ preset: "why" });
    expect(fake.calls).toHaveLength(1);
    expect(r.plan.actions).toMatchObject([{ type: "answer" }]);
  });
});

const without = (...off: Format[]) => ({ off, formats: FORMATS.filter((f) => !off.includes(f)) });
const game = (template: TemplateName) => ({ ...slidePlan("a", "A"), template });
const offer = (...formats: Format[]) => ({ type: "offer", question: "Which?", options: formats.map((format) => ({ format, label: `The ${format}` })) });

describe("formats", () => {
  it("shows something on the slide the student is on", async () => {
    fake.script.router = () => planJson("Showing it", { type: "show", brief: "Go over the arrows." });
    const r = await route();
    expect(r.log).toEqual(["status Showing it", "show Go over the arrows."]);
    expect(r.plan.actions).toEqual([{ type: "show", brief: "Go over the arrows." }]);
  });

  it("tells the router what it may use, and what the student switched off", async () => {
    fake.script.router = () => planJson("x", answerAction());
    await route();
    await route(without("order"));
    const [all, some] = fake.calls.map((c) => c.user);
    expect(all).toContain('"order"');
    expect(all).not.toContain("switched off");
    expect(JSON.parse(some.split("\n\n")[0].slice("ROLE: router\n".length)).formats).not.toContain("order");
    expect(some).toContain('switched off: order ("Put in order")');
    expect(fake.calls[1].system).toBe(fake.calls[0].system);
  });

  it.each<[TemplateName, Format[], string]>([
    ["game_order", ["order"], "game_sort"],
    ["game_gap", ["gap"], "game_match"],
    ["game_gap", ["gap", "match"], "game_label"],
    ["check_question", ["question"], "pop_quiz"],
    ["concept_diagram", ["drawing", "show"], "worked_example"],
    ["pop_quiz", [], "pop_quiz"],
  ])("makes %s, with %j switched off, into the nearest thing that's on", async (template, off, made) => {
    fake.script.router = () => planJson("x", slidesAction(game(template)));
    const r = await route(without(...off));
    expect(r.plan.actions).toMatchObject([{ type: "slides", slides: [{ title: "A", template: made }] }]);
    expect(r.log).toEqual(["status x", "slide a"]);
  });

  it("answers in writing when the whole group is off, and shows on the slide instead of drawing when that's nearest", async () => {
    fake.script.router = () => planJson("x", slidesAction(game("pop_quiz")));
    expect((await route(without("question", "pop_quiz"))).plan.actions).toMatchObject([{ type: "answer", brief: "About A." }]);
    expect((await route(without("question", "pop_quiz"))).source).toBe("model");
    fake.script.router = () => planJson("x", slidesAction(game("concept_diagram")));
    expect((await route(without("drawing"))).plan.actions).toEqual([{ type: "show", brief: "About A." }]);
    fake.script.router = () => planJson("x", { type: "show", brief: "b" });
    const drawn = await route(without("show"));
    expect(drawn.plan.actions).toMatchObject([{ type: "slides", slides: [{ template: "concept_diagram", brief: "b" }] }]);
    expect(givenTitle((drawn.plan.actions[0] as { slides: { title: string }[] }).slides[0].title, input.title)).toBeNull();
  });

  it("keeps an offer only with its answer, and with two things that are on", async () => {
    const reply = (...actions: unknown[]) => { fake.script.router = () => planJson("x", ...actions); };
    reply(answerAction(), offer("sort", "match", "answer"));
    expect((await route()).plan.actions).toMatchObject([{ type: "answer" }, { type: "offer", options: [{ format: "sort" }, { format: "match" }] }]);
    expect((await route(without("sort"))).plan.actions).toMatchObject([{ type: "answer" }]);
    reply(offer("sort", "drawing"));
    expect((await route()).plan.actions).toMatchObject([{ type: "answer" }, { type: "offer" }]);
    reply(answerAction(), offer("sort", "drawing"), slidesAction(slidePlan("a", "A")));
    expect((await route()).plan.actions).toMatchObject([{ type: "answer" }, { type: "slides" }]);
  });

  it("makes exactly the format the student chose, without a model", () => {
    const made = (format: Format, formats: Format[] = [...FORMATS], seen: string | null = null) => {
      const hooks = { onStatus: () => {}, onAnswer: () => {}, onShow: () => {}, onSlide: () => {} };
      return planDirect({ question: "How?", preset: null, format }, seen, input.title, formats, hooks).plan;
    };
    const kinds = FORMATS.map((f) => made(f).actions.map((a) => (a.type === "slides" ? a.slides[0].template : a.type)));
    expect(kinds).toEqual([
      ["answer"], ["show"], ["concept_bullets"], ["comparison"], ["concept_diagram"], ["worked_example"],
      ["check_question"], ["pop_quiz"], ["game_order"], ["game_sort"], ["game_match"], ["game_gap"], ["game_label"],
    ]);
    expect(fake.calls).toHaveLength(0);
    expect(made("order", without("order").formats).actions).toMatchObject([{ slides: [{ template: "game_sort" }] }]);
    expect(JSON.stringify(made("drawing", undefined, 'Slide 4.a, "Water": It flows.').actions)).toContain("want it another way: Slide 4.a");
  });
});
