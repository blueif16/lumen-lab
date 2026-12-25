// The run that goes over what was deleted once more (./erase.ts): a lesson or a widget that was being written when they pressed
// delete may have been saved a moment later. A Workflow run (lib/jobs/run.ts), because it waits longer than a request lives.
import { sleep } from "workflow";
import { timedStep } from "../jobs/run";
import type { Gone } from "./erase";
import { eraseLate } from "./erase";

export async function eraseLateRun(gone: Gone, kept: string[]) {
  "use workflow";
  await sleep("1 hour"); // nothing we run for a student takes longer than that
  await again(gone, kept);
}

async function again(gone: Gone, kept: string[]): Promise<void> {
  "use step";
  await timedStep("erase late", () => eraseLate(gone, kept));
}
