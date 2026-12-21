// Background work as durable Workflow runs (the `workflow` package; its docs are in node_modules/workflow/docs). A run is a
// "use workflow" function whose "use step" calls are each saved and retried on their own, so the work survives a function
// that runs out of time, a crash and a redeploy, and every run shows in Vercel's run dashboard (or `npx workflow web` here).
//
// Where the directives are compiled (`next dev` and `next build`, through withWorkflow in next.config.ts) a job is started
// with start(): in the Local World on a dev machine (.workflow-data/), in the Vercel World on Vercel. Where they aren't (tests
// and tsx scripts) the directives do nothing, as the package says: the workflow is an ordinary async function, run here in
// the background. On Vercel that never happens: a run that wasn't compiled is an error, not a silent fallback.
//
// What a run is doing lives in our own rows in Postgres (a job's state, a map's progress), which the pages follow. A run
// hands its steps ids and errors only: everything it makes goes to Postgres or storage, because the World keeps finished
// runs for a day and counts every byte written.
import { getStepMetadata, getWorkflowMetadata } from "workflow";
import { getRun, start } from "workflow/api";
import { customAlphabet } from "nanoid";
import { timedWork } from "../timing";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Flow<A extends unknown[]> = (...args: A) => Promise<any>;

interface State { inline: Map<string, Promise<void>> }
const state: State = ((globalThis as unknown as { __lumenRuns?: State }).__lumenRuns ??= { inline: new Map() });
const INLINE = "inline_";
const newInline = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 12);

/** Whether withWorkflow compiled this workflow function: its client stub carries the id start() needs. */
const compiled = (flow: unknown) => typeof (flow as { workflowId?: unknown }).workflowId === "string";

/**
 * Starts `flow` with `args` and gives its run id. Throws when the run couldn't be started: the caller marks its row failed.
 */
export async function launch<A extends unknown[]>(flow: Flow<A>, args: A): Promise<string> {
  if (compiled(flow)) return (await start(flow, args)).runId;
  if (process.env.VERCEL) throw new Error(`${flow.name} isn't a compiled workflow: next.config.ts must wrap its config in withWorkflow().`);
  const id = `${INLINE}${newInline()}`;
  const run = flow(...args).then(() => {}, (e: unknown) => console.error(`[runs] ${flow.name} ${id} failed:`, e))
    .finally(() => state.inline.delete(id));
  state.inline.set(id, run);
  return id;
}

/**
 * Whether the run is still going: started, or waiting for its next step or retry. false once it completed, failed or was
 * cancelled, or when the World has no such run. A page that sees its job's run gone without a result marks the job failed.
 */
export async function isRunning(runId: string): Promise<boolean> {
  if (runId.startsWith(INLINE)) return state.inline.has(runId);
  try {
    const status = await getRun(runId).status;
    return status === "pending" || status === "running";
  } catch (e) {
    if ((e as Error)?.name === "WorkflowRunNotFoundError") return false;
    // The World can't be asked right now: not a reason to give up on the job.
    console.error(`[runs] ${runId}: status unknown`, e);
    return true;
  }
}

/** For tests and scripts: waits until every run started here in-process is over. */
export async function runsSettled() {
  while (state.inline.size) await Promise.all([...state.inline.values()]);
}

/**
 * A step's work, timed (lib/timing.ts): its line also says which attempt it is, how long after its run began it started
 * (run.age) and how long after the World started it our code ran (step.lag). Call it inside the "use step" function.
 */
export function timedStep<T>(name: string, work: () => Promise<T>): Promise<T> {
  let extra = "";
  try {
    const step = getStepMetadata();
    const now = Date.now();
    let age = "";
    try { age = ` run.age=${now - getWorkflowMetadata().workflowStartedAt.getTime()}`; } catch { /* not in a step's run */ }
    extra = `attempt=${step.attempt}${age} step.lag=${now - step.stepStartedAt.getTime()}`;
  } catch { /* not compiled: tests and scripts */ }
  return timedWork(name, work, extra);
}
