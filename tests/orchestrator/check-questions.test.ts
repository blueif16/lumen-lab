// A question is answered without its key before a student gets it: what a disagreement says, and what becomes of the step.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Target } from "../../lib/types";
import { fake, say, tick } from "./fake-model";

vi.mock("../../lib/model", () => import("./fake-model"));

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
  return JSON.stringify({ questions: [{ question: 1, because: "Slide 2 says so.", fits: shown.filter((m) => labels.includes(m[2])).map((m) => Number(m[1])) }] });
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

  it("takes a game with many cards in parts, because one reply has no room for all of them", async () => {
    const cards = Array.from({ length: 8 }, (_, i) => ({ ask: `Where does card ${i} go?`, options: ["Left", "Right"], right: [i === 6 ? 1 : 0] }));
    // It says "Left" to everything, so only the seventh card's key is another one.
    fake.script.router = (o) => JSON.stringify({ questions: o.user.split("\n## Question ").slice(1).map((q, i) => ({ question: i + 1, because: "x", fits: [Number(/^(\d+)\. Left$/m.exec(q)![1])] })) });
    const verdicts = await checkQuestions(call, cards, "Slide 4");
    expect(verdicts.map((v) => v.verdict)).toEqual(["holds", "holds", "holds", "holds", "holds", "holds", "wrong", "holds"]);
    expect(fake.calls.map((c) => c.user.match(/^## Question /gm)!.length)).toEqual([4, 4]);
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
  it("knows what stands on the slide, also when they pick an answer: a slide he made has a case that no record has", async () => {
    const q = questionOf(asking("How many years lie between them?", [option("Less than one", true), option("Two")]), targets)!;
    expect(q.on).toEqual(["Which model came first?", "May 2024 Octo", "Octo", "Oct 2024 π0"]);
    fake.script.router = (o) => solve(o.user, "Less than one");
    expect(await checkQuestions(call, [q], "Slide 4.a")).toEqual([{ verdict: "holds" }]);
    const { user } = fake.calls[0];
    expect(user.indexOf("- May 2024 Octo")).toBeGreaterThan(0);
    expect(user.indexOf("- May 2024 Octo")).toBeLessThan(user.indexOf("## Question 1"));
  });
  it("takes a plus and a minus for two things, and two Hindi words that differ in a vowel sign", () => {
    const right = (a: string, b: string) => questionOf(step({ say: "Tap it.", pace: "click", check: { n: 1, right: "Yes.", wrong: "No." } }), [box(1, a, [0, 0, 0.1, 0.1]), box(2, b, [0.5, 0, 0.6, 0.1])])!.right;
    expect(right("+", "−")).toEqual([0]);
    expect(right("कि", "की")).toEqual([0]);
    expect(right("The heart", "the  heart.")).toEqual([0, 1]);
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

  /** In the middle of a lesson, where a question is held for its check. */
  const later = (done: Checked[], holdMs?: number) => {
    const guard = questionGuard(call, { label: "2", targets: [], playing: false, holdMs, onChecked: (c) => done.push(c) });
    void guard(step({ say: "Rain fills the tank." }));
    return guard;
  };

  it("has a question that doesn't hold written again with the reason, and checks that one too", async () => {
    fake.script.router = (o, n) => (n === 0 ? solve(o.user, "FAST", "Bins") : solve(o.user, "Bins"));
    fake.script.lesson_change = () => JSON.stringify({ steps: [good] });
    const done: Checked[] = [];
    expect(await later(done)(bad)).toMatchObject({ say: "Which writes one token for each joint?" });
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
    expect(await later(done)(bad)).toBeNull();
    fake.script.lesson_change = () => JSON.stringify({ steps: [say("Never mind.")] });
    expect(await later(done)(bad)).toBeNull();
    expect(done.map((d) => d.outcome)).toEqual(["left_out", "left_out"]);
  });

  it("keeps a question that couldn't be checked, and says nothing about a game that is still being played", async () => {
    fake.script.router = () => new Error("503");
    const done: Checked[] = [];
    expect(await later(done)(bad)).toBe(bad);
    expect(done).toMatchObject([{ verdict: "unchecked", outcome: "kept" }]);
    fake.calls = [];
    expect(await questionGuard(call, { label: "2", targets: [], playing: true })(bad)).toBe(bad);
    expect(fake.calls).toEqual([]);
  });

  /** The model takes the call and never answers. */
  const never = (o: { signal?: AbortSignal }) => new Promise<string>((_, no) => {
    const giveUp = () => no(new Error("given up"));
    if (o.signal?.aborted) giveUp(); // a busy machine may get here only after the time is over
    else o.signal?.addEventListener("abort", giveUp);
  });

  it("holds a question only for so long when the model hangs: one nobody could check goes out, one found wrong doesn't", async () => {
    fake.script.router = never;
    const done: Checked[] = [];
    expect(await later(done, 60)(bad)).toBe(bad);
    fake.script.router = (o) => solve(o.user, "FAST");
    fake.script.lesson_change = never;
    expect(await later(done, 60)(bad)).toBeNull();
    expect(done.map((d) => [d.verdict, d.outcome])).toEqual([["unchecked", "kept"], ["wrong", "left_out"]]);
  });

  it("never holds the first step of a lesson, also when that is a question", async () => {
    fake.script.router = never;
    const guard = questionGuard(call, { label: "2", targets: [], playing: false, holdMs: 60 });
    const first = guard(bad);
    expect(await Promise.race([first, tick(20).then(() => "late")])).toBe(bad);
    const next = step({ say: "And on." });
    expect(await guard(next)).toBe(next); // nobody could say that the question was wrong
  });

  it("puts a first question right in the step after it, when it was wrong", async () => {
    fake.script.router = (o) => solve(o.user, "FAST");
    fake.script.lesson_change = () => JSON.stringify({ steps: [say("My question had a mistake: FAST is the one that writes fewer.")] });
    const done: Checked[] = [];
    const guard = guarded(done);
    expect(await guard(bad)).toBe(bad);
    expect(await guard(step({ say: "And on." }))).toMatchObject({ say: "My question had a mistake: FAST is the one that writes fewer." });
    expect(await guard(step({ say: "The end." }))).toMatchObject({ say: "The end." }); // said once
    const [{ user }] = fake.of("lesson_change");
    expect(user).toMatch(/"FAST" came out right, and not "Bins"/);
    expect(user).toContain("And on.");
    expect(done).toMatchObject([{ verdict: "wrong", outcome: "fixed", cost: { calls: 2 } }]);
  });

  it("goes on as written when nothing puts it right, and keeps that for us", async () => {
    fake.script.router = (o) => solve(o.user, "FAST");
    // Another question would have to be checked again, and there's nothing in front of it to do that behind.
    fake.script.lesson_change = () => JSON.stringify({ steps: [good] });
    const done: Checked[] = [];
    const guard = guarded(done);
    await guard(bad);
    expect(await guard(step({ say: "And on." }))).toMatchObject({ say: "And on." });
    expect(done).toMatchObject([{ verdict: "wrong", outcome: "noted" }]);
    // It was the only step there is.
    const alone: Checked[] = [];
    await questionGuard(call, { label: "2", targets: [], playing: false, holdMs: 30, onChecked: (c) => alone.push(c) })(bad);
    await vi.waitFor(() => expect(alone).toMatchObject([{ verdict: "wrong", outcome: "noted" }]));
  });

  it("holds every question of an answer, whose first step is out before", async () => {
    fake.script.router = (o) => solve(o.user, "FAST");
    fake.script.lesson_change = () => JSON.stringify({ steps: [say("Never mind.")] });
    expect(await questionGuard({ ...call, eventId: "e" }, { label: "2", targets: [], playing: false })(bad)).toBeNull();
  });
});
