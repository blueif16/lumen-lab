import { z } from "zod";
import { askerId } from "@/lib/account";
import { removeRecall, sayAbout } from "@/lib/recall/store";
import { HttpError, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

const body = z.object({ say: z.enum(["known", "again"]) });
type Context = { params: Promise<{ id: string }> };
const GONE = "This question isn't on your list any more.";

/** They put it right: "I know this" (known), or "Ask me again" (again). */
const handlePOST = (req: Request, { params }: Context) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Say what about it: {say: known | again}.");
  if (!(await sayAbout((await params).id, await askerId(req), parsed.data.say))) throw new HttpError(404, GONE);
  return new Response(null, { status: 204 });
});

/** Takes it off the list for good, with every answer they gave to it. */
const handleDELETE = (req: Request, { params }: Context) => respond(async () => {
  if (!(await removeRecall((await params).id, await askerId(req)))) throw new HttpError(404, GONE);
  return new Response(null, { status: 204 });
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/recall/:id", handlePOST);
export const DELETE = timed("DELETE /api/recall/:id", handleDELETE);
