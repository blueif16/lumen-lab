import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerAction, fake, planJson, slidePlan, slidesAction } from "./fake-model";

vi.mock("../../lib/fireworks", () => import("./fake-model"));
const { runRouter } = await import("../../lib/router");

const input = { label: "4", title: "Osmosis", selection: { kind: "slide" as const, text: "" }, preset: null, question: "Why?" };

async function route(over: Partial<typeof input> | { preset: "quiz" | "visual" | "why" } = {}) {
  const log: string[] = [];
  const result = await runRouter(
    { system: "S", input: { ...input, ...over }, affinityKey: "k", eventId: "e", packVersion: 1, gate: (run) => run() },
    {
      onStatus: (l) => log.push(`status ${l}`),
      onAnswer: (a) => log.push(`answer ${a.maxWords}`),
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
