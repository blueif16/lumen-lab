// The run that warms up a session's prompt (lib/sessions.ts, warmUp): a Workflow run (lib/jobs/run.ts) of one step, so it
// is finished also after the request that started it has answered. Nobody waits for it, and it isn't tried again: a
// warm-up that failed costs a slower first answer, not a broken one. 5 events (3 for the run, 2 for its step).
import { timedStep } from "./jobs/run";
import { warmSession } from "./sessions";

export async function warmRun(sessionId: string) {
  "use workflow";
  await warm(sessionId);
}

async function warm(sessionId: string): Promise<void> {
  "use step";
  await timedStep("warm", () => warmSession(sessionId));
}
warm.maxRetries = 0;
