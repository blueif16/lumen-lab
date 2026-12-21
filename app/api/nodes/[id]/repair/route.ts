import { z } from "zod";
import { askerId } from "@/lib/account";
import { repairNode } from "@/lib/orchestrator";
import { getNode, HttpError, ownSession, respond } from "@/lib/sessions";

const body = z.object({
  reason: z.enum(["check", "retry"]),
  issues: z.array(z.object({ kind: z.enum(["error", "layout"]), message: z.string() })).max(50).default([]),
});

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A repair needs {reason, issues}.");
  const { id, sessionId } = await getNode((await params).id);
  await ownSession(sessionId, await askerId(req));
  return repairNode(id, parsed.data);
});
