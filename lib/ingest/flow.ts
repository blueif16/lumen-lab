// The run that reads a course's slides (./pipeline.ts): a Workflow run (lib/jobs/run.ts), one per course at a time. Each
// step reads up to 10 slides (each drawn in the headless browser, then digested by the model); the last one also writes the
// course's pack and lets go of the course. A deck of 10 slides is one step, so 6 Workflow events; each 10 more add 3.
import { timedStep } from "../jobs/run";
import { ingestFailed, ingestTurn } from "./pipeline";

/** A course of 300 slides (the most one file may have) is 30 steps; more than this is a run that doesn't get anywhere. */
const MAX_TURNS = 80;

export async function ingestRun(courseId: string, holder: string) {
  "use workflow";
  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      if ((await read(courseId, holder)) !== "more") return;
    }
    throw new Error(`still not done after ${MAX_TURNS} steps`);
  } catch (e) {
    await failed(courseId, holder, e instanceof Error ? e.message : String(e));
  }
}

async function read(courseId: string, holder: string): Promise<"more" | "done" | "lost"> {
  "use step";
  return timedStep("import.read", () => ingestTurn(courseId, holder));
}
read.maxRetries = 2;

async function failed(courseId: string, holder: string, reason: string): Promise<void> {
  "use step";
  await ingestFailed(courseId, holder, reason);
}
