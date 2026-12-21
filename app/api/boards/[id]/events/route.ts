import { z } from "zod";
import { askerId } from "@/lib/account";
import { applyEvents, ownBoard } from "@/lib/board/store";
import { boardEventSchema } from "@/lib/board/types";
import { HttpError, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

const bodySchema = z.object({ events: z.array(boardEventSchema).max(200) });

/** What happened on the board between turns: {events: BoardEvent[]}. Nothing comes back. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, body.error.issues[0]?.message ?? "This needs {events}.");
  await ownBoard(id, await askerId(req));
  await applyEvents(id, body.data.events);
  return new Response(null, { status: 204 });
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/boards/:id/events", handlePOST);
