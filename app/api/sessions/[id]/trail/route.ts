import { askerId } from "@/lib/account";
import { recordTrail } from "@/lib/agents/lesson-store";
import { HttpError, isInSession, ownSession, respond } from "@/lib/sessions";
import { trailRequestSchema } from "@/lib/types";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await ownSession((await params).id, await askerId(req));
  const parsed = trailRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "The trail needs {events, place}.");
  await recordTrail(id, (nodeId) => isInSession(id, nodeId), parsed.data);
  return new Response(null, { status: 204 });
});
