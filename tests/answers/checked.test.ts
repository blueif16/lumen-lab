// An answer is compared with the course while it's being read: the real question, from startAsk to what is saved, with a
// scripted model. The scripts say what the check found; whether the real model finds it is for scripts/teaching-eval.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskEvent, AskStreamEvent, LessonStep } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake, liveJson, say, tick } from "../orchestrator/fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-answers-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { db, answers, sessions } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { startAsk } = await import("../../lib/orchestrator");

let sessionId = "", nodeId = "";
beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake.reset();
  const view = await lib.createSession("bio");
  sessionId = view.id;
  nodeId = view.nodes[2].id;
  await lib.warmedUp(sessionId);
  fake.calls = [];
});

type Found = { n: number; record?: string; holds?: "yes" | "beyond" | "no"; beyond?: string | null; fix?: string | null; open?: boolean };
/** The check's reply: what it found, and nothing wrong with the other steps it was asked about. */
const checkReply = (user: string, found: Found[]) => {
  const asked = /one entry for (?:step|each of the steps) ([\d, ]+)/.exec(user)![1].split(", ").map(Number);
  return JSON.stringify({ steps: asked.map((n) => ({ record: "", holds: "yes", beyond: null, fix: null, open: false, ...found.find((f) => f.n === n), n })) });
};
const isCheck = (user: string) => user.startsWith("ROLE: check_answer");
/** Answers the comparison; a question answered blind comes out as `solve` says. */
const checks = (found: Found[], solve: (user: string) => string = () => "{}") => {
  fake.script.router = (o) => (isCheck(o.user) ? checkReply(o.user, found) : solve(o.user));
};
const compared = () => fake.of("router").filter((c) => isCheck(c.user));

async function run(over: Partial<AskEvent> = {}, onEvent?: (e: AskStreamEvent) => void) {
  const seen: AskStreamEvent[] = [];
  const { finished } = await startAsk(sessionId, {
    nodeId, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question: "What happens in salt water?", source: "popover", ...over,
  }, (e) => { seen.push(e); onEvent?.(e); });
  await finished;
  const ready = seen.flatMap((e) => (e.type === "lesson.ready" && e.lesson.aside ? [e.lesson] : [])).at(-1);
  return { seen, sent: seen.flatMap((e): LessonStep[] => (e.type === "lesson.step" ? [e.step] : [])), steps: ready?.steps ?? [] };
}
const said = (steps: LessonStep[]) => steps.map((s) => s.say);
const path2 = async () => (await db.select().from(sessions).where(eq(sessions.id, sessionId)))[0].p2;
const transcript = async () => (await db.select().from(answers).where(eq(answers.sessionId, sessionId)))[0].text;

const WRONG = "Salt goes in, so the cell swells.";
const FIX = "I had that the wrong way round: water leaves the cell, so it shrinks.";

describe("an answer compared with the course", () => {
  it("sends the first step before the comparison has even begun", async () => {
    fake.script.live = () => liveJson([say("Water leaves.")]);
    let callsThen = -1;
    checks([]);
    const { steps } = await run({}, (e) => { if (e.type === "lesson.step") callsThen = compared().length; });
    expect(callsThen).toBe(0);
    expect(compared()).toHaveLength(1);
    expect(said(steps)).toEqual(["Water leaves."]);
    // The same system message as the answer's, so the course comes out of the cache.
    expect(compared()[0].system).toBe(fake.of("live")[0].system);
    expect(compared()[0].affinityKey).toBe(fake.of("live")[0].affinityKey);
  });

  it("puts right in the next step what was wrong in the first, and later prompts only get what is so", async () => {
    fake.script.live = () => liveJson([say(WRONG, { added: "salt enters" } as object), say("That's why sea water doesn't help thirst.")]);
    checks([{ n: 1, holds: "no", record: "Slide 3: Hypertonic: water leaves, the cell shrinks", fix: FIX }]);
    const { steps, sent } = await run();
    expect(said(steps)).toEqual([WRONG, FIX, "That's why sea water doesn't help thirst."]);
    expect(said(sent)).toEqual(said(steps));
    expect(await transcript()).toBe(`${FIX}\n\nThat's why sea water doesn't help thirst.`);
    expect(await path2()).toContain(FIX);
    expect(await path2()).not.toContain(WRONG);
  });

  it("never shows a later step that is wrong: it is said right the first time", async () => {
    fake.script.live = () => liveJson([say("Look at the third row."), say(WRONG), say("And the cell wall stays.")]);
    checks([{ n: 2, holds: "no", fix: "Water leaves the cell, so it shrinks." }]);
    const { sent } = await run();
    expect(said(sent)).toEqual(["Look at the third row.", "Water leaves the cell, so it shrinks.", "And the cell wall stays."]);
    expect(compared()).toHaveLength(2); // the first step alone, then the others together
    expect(compared()[1].user).toMatch(/1\. \(said already\)[\s\S]*2\. \(not said yet\)[\s\S]*3\. \(not said yet\)/);
  });

  it("sets the mark by the comparison and not by what he marked himself", async () => {
    fake.script.live = () => liveJson([
      say("Picture a raisin in water.", { added: "the raisin" } as object), say("Water goes in.", { added: "water goes in" } as object), say("Kidneys keep the salt level steady."),
    ]);
    checks([{ n: 3, holds: "beyond", beyond: "what kidneys do" }]);
    expect((await run()).steps.map((s) => s.added)).toEqual([undefined, undefined, "what kidneys do"]);
  });

  it("goes out as it was written when the check fails, with his own mark", async () => {
    fake.script.live = () => liveJson([say("One."), say("Two.", { added: "from outside" } as object)]);
    fake.script.router = () => new Error("down");
    const { steps, seen } = await run();
    expect(steps.map((s) => [s.say, s.added])).toEqual([["One.", undefined], ["Two.", "from outside"]]);
    expect(seen.some((e) => e.type === "error")).toBe(false);
  });

  it("doesn't hold a step for long when the check is slow", async () => {
    fake.script.live = () => liveJson([say("One."), say("Two.")]);
    const never = new Promise<string>(() => {});
    fake.script.router = () => never;
    const t0 = performance.now();
    expect(said((await run()).steps)).toEqual(["One.", "Two."]);
    expect(performance.now() - t0).toBeLessThan(12_000);
  }, 20_000);

  it("saves nothing more once the question is taken back", async () => {
    fake.script.live = (o) => liveJson(o.user.includes("salt water") ? [say("One."), say("Two.")] : [say("Another.")]);
    const held = Promise.withResolvers<void>();
    fake.script.router = async (o) => { if (!o.user.includes("salt water")) return checkReply(o.user, []); await held.promise; return checkReply(o.user, [{ n: 1, holds: "no", fix: FIX }]); };
    const first = Promise.withResolvers<string>();
    const old = run({}, (e) => { if (e.type === "accepted") first.resolve(e.eventId); });
    const replaces = await first.promise;
    await vi.waitFor(() => expect(compared().length).toBeGreaterThan(0));
    fake.script.live = () => liveJson([say("Another.")]);
    const next = await run({ question: "What about fresh water?", replaces });
    held.resolve();
    await old;
    await tick(20);
    expect((await db.select().from(answers).where(eq(answers.sessionId, sessionId))).map((a) => a.text)).toEqual(["Another."]);
    expect(said(next.steps)).toEqual(["Another."]);
  });
});

describe("a question in an answer", () => {
  const option = (label: string, right = false) => ({ label, right, reply: `About ${label}.` });
  const choose = (question: string, ...options: ReturnType<typeof option>[]) => say(question, { act: { type: "choose", options } });
  const solve = (...labels: string[]) => (user: string) => {
    const shown = [...user.split("\n## Question")[1].matchAll(/^(\d+)\. (.*)$/gm)];
    return JSON.stringify({ answers: [{ n: 1, because: "Slide 3 says so.", fits: shown.filter((m) => labels.includes(m[2])).map((m) => Number(m[1])) }] });
  };

  it("is answered blind first, and stays when the key holds", async () => {
    fake.script.live = () => liveJson([say("Water follows the salt."), choose("What does the cell do?", option("It shrinks", true), option("It swells"))]);
    checks([], solve("It shrinks"));
    const { steps } = await run();
    expect(steps[1].act).toMatchObject({ type: "choose" });
  });

  it("is left out when its key is wrong twice", async () => {
    fake.script.live = () => liveJson([say("Water follows the salt."), choose("What does the cell do?", option("It shrinks"), option("It swells", true))]);
    fake.script.lesson_change = () => JSON.stringify({ steps: [choose("What does the cell do?", option("It shrinks"), option("It bursts", true))] });
    checks([], solve("It shrinks"));
    expect(said((await run()).steps)).toEqual(["Water follows the salt."]);
  });

  it("can't be answered wrongly when it asks what they meant", async () => {
    fake.script.live = () => liveJson([say("There are two things that could be."), choose("Did you mean a cell in salt water?", option("Yes", true), option("No, something else"))]);
    checks([{ n: 2, open: true }], () => JSON.stringify({ answers: [{ n: 1, because: "", fits: [] }] }));
    const { act } = (await run()).steps[1];
    expect(act).toEqual({ type: "offer", options: expect.arrayContaining([{ label: "No, something else", question: "No, something else", format: null }]) });
    expect(JSON.stringify(act)).not.toContain("right");
  });
});
