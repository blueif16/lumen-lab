// How he begins: the same words in front of the first lesson of a study session, whichever slide that is and wherever the lesson comes from.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Lesson, LessonStreamEvent, Target } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake, say } from "../orchestrator/fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-intro-"));
vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
vi.mock("../../lib/picture", () => ({ readPicture: async () => null }));
const { db, preparedLessons } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const lib = await import("../../lib/sessions");
const { teach } = await import("../../lib/agents/teacher");
const { currentLesson } = await import("../../lib/agents/lesson-store");
const { helloFor } = await import("../../lib/teaching/intro");
const { languageOf } = await import("../../lib/speech");

const targets: Target[] = [{ n: 1, kind: "title", text: "Osmosis" }];
const HELLO = helloFor("<h1>Osmosis</h1><p>Water moves into the cell.</p>");
const says = (l: Lesson | null | undefined) => l?.steps.map((s) => s.say);

async function student(tour = false, who: string | null = null) {
  const { id } = await lib.createSession("bio", who, tour);
  await lib.warmedUp(id);
  const { nodes } = await lib.sessionView(id);
  return async (slide: number) => {
    const seen: LessonStreamEvent[] = [];
    await (await teach(id, { nodeId: nodes[slide - 1].id, targets, reason: "open" }, (e) => seen.push(e))).finished;
    const begins = seen.find((e) => e.type === "lesson.started" || e.type === "lesson.ready");
    return { lesson: await currentLesson(nodes[slide - 1].id), begins: begins && "lesson" in begins ? says(begins.lesson) : null };
  };
}
beforeAll(async () => { await seedCourse("bio", biology, SLIDE_TEMPLATES_MD); });
beforeEach(async () => {
  fake.reset();
  await db.delete(preparedLessons);
  fake.script.lesson = () => JSON.stringify({ missed: "Why.", steps: [say("One."), say("Two.")] });
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});

it("he says who he is on the slide they begin on, before anything is written, and on no other slide after that", async () => {
  const open = await student();
  const third = await open(3);
  expect(third.begins).toEqual([HELLO]); // he's already talking while the lesson is written
  expect(says(third.lesson)).toEqual([HELLO, "One.", "Two."]);
  expect(third.lesson!.steps.map((s) => s.id)).toEqual(["i0", "s1", "s2"]);
  expect(says((await open(1)).lesson)).toEqual(["One.", "Two."]);
  expect(says((await open(3)).lesson)).toEqual([HELLO, "One.", "Two."]);
});

it("isn't part of what is kept for the slide, and the next student hears the same words before the same lesson", async () => {
  await (await student())(2);
  expect((await db.select().from(preparedLessons)).flatMap((p) => (p.steps ?? []).map((s) => s.say))).not.toContain(HELLO);
  const next = await (await student())(2);
  expect(next.begins?.[0]).toBe(HELLO);
  expect(next.begins?.filter((s) => s === HELLO)).toHaveLength(1);
});

it("when no lesson could be written it's as if nothing had begun, and he says it at the next try", async () => {
  fake.script.lesson = () => new Error("away");
  const open = await student();
  expect((await open(2)).lesson).toMatchObject({ status: "failed", steps: [] });
  fake.script.lesson = () => JSON.stringify({ missed: "Why.", steps: [say("One.")] });
  expect(says((await open(2)).lesson)).toEqual([HELLO, "One."]);
});

it("not in the tour, where he has said it already", async () => {
  expect(says((await (await student(true))(1)).lesson)).toEqual(["One.", "Two."]);
});

describe("somebody who has never had a lesson", () => {
  const FIRST = helloFor("<h1>Osmosis</h1>", true);
  const picks = (l: Lesson | null) => { const act = l?.steps[0].act; return act?.type === "offer" ? act.options.map((o) => [o.label, o.leads]) : null; };

  it("gets the same words about him, then picks: the buttons first, or the lesson. In their next session he only says hello", async () => {
    const first = (await (await student(false, "u_new"))(2)).lesson;
    expect(says(first)).toEqual([FIRST, "One.", "Two."]);
    expect(picks(first)).toEqual([["Show me the buttons", "buttons"], ["Start the lesson", "lesson"]]);
    const next = (await (await student(false, "u_new"))(1)).lesson;
    expect([says(next)![0], picks(next)]).toEqual([HELLO, null]);
    expect(says((await (await student(false, "u_other"))(1)).lesson)![0]).toBe(FIRST);
  });

  it("isn't somebody who has taken the tour, and nobody knows it of a session that is nobody's", async () => {
    await (await student(true, "u_toured"))(1);
    expect(says((await (await student(false, "u_toured"))(1)).lesson)![0]).toBe(HELLO);
    expect(says((await (await student())(1)).lesson)![0]).toBe(HELLO);
  });
});

it("is said in the slide's language where we have it, by a voice of that language", () => {
  const slides = {
    de: "Der Kreislauf ist nicht nur ein Weg, und das Herz hat zwei Seiten.", es: "El corazón es una bomba y la sangre va por el cuerpo.", fr: "Le cœur est une pompe et le sang passe dans les poumons.",
    it: "Il cuore è una pompa e il sangue passa nei polmoni.", pt: "O coração é uma bomba e o sangue não para de passar pelo corpo.", zh: "心脏是两个泵", en: "The heart is a pump.",
  };
  const said = Object.entries(slides).map(([lang, words]) => [lang, helloFor(`<style>.the { color: red }</style><h1>${words}</h1>`)] as const);
  expect(said.map(([, s]) => languageOf(s, null))).toEqual(said.map(([lang]) => lang));
  expect(new Set(said.map(([, s]) => s)).size).toBe(7);
  const first = Object.values(slides).map((words) => helloFor(`<h1>${words}</h1>`, true));
  expect(first.map((s) => languageOf(s, null))).toEqual(said.map(([lang]) => lang));
  for (const s of [...said.map(([, s]) => s), ...first]) expect(s.length).toBeLessThanOrEqual(320);
  expect(helloFor("<h1>Сердце</h1>")).toBe(HELLO);
});
