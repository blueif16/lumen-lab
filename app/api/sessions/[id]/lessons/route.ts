import { askerId } from "@/lib/account";
import { teach } from "@/lib/agents/teacher";
import { checkedStream, HttpError, ownSession, respond } from "@/lib/sessions";
import { lessonRequestSchema, type LessonStreamEvent } from "@/lib/types";
import { timed } from "@/lib/timing";

/** Doesn't count towards the questions a minute: nobody asked for it. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await ownSession((await params).id, await askerId(req));
  const parsed = lessonRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A lesson needs {nodeId, targets, reason}.");
  return checkedStream<LessonStreamEvent>((send) => teach(id, parsed.data, send));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/lessons", handlePOST);
