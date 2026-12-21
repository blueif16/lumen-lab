import { z } from "zod";
import { askerId } from "@/lib/account";
import { applyEvents, ownBoard } from "@/lib/board/store";
import { boardEventSchema } from "@/lib/board/types";
import { HttpError, respond } from "@/lib/sessions";

const bodySchema = z.object({ events: z.array(boardEventSchema).max(200) });

/** What happened on the board between turns: {events: BoardEvent[]}. Nothing comes back. */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, body.error.issues[0]?.message ?? "This needs {events}.");
  await ownBoard(id, await askerId(req));
  await applyEvents(id, body.data.events);
  return new Response(null, { status: 204 });
});
