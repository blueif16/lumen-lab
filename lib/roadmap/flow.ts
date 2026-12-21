// The runs that make a course map (./pipeline.ts): Workflow runs (lib/jobs/run.ts). mapRun plans the map (the brief, the
// material, the plan: as many as fit in one step, usually all three) and then makes unit 1; unitRun makes a later unit.
// A unit's step makes its slides (three at a time) and hands them to the import, which is a run of its own
// (lib/ingest/flow.ts). A course map is usually 2 steps here (12 events with its run), and its import 6 more.
import { timedStep } from "../jobs/run";
import { failMap, failUnit, planStep, unitStep } from "./pipeline";

/** Steps one plan or one unit may take before the run gives up on it. */
const MAX_STEPS = 12;

export async function mapRun(courseId: string, holder: string) {
  "use workflow";
  try {
    for (let i = 0; ; i++) {
      if (i >= MAX_STEPS) throw new Error(`the plan wasn't done after ${MAX_STEPS} steps`);
      const next = await plan(courseId, holder);
      if (next === "over") return;
      if (next === "planned") break;
    }
  } catch (e) {
    await planFailed(courseId, holder, e instanceof Error ? e.message : String(e));
    return;
  }
  await makeUnit(courseId, 1, holder);
}

export async function unitRun(courseId: string, n: number, holder: string) {
  "use workflow";
  await makeUnit(courseId, n, holder);
}

/** A unit's steps, until it is handed to the import or failed. Part of the run that calls it. */
async function makeUnit(courseId: string, n: number, holder: string) {
  try {
    for (let i = 0; ; i++) {
      if (i >= MAX_STEPS) throw new Error(`the unit wasn't made after ${MAX_STEPS} steps`);
      if ((await unit(courseId, n, holder)) === "over") return;
    }
  } catch (e) {
    await unitFailed(courseId, n, holder, e instanceof Error ? e.message : String(e));
  }
}

async function plan(courseId: string, holder: string): Promise<"more" | "planned" | "over"> {
  "use step";
  return timedStep("map.plan", () => planStep(courseId, holder));
}
plan.maxRetries = 2;

async function planFailed(courseId: string, holder: string, reason: string): Promise<void> {
  "use step";
  await failMap(courseId, holder, reason);
}

async function unit(courseId: string, n: number, holder: string): Promise<"more" | "over"> {
  "use step";
  return timedStep(`map.unit${n}`, () => unitStep(courseId, n, holder));
}
unit.maxRetries = 2;

async function unitFailed(courseId: string, n: number, holder: string, reason: string): Promise<void> {
  "use step";
  await failUnit(courseId, n, holder, reason);
}
