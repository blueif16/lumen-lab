// The run that reads slides again after an outage (./redigest.ts): a Workflow run (lib/jobs/run.ts), one at a time for the
// whole app, a course or a part of one in each step. Nobody waits for it.
import { timedStep } from "../jobs/run";
import { redigestTurn, type Place } from "./redigest";

/** More courses than this wait for the next time the model comes back. */
const MAX_TURNS = 200;

export async function redigestRun(holder: string) {
  "use workflow";
  let at: Place | null = null;
  for (let turn = 0; turn < MAX_TURNS; turn++) if (!(at = await read(holder, at))) return;
}

async function read(holder: string, after: Place | null): Promise<Place | null> {
  "use step";
  return timedStep("import.again", () => redigestTurn(holder, after));
}
read.maxRetries = 1;
