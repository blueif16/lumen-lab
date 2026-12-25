import { z } from "zod";
import { askerId } from "@/lib/account";
import { trySchema } from "@/lib/board/types";
import { MOST_TRIES } from "@/lib/client/tries";
import { HttpError, respond } from "@/lib/sessions";
import { recordTry } from "@/lib/widgets/answers";
import { getSaved } from "@/lib/widgets/library";

const bodySchema = z.object({ tries: z.array(z.object({ at: z.number().int().positive(), answer: trySchema })).min(1).max(MOST_TRIES) });

/**
 * They answered a question of a widget they saved: `{tries: [{at, answer}]}` → 204. It counts for the course the widget was
 * made in, so one that came from no board is only played.
 */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "This needs {tries: [{at, answer}]}.");
  const saved = await getSaved((await params).id, await askerId(req));
  if (!saved) throw new HttpError(404, "There's nothing saved here.");
  const { thing, boardId, thingId } = saved;
  if (thing.type === "widget" && boardId && thingId) for (const t of body.data.tries) await recordTry(thing.widget, t, { boardId, thingId, again: true });
  return new Response(null, { status: 204 });
});
