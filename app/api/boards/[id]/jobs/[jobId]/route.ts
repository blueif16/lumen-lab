import { z } from "zod";
import { askerId } from "@/lib/account";
import { startJob } from "@/lib/agents/board-job";
import { ownBoard, thingOn } from "@/lib/board/store";
import type { JobStreamEvent } from "@/lib/board/types";
import { notNow, pay, payerOf } from "@/lib/budget";
import { needsImage } from "@/lib/images/schema";
import { eventStream, HttpError, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** A brief to write or change a job's widget, the error its frame reported to repair it, or nothing: make what is there. */
const bodySchema = z.union([
  z.object({ brief: z.string().trim().min(1).max(800) }).strict(),
  z.object({ error: z.string().trim().min(1).max(300) }).strict(),
  z.object({}).strict(),
]);

/** Whether it is a picture our image service still has to make: the one thing on a board that costs a lot more than words. */
async function makesPicture(boardId: string, id: string): Promise<boolean> {
  const item = (await thingOn(boardId, id))?.item;
  return item?.type === "widget" && needsImage(item.widget) && (item.widget.data as { source?: unknown } | null)?.source === "generated";
}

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
  const who = await askerId(req);
  await ownBoard(id, who);
  const no = await pay(payerOf(req, who), await makesPicture(id, jobId) ? "madePicture" : "widget");
  return no ? notNow(no) : eventStream<JobStreamEvent>(await startJob(id, jobId, body.data));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/boards/:id/jobs/:jobId", handlePOST);
