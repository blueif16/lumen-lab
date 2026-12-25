import { z } from "zod";
import { askerId } from "@/lib/account";
import { bringBack, courseStanding } from "@/lib/recall/stream";
import { HttpError, isInSession, ownSession, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

const body = z.object({ nodeId: z.string().max(60), why: z.enum(["back", "end"]), midnight: z.number().optional() });
type Context = { params: Promise<{ id: string }> };

/** The questions that are due, as a stream of steps, or null when there are none (lib/recall/stream.ts). */
const handlePOST = (req: Request, { params }: Context) => respond(async () => {
  const session = await ownSession((await params).id, await askerId(req));
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Say where they are and why: {nodeId, why, midnight}.");
  return { stream: await bringBack(session, parsed.data) };
});

/** What is solid and what isn't in this course: for its end. ?nodeId= is the slide they're on. */
const handleGET = (req: Request, { params }: Context) => respond(async () => {
  const session = await ownSession((await params).id, await askerId(req));
  const nodeId = new URL(req.url).searchParams.get("nodeId");
  return courseStanding(session, nodeId && (await isInSession(session.id, nodeId)) ? nodeId : null);
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/recall", handlePOST);
export const GET = timed("GET /api/sessions/:id/recall", handleGET);
