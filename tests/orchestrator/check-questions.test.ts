// A question is answered without its key before a student gets it: what a disagreement says, and what becomes of the step.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Target } from "../../lib/types";
import { fake, say, tick } from "./fake-model";

vi.mock("../../lib/fireworks", () => import("./fake-model"));

const { checkQuestions, disagreement, noCost, questionGuard, questionOf } = await import("../../lib/agents/check");
const { checks, db } = await import("../../lib/db");
type NewStep = import("../../lib/agents/lesson").NewStep;
type Checked = import("../../lib/agents/check").QuestionChecked;

const call = { system: "SYSTEM", affinityKey: "c:s" };
const option = (label: string, right = false) => ({ label, right, reply: `About ${label}.` });
const step = (over: Partial<NewStep> = {}): NewStep => ({ say: "Rain fills the tank.", move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, anchors: [], ...over });
const asking = (question: string, options: ReturnType<typeof option>[]): NewStep => step({ say: question, act: { type: "choose", options } });

/** What the solver would answer: the numbers of the options with these words, as it is shown them. */
const solve = (user: string, ...labels: string[]) => {
  const shown = [...user.split("\n## Question")[1].matchAll(/^(\d+)\. (.*)$/gm)];
  return JSON.stringify({ answers: [{ n: 1, because: "Slide 2 says so.", fits: shown.filter((m) => labels.includes(m[2])).map((m) => Number(m[1])) }] });
};

beforeEach(() => {
  fake.reset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a question answered blind", () => {
  const q = { ask: "Which valves are shut?", options: ["All four", "The two at the exits", "None"], right: [1] };

  it("never shows which answer is marked right, nor its place in the writer's order", async () => {
    fake.script.router = (o) => solve(o.user, "The two at the exits");
    expect(await checkQuestions(call, [q], "Slide 4")).toEqual([{ verdict: "holds" }]);
    const [{ system, user, eventId }] = fake.calls;
    expect(system).toBe("SYSTEM"); // the session's own prompt, so it comes out of the cache
    expect(user).not.toMatch(/"right"|marked as right/);
    expect(eventId).toBeUndefined();
    // The writer puts the right one second. Over several questions it must not stay there.
    const places = new Set<string>();
    for (const x of ["a", "b", "c", "d", "e", "f"]) {
      await checkQuestions(call, [{ ask: "?", options: [`${x}1`, `${x}2`, `${x}3`], right: [1] }], "Slide 1");
      places.add(new RegExp(`^(\\d)\\. ${x}2$`, "m").exec(fake.calls.at(-1)!.user)![1]);
    }
    expect(places.size).toBeGreaterThan(1);
  });

  it("says what is wrong with the key: another answer, two answers, or none", () => {
    expect(disagreement(q, [1], "")).toBeNull();
    expect(disagreement(q, [0], "Pressure isn't high enough yet.")).toMatch(/"All four" came out right, and not "The two at the exits".*Pressure isn't high/);
    expect(disagreement(q, [0, 1], "")).toMatch(/More than one answer can be right: "All four" as well as "The two at the exits"/);
    expect(disagreement(q, [], "")).toMatch(/none of the answers came out right/);
    expect(disagreement(q, [7], "")).toMatch(/none of the answers/); // a number that isn't there is no answer
  });

  it("doesn't take a check that failed for a question that holds", async () => {
    fake.script.router = () => new Error("timed out");
    const cost = noCost();
    expect(await checkQuestions(call, [q, q], "Slide 4", [], cost)).toEqual([{ verdict: "unchecked", reason: "timed out" }, { verdict: "unchecked", reason: "timed out" }]);
    expect(cost.calls).toBe(1);
  });
});

describe("the question in a step", () => {
  const box = (n: number, text: string, bbox: Target["bbox"], kind: Target["kind"] = "box"): Target => ({ n, text, kind, bbox });
  const targets = [
    box(1, "Which model came first?", [0, 0, 1, 0.1], "title"), box(2, "May 2024 Octo", [0.1, 0.3, 0.3, 0.6]), box(3, "Octo", [0.15, 0.4, 0.25, 0.5], "label"),
    box(4, "Oct 2024 π0", [0.5, 0.3, 0.7, 0.6]), box(5, "Play", [0.9, 0.9, 1, 1], "control"),
  ];
  it("is the thing to tap among everything on the slide, and a label counts as the box it lies in", () => {
    const q = questionOf(step({ say: "Tap the first one.", pace: "click", check: { n: 2, right: "Yes.", wrong: "No." } }), targets)!;
    expect(q.options).toEqual(["Which model came first?", "May 2024 Octo", "Octo", "Oct 2024 π0"]);
    expect(q.right).toEqual([1, 2]);
    expect(disagreement(q, [2], "")).toBeNull();
    expect(disagreement(q, [1, 3], "")).toMatch(/"Oct 2024 π0" as well as/);
  });
  it("is nothing for a step that only says something, or asks for their own words", () => {
    expect(questionOf(step(), targets)).toBeNull();
    expect(questionOf(step({ act: { type: "reply" } }), targets)).toBeNull();
  });
});

describe("watching a lesson's questions", () => {
  const bad = asking("Which writes a fixed number of tokens?", [option("FAST"), option("Bins", true)]);
  const good = say("Which writes one token for each joint?", { act: { type: "choose", options: [option("FAST"), option("Bins", true)] } });
  const guarded = (done: Checked[]) => questionGuard(call, { label: "2", targets: [], playing: false, onChecked: (c) => done.push(c) });

  it("lets every other step through without waiting, also while a question is being checked", async () => {
    let answer!: (s: string) => void;
    fake.script.router = () => new Promise<string>((r) => { answer = r; });
    const done: Checked[] = [];
    const guard = guarded(done);
    const plain = step();
    expect(await guard(plain)).toBe(plain);
    const held = guard(bad);
    expect(await guard(step({ say: "And on." }))).toMatchObject({ say: "And on." });
    await tick();
    expect(fake.calls).toHaveLength(1); // it began when the question was written
    expect(fake.calls[0].user).toContain("- Rain fills the tank.");
    answer(solve(fake.calls[0].user, "Bins"));
    expect(await held).toBe(bad);
    expect(done).toMatchObject([{ verdict: "holds", outcome: "kept", cost: { calls: 1 } }]);
  });

  it("has a question that doesn't hold written again with the reason, and checks that one too", async () => {
    fake.script.router = (o, n) => (n === 0 ? solve(o.user, "FAST", "Bins") : solve(o.user, "Bins"));
    fake.script.lesson_change = () => JSON.stringify({ steps: [good] });
    const done: Checked[] = [];
    expect(await guarded(done)(bad)).toMatchObject({ say: "Which writes one token for each joint?" });
    expect(fake.of("lesson_change")[0].user).toMatch(/More than one answer can be right: "FAST" as well as "Bins"/);
    expect(done).toMatchObject([{ verdict: "wrong", outcome: "fixed", cost: { calls: 3 } }]);
    // The record keeps the question as it was, and says whose session it was in.
    await vi.waitFor(async () => expect(await db.select().from(checks).where(eq(checks.outcome, "fixed"))).toMatchObject([
      { kind: "question", courseId: "c", sessionId: "s", verdict: "wrong", calls: 3, before: expect.stringContaining("FAST"), about: expect.stringContaining("Slide 2: ") }]));
  });

  it("leaves it out when it's still wrong, or comes back without a question", async () => {
    fake.script.router = (o) => solve(o.user, "FAST");
    fake.script.lesson_change = () => JSON.stringify({ steps: [good] });
    const done: Checked[] = [];
    expect(await guarded(done)(bad)).toBeNull();
    fake.script.lesson_change = () => JSON.stringify({ steps: [say("Never mind.")] });
    expect(await guarded(done)(bad)).toBeNull();
    expect(done.map((d) => d.outcome)).toEqual(["left_out", "left_out"]);
  });

  it("keeps a question that couldn't be checked, and says nothing about a game that is still being played", async () => {
    fake.script.router = () => new Error("503");
    const done: Checked[] = [];
    expect(await guarded(done)(bad)).toBe(bad);
    expect(done).toMatchObject([{ verdict: "unchecked", outcome: "kept" }]);
    fake.calls = [];
    expect(await questionGuard(call, { label: "2", targets: [], playing: true })(bad)).toBe(bad);
    expect(fake.calls).toEqual([]);
  });
});
