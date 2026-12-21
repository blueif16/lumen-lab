// The run that writes a job's widget (./board-job.ts): a Workflow run (lib/jobs/run.ts), started by the page's request.
// This file holds only the orchestration and its steps, which call into board-job.ts: the workflow function is replayed in
// the World's sandbox, so it does nothing but call steps, and every step's own work (the database, the model) happens in a
// function call of its own, saved and retried on its own.
//
// A typical job is one step (writeRound: a place among the board's jobs, the call, its checks, the widget on the board), so
// 6 Workflow events: 3 for the run, 3 for the step. A widget that fails its check is written once more (+3), one with a
// picture to make is finished in a step of its own (+3), and a retry after a crash adds 1.
import { timedStep } from "../jobs/run";
import { failPicture, failRun, finishRound, makePicture, writeRound, type JobRef, type RoundNext, type RunAsk } from "./board-job";

/** The turns a run may wait for a place among the board's jobs (each up to jobTiming.placeMs) before it gives up. */
const PLACE_TURNS = 6;

export async function boardJobRun(boardId: string, id: string, runner: string, ask: RunAsk, from: number) {
  "use workflow";
  const r: JobRef = { boardId, id, runner };
  try {
    let out = await round(r, ask, 1, from);
    for (let turn = 1; out.next === "place"; turn++) {
      if (turn >= PLACE_TURNS) throw new Error("no place among the board's jobs");
      out = await round(r, ask, 1, from);
    }
    if (out.next === "again") out = await round(r, ask, 2, out.from);
    if (out.next === "finish") await finish(r, ask);
  } catch (e) {
    await fail(r, e instanceof Error ? e.message : String(e));
  }
}

async function round(r: JobRef, ask: RunAsk, attempt: 1 | 2, from: number): Promise<RoundNext> {
  "use step";
  return timedStep("board.job", () => writeRound(r, ask, attempt, from));
}
// A round is a model call: tried again once after a crash or a busy model (RetryableError), not more.
round.maxRetries = 2;

async function finish(r: JobRef, ask: RunAsk): Promise<void> {
  "use step";
  await finishRound(r, ask);
}
finish.maxRetries = 1;

async function fail(r: JobRef, reason: string): Promise<void> {
  "use step";
  await failRun(r, reason);
}

/**
 * A picture he put up himself (an image widget with no picture yet): one step makes it, with one image-API call, and stores
 * it (lib/images), then puts it on the board. 6 events. A picture in a job's widget is made in that job's run (finish).
 */
export async function pictureRun(boardId: string, id: string, holder: string) {
  "use workflow";
  try {
    await picture(boardId, id, holder);
  } catch (e) {
    await pictureFailed(boardId, id, holder, e instanceof Error ? e.message : String(e));
  }
}

async function picture(boardId: string, id: string, holder: string): Promise<void> {
  "use step";
  await timedStep("picture", () => makePicture(boardId, id, holder));
}
picture.maxRetries = 2;

async function pictureFailed(boardId: string, id: string, holder: string, reason: string): Promise<void> {
  "use step";
  await failPicture(boardId, id, holder, reason);
}
