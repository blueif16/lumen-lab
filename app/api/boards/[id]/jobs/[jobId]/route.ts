import { z } from "zod";
import { askerId } from "@/lib/account";
import { startJob } from "@/lib/agents/board-job";
import { ownBoard } from "@/lib/board/store";
import type { JobStreamEvent } from "@/lib/board/types";
import { eventStream, HttpError, respond } from "@/lib/sessions";

/** Exactly one of the two: a brief to write or change the widget, or the error its frame reported, to repair it. */
const bodySchema = z.union([
  z.object({ brief: z.string().trim().min(1).max(800) }).strict(),
  z.object({ error: z.string().trim().min(1).max(300) }).strict(),
]);

/**
 * Writes the widget of one job: {brief} to write or change it, {error} to repair it. An SSE of JobStreamEvent: its progress
 * as it is written, the checked widget or failed, then done. Started by the page the moment the job item arrives; the work
 * is finished and saved even if the page goes away.
 */
export const POST = (req: Request, { params }: { params: Promise<{ id: string; jobId: string }> }) => respond(async () => {
  const { id, jobId } = await params;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "A job needs {brief} or {error}.");
  ownBoard(id, askerId(req));
  return eventStream<JobStreamEvent>(startJob(id, jobId, body.data));
});
