import { z } from "zod";
import { askerId } from "@/lib/account";
import { startJob } from "@/lib/agents/board-job";
import { ownBoard } from "@/lib/board/store";
import type { JobStreamEvent } from "@/lib/board/types";
import { eventStream, HttpError, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** A brief to write or change a job's widget, the error its frame reported to repair it, or nothing: make what is there. */
const bodySchema = z.union([
  z.object({ brief: z.string().trim().min(1).max(800) }).strict(),
  z.object({ error: z.string().trim().min(1).max(300) }).strict(),
  z.object({}).strict(),
]);

/**
 * Makes one widget on the board: {brief} writes or changes a job's widget, {error} repairs it, {} makes what is there (a job's
 * widget from his latest brief, or one he wrote himself that still has to be made). An SSE of JobStreamEvent: its progress,
 * the widget or failed, then done. Started by the page the moment the item arrives; the work is finished and saved even if
 * the page goes away.
 */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string; jobId: string }> }) => respond(async () => {
  const { id, jobId } = await params;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "A job takes {brief}, {error} or {}.");
  await ownBoard(id, await askerId(req));
  return eventStream<JobStreamEvent>(await startJob(id, jobId, body.data));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/boards/:id/jobs/:jobId", handlePOST);
