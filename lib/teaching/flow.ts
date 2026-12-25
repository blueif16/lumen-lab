// The runs beside the lesson (lib/jobs/run.ts): one writes a course's teaching notes, a few slides in each step, the other one
// slide's prepared lesson. Nobody waits for them.
import { timedStep } from "../jobs/run";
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
  return timedStep("notes", () => notesTurn(courseId, holder));
}
write.maxRetries = 1;

export async function prepareRun(slideId: string, holder: string) {
  "use workflow";
  await prepare(slideId, holder);
}
async function prepare(slideId: string, holder: string): Promise<void> {
  "use step";
  await timedStep("prepare", () => prepareTurn(slideId, holder));
}
prepare.maxRetries = 0;
