// The lessons of our own courses are written before anybody comes (lib/teaching/ahead.ts), with what a real browser finds on the slides.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import type { LessonStreamEvent } from "../../lib/types";
import { biology } from "../orchestrator/courses";
import { fake, say } from "../orchestrator/fake-model";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-ahead-"));
vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
// Who he is (lib/teaching/intro.ts) stands in front of a session's first lesson. It has its own tests (tests/lesson/intro.test.ts); these are about the slide's lesson.
vi.mock("../../lib/teaching/intro", async (real) => ({ ...(await real<object>()), introStep: async () => null }));
const { courses, db, preparedLessons } = await import("../../lib/db");
const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { runsSettled } = await import("../../lib/jobs/run");
const lib = await import("../../lib/sessions");
const { teach } = await import("../../lib/agents/teacher");
const { startNotes } = await import("../../lib/teaching/notes");
const { addFromCatalog } = await import("../../lib/ingest/catalog");

const notes = JSON.stringify({ why: "Salt can't get through, so water does.", everyday: null, mistake: null, terms: [], before: [], questions: [], beyond: [] });
const all = async (courseId: string) => (await db.select().from(preparedLessons).where(eq(preparedLessons.courseId, courseId))).filter((l) => l.checkedAt);

beforeEach(() => {
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  fake.reset();
  fake.script = { course_summary: () => notes, router: () => "{}", lesson: ({ user }) => JSON.stringify({ missed: "", ask: null, stops: [], alone: null, steps: [say(`About ${user.match(/"slide": "(Slide \d+)"/)![1]}.`, { at: 1, move: "point" }), say("So.")] }) };
});

it("each slide of our course has its lesson before the first visitor, who starts at once and costs nothing", async () => {
  await seedCourse("ours", biology, SLIDE_TEMPLATES_MD);
  await db.update(courses).set({ catalog: "full-duplex" }).where(eq(courses.id, "ours"));
  await startNotes("ours");
  await runsSettled();
  const lessons = await all("ours");
  expect(lessons).toHaveLength(biology.slides.length);
  for (const l of lessons) expect(l.targets).toMatchObject([{ n: 1, text: biology.slides[Number(l.slideId.at(-1)) - 1].title }]); // what the slide's own frame listed: its heading
  fake.calls = [];
  const s = await lib.createSession("ours");
  await lib.warmedUp(s.id);
  const [first] = (await lib.sessionView(s.id)).nodes, seen: LessonStreamEvent[] = [];
  const hasCost = await (await teach(s.id, { nodeId: first.id, targets: lessons.find((l) => l.slideId === "ours-slide-1")!.targets, reason: "open" }, (e) => seen.push(e))).finished;
  expect(hasCost).toBe(false); // so it isn't counted towards their day
  expect(seen).toMatchObject([{ type: "lesson.ready", lesson: { steps: [{ say: "About Slide 1.", move: "point", at: 1 }, { say: "So." }] } }]);
  expect(fake.of("lesson")).toEqual([]);
}, 60_000);

it("one that lacks some, because it was read earlier or the writing stopped, gets them when somebody opens the course", async () => {
  const gone = ["ours-slide-2", "ours-slide-4"];
  const kept = (await all("ours")).filter((l) => !gone.includes(l.slideId));
  await db.delete(preparedLessons).where(inArray(preparedLessons.slideId, gone));
  fake.calls = [];
  await addFromCatalog("full-duplex", "v_visitor000000001");
  await runsSettled();
  expect(await all("ours")).toHaveLength(biology.slides.length);
  expect((await all("ours")).filter((l) => !gone.includes(l.slideId))).toEqual(kept); // nobody's lesson changes under them
  expect(fake.of("lesson")).toHaveLength(2);
}, 60_000);

it("in a course somebody uploaded, none is written for slides nobody has opened", async () => {
  await seedCourse("theirs", biology, SLIDE_TEMPLATES_MD);
  await startNotes("theirs");
  await runsSettled();
  expect(await all("theirs")).toEqual([]);
}, 60_000);
