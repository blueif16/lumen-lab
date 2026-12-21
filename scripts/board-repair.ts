// Replays the repair of a job whose widget really failed on the page, to measure how often the repair finds the cause: puts
// the job back as it was right after its first widget (its first message and reply, ready, no repairs yet), runs that
// widget in a real frame (scripts/board-frame.ts) to get the error afresh, sends it through the job route as the page does,
// and runs the rewrite in a frame. As many times as asked, each from the same start. The job's system prompt is rebuilt from
// what it stored, so every replay sends the same bytes the first one did.
//   LEARNEASE_DATA_DIR=<the run's folder> pnpm tsx --env-file=.env.local scripts/board-repair.ts <boardId> <jobId> [times] [--when]
// --when adds to the error what was done to the widget just before it failed, as the frame could say it (an experiment: the
// frame's error doesn't say it today).
import "./own-db"; // the run's database, in its folder
import { and, eq } from "drizzle-orm";
import type { JobStreamEvent, WidgetSpec } from "../lib/board/types";
import { openFrames } from "./board-frame";

const { db } = await import("../lib/db");
const { boardJobs } = await import("../lib/db/schema");
const store = await import("../lib/board/store");
const { sessionView } = await import("../lib/sessions");
const { checkWidget } = await import("../lib/widgets");
const route = await import("../app/api/boards/[id]/jobs/[jobId]/route");

const when = process.argv.includes("--when");
const [boardId, jobId, timesArg] = process.argv.slice(2).filter((a) => a !== "--when");
if (!boardId || !jobId) throw new Error("usage: board-repair.ts <boardId> <jobId> [times]");
const times = Number(timesArg ?? 3);
const job = await store.jobOn(boardId, jobId);
if (!job || job.thread.length < 2) throw new Error(`${jobId} has no first widget on ${boardId}`);
const first = job.thread.slice(0, 2);
const reply = first[1].content;
const checked = checkWidget(JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)));
if (!checked.ok) throw new Error(`its first reply doesn't pass the check: ${checked.issues.join("; ")}`);
const thing = (await store.thingOn(boardId, jobId))!;
const place = { w: thing.item.place.w, h: thing.item.place.h };
const frames = await openFrames((await sessionView((await store.getBoard(boardId)).sessionId)).tokens, null);

async function post(body: object): Promise<JobStreamEvent[]> {
  const res = await route.POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: boardId, jobId }) });
  const text = await res.text();
  return text.split("\n\n").filter(Boolean).map((b) => JSON.parse(b.split("\n").find((l) => l.startsWith("data: "))!.slice(6)));
}

const results: string[] = [];
for (let i = 1; i <= times; i++) {
  await db.update(boardJobs).set({ thread: first, state: "ready", stage: null, attempts: 1, repairs: 0, runner: null, queuedAt: null, error: null })
    .where(and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, jobId)));
  await store.putWidget(boardId, jobId, checked.spec);
  const before = await frames.run(jobId, checked.spec, place);
  if (before.state !== "failed") {
    console.log(`${i}: the first widget works in the frame now, so there is nothing to repair`);
    results.push("nothing to repair");
    continue;
  }
  const t0 = performance.now();
  const error = when && before.after ? `${before.error}, right after ${before.after}` : before.error!;
  const events = await post({ error });
  const ms = Math.round(performance.now() - t0);
  const widget = events.find((e): e is Extract<JobStreamEvent, { type: "widget" }> => e.type === "widget")?.widget as WidgetSpec | undefined;
  const failed = events.find((e) => e.type === "failed" || e.type === "error");
  if (!widget) {
    console.log(`${i}: no rewrite in ${ms} ms: ${JSON.stringify(failed)}`);
    results.push("no rewrite");
    continue;
  }
  const after = await frames.run(jobId, widget, place);
  const script = (w: WidgetSpec) => String((w.data as { script?: unknown }).script ?? "");
  const changed = script(widget).split("\n").filter((l) => !script(checked.spec).split("\n").includes(l)).length;
  console.log(`${i}: was "${error}"; rewrite in ${ms} ms, ${changed} new lines of script; in the frame: ${after.state}${after.error ? `: ${after.error}` : ""}`);
  results.push(after.state);
}
await frames.close();
console.log(`\n${results.filter((r) => r === "ready").length} of ${results.length} repairs worked: ${results.join(", ")}`);
process.exit(0);
