// The runs beside the lesson (lib/jobs/run.ts): one writes a course's teaching notes, a few slides in each step, one the lessons
// of a course of ours in the same way, and one a single slide's lesson. Nobody waits for them.
import { timedStep } from "../jobs/run";
import { lessonsTurn, startLessons } from "./ahead";
import { notesTurn } from "./notes";
import { prepareTurn } from "./prepared";

/** A course of 300 slides is 25 steps; more than this is a run that doesn't get anywhere. */
const MAX_TURNS = 40;

export async function notesRun(courseId: string, holder: string) {
  "use workflow";
  for (let turn = 0; turn < MAX_TURNS; turn++) if ((await write(courseId, holder)) !== "more") return;
}
async function write(courseId: string, holder: string): Promise<"more" | "done"> {
  "use step";
  return timedStep("notes", async () => {
    const how = await notesTurn(courseId, holder);
    // The lessons are written from the notes, so they come after them.
    if (how === "done") await startLessons(courseId);
    return how;
  });
}
write.maxRetries = 1;

export async function lessonsRun(courseId: string, holder: string) {
  "use workflow";
  for (let turn = 0; turn < MAX_TURNS; turn++) if ((await teachAhead(courseId, holder)) !== "more") return;
}
async function teachAhead(courseId: string, holder: string): Promise<"more" | "done"> {
  "use step";
  return timedStep("lessons", () => lessonsTurn(courseId, holder));
}
teachAhead.maxRetries = 1;

export async function prepareRun(slideId: string, holder: string) {
  "use workflow";
  await prepare(slideId, holder);
}
async function prepare(slideId: string, holder: string): Promise<void> {
  "use step";
  await timedStep("prepare", () => prepareTurn(slideId, holder));
}
prepare.maxRetries = 0;
