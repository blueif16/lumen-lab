// What a course's own document adds to everything he says there: an answer, a lesson, the lesson that is kept, and a board.
// The same course is there twice, once made from a document and once not, so that the only difference can be the document.
import "../roadmap/setup";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentArticle } from "../../lib/roadmap/source";
import type { AskEvent, LessonStep, Target } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { reply, say as boardSay } from "../brain/items";
import { fake, liveJson, say } from "../orchestrator/fake-model";

vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { db, maps, preparedLessons } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { passagesOf } = await import("../../lib/passages/cut");
const { savePassages } = await import("../../lib/passages/store");
const { runsSettled } = await import("../../lib/jobs/run");
const lib = await import("../../lib/sessions");
const { startAsk } = await import("../../lib/orchestrator");
const { teach } = await import("../../lib/agents/teacher");
const { createBoard } = await import("../../lib/board/store");
const { startTurn } = await import("../../lib/agents/board");

vi.setConfig({ testTimeout: 30_000 });

const PAGES = [
  ["Raisins", 2, "A raisin left in a glass of water overnight takes up a third of its weight in water by osmosis, because its skin keeps the sugar in."],
  ["Pumps", 4, "The handbook's own pump moved 37 litres an hour in the trial at Vellamo harbour."],
] as const;
const PART = /\n\n# From the student's document\n[\s\S]*?before you tell them what you know yourself\./;
const targets: Target[] = [{ n: 1, kind: "title", text: "Osmosis: water follows the solute" }, { n: 2, kind: "text", text: "Osmosis is the diffusion of water" }];
const choose = { type: "choose", options: [{ label: "37 litres", right: true, reply: "Yes." }, { label: "12 litres", right: false, reply: "Look again." }] };
const lesson = JSON.stringify({ missed: "Why.", ask: null, stops: [], alone: null, steps: [say("Look here."), say("How much did the pump move in an hour?", { act: choose }), say("And that's a lot.")] });

/** Slide 3 says where it has its facts from, as every slide of such a course does. */
const course = { ...biology, slides: biology.slides.map((s, i) => (i === 2 ? { ...s, shapes: [...s.shapes, { id: "source", kind: "text" as const, text: "Source: “Cell handbook”, p. 2", bbox: [0.05, 0.92, 0.95, 0.97] as [number, number, number, number] }] } : s)) };

beforeAll(async () => {
  for (const id of ["plain", "own"]) await seedCourse(id, course, SLIDE_TEMPLATES_MD);
  await savePassages("own", passagesOf(PAGES.flatMap(([title, page, text]) => [{ kind: "heading" as const, level: 1, text: title, page }, { kind: "text" as const, level: 0, text, page }])));
  await db.insert(maps).values({
    courseId: "own", topic: "cells.pdf", owner: "v_test0000000000z", status: "ready", createdAt: 1,
    material: [{ title: "Cell handbook", url: "", text: "", document: { kind: "pdf", form: "pdf", pages: 6, read: 6, pictures: [], chars: 300, kept: 300, courseId: "own" } } as DocumentArticle],
  });
});
beforeEach(async () => {
  vi.restoreAllMocks();
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  await runsSettled();
  fake.reset();
  fake.script = { live: () => liveJson([say("Here.")]), lesson: () => lesson, router: () => "{}" };
});

const session = async (courseId: string) => {
  const { id } = await lib.createSession(courseId);
  await lib.warmedUp(id);
  fake.calls = [];
  return { id, nodes: (await lib.sessionView(id)).nodes };
};
async function ask(courseId: string, question: string | null, over: Partial<AskEvent> = {}) {
  const { id, nodes } = await session(courseId);
  const steps: LessonStep[] = [];
  await (await startAsk(id, { nodeId: nodes[2].id, selection: { kind: "slide", bbox: null, text: "" }, preset: null, question, source: "popover", targets, ...over }, (e) => { if (e.type === "lesson.step") steps.push(e.step); })).finished;
  return steps;
}
const only = (role: "live" | "lesson" | "board") => { expect(fake.of(role)).toHaveLength(1); return fake.of(role)[0].user; };
/** The rest of the message is letter for letter the one the course without a document gets. */
async function bothWays(role: "live" | "lesson" | "board", run: (courseId: string) => Promise<unknown>) {
  await run("plain");
  const plain = only(role);
  await run("own");
  const own = only(role);
  expect(plain).not.toContain("student's document");
  expect(own).toMatch(PART);
  expect(own.replace(PART, "")).toBe(plain);
  return own;
}

describe("a course made from the student's own document", () => {
  it("has the places that fit the question in an answer, before the last words of the message", async () => {
    const user = await bothWays("live", (c) => ask(c, "How much water does a raisin take up?"));
    expect(user).toContain("p. 2, under “Raisins”:\n> A raisin left in a glass");
    expect(user).not.toContain("Vellamo");
    expect(user.slice(user.lastIndexOf("\n\n"))).toMatch(/^\n\nWrite `steps` in the language of the question/);
  });

  it("has the places about the slide in its lesson", async () => {
    const user = await bothWays("lesson", async (c) => {
      const { id, nodes } = await session(c);
      await (await teach(id, { nodeId: nodes[2].id, targets, reason: "open" }, () => {})).finished;
      await runsSettled();
      fake.calls = fake.calls.filter((x) => x.role !== "lesson" || x.affinityKey.endsWith(id)); // not the one that is kept
    });
    expect(user).toContain("> A raisin left in a glass");
  });

  it("has them in the lesson that is kept for everyone, before what makes it one for anyone", async () => {
    const { prepareTurn } = await import("../../lib/teaching/prepared");
    for (const c of ["plain", "own"]) await db.insert(preparedLessons).values({ slideId: `${c}-slide-3`, courseId: c, version: 0, targets, createdAt: 1 }).onConflictDoUpdate({ target: preparedLessons.slideId, set: { targets } });
    const user = await bothWays("lesson", async (c) => { fake.calls = []; fake.script.router = () => "{}"; await prepareTurn(`${c}-slide-3`, "test"); fake.calls = fake.of("lesson").slice(0, 1); });
    expect(user).toMatch(/Write every step in the language of this slide\.\n\nThis lesson is kept/);
    await db.delete(preparedLessons).where(eq(preparedLessons.courseId, "own"));
  });

  it("has them on a board: for what they ask, and else for what the board is about", async () => {
    fake.script.board = () => reply(boardSay("Look."));
    const turn = (text: string | null) => async (c: string) => {
      const { id, nodes } = await session(c);
      const { id: boardId } = await createBoard({ sessionId: id, nodeId: nodes[2].id, title: "What a raisin does in water" });
      fake.calls = [];
      await (await startTurn(boardId, { input: { source: text ? "typed" : "open", text }, events: [] }, () => {})).finished;
    };
    expect(await bothWays("board", turn("How much did the pump move in the trial?"))).toMatch(/p\. 4, under “Pumps”:\n> The handbook's own pump/);
    fake.reset();
    fake.script.board = () => reply(boardSay("Look."));
    expect(await bothWays("board", turn(null))).toContain("> A raisin left in a glass");
  });
});

describe("what is checked about him there", () => {
  const checks = (role: string) => fake.of("router").filter((c) => c.user.startsWith(`ROLE: ${role}`));

  it("is held against the same places, so that a fact from the document isn't taken for one the course doesn't have", async () => {
    fake.script.live = () => liveJson([say("Your document, page 4, has it."), say("The pump moved 37 litres an hour.")]);
    await ask("own", "How much did the pump move in the trial?");
    expect(checks("check_answer")).toHaveLength(2);
    for (const { user } of checks("check_answer")) {
      expect(user).toMatch(/^ROLE: check_answer\n\nThe course is made from the student's own document/);
      expect(user).toContain("p. 4, under “Pumps”:\n> The handbook's own pump moved 37 litres");
      expect(user).not.toContain("tell the student where it stands"); // that is for him
    }
    fake.reset();
    fake.script = { live: () => liveJson([say("One.")]), router: () => "{}" };
    await ask("plain", "How much did the pump move in the trial?");
    expect(checks("check_answer")[0].user).toMatch(/^ROLE: check_answer\n\nThe companion is answering/);
  });

  it("lets a lesson ask about something only the document says", async () => {
    const { id, nodes } = await session("own");
    await (await teach(id, { nodeId: nodes[2].id, targets, reason: "open" }, () => {})).finished;
    expect(checks("check_question")[0].user).toMatch(/^ROLE: check_question\n\nThe course is made from the student's own document[\s\S]*> A raisin left in a glass/);
  });

  it("solves a question answered with a tap before it's put to them in an answer", async () => {
    fake.script.live = () => liveJson([say("Two things are here."), say("Which of them names it?", { pace: "click", check: { at: "1 Osmosis", right: "Yes.", wrong: "Look up." } })]);
    fake.script.router = (o) => (o.user.startsWith("ROLE: check_question") ? JSON.stringify({ answers: [{ n: 1, because: "The other one.", fits: [2] }] }) : "{}");
    const steps = await ask("plain", "What is this called?");
    expect(checks("check_question")[0].user).toContain("1. Osmosis: water follows the solute\n2. Osmosis is the diffusion of water");
    expect(steps.map((s) => s.say)).toEqual(["Two things are here."]); // its key was wrong, and it couldn't be written again
  });
});
