import { z } from "zod";
import { askerId } from "@/lib/account";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { repairNode } from "@/lib/orchestrator";
import { awayFrom } from "@/lib/service";
import { getNode, HttpError, ownSession, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

const body = z.object({
  reason: z.enum(["check", "retry"]),
  issues: z.array(z.object({ kind: z.enum(["error", "layout"]), message: z.string() })).max(50).default([]),
});

const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A repair needs {reason, issues}.");
  const { id, sessionId } = await getNode((await params).id);
  const who = await askerId(req);
  await ownSession(sessionId, who);
  const [payer, now] = [payerOf(req, who), Date.now()];
  const no = await pay(payer, "slide", 1, now);
  if (no) return notNow(no);
  const node = await repairNode(id, parsed.data);
  if (node.status === "failed" && awayFrom(node.error)) await giveBack(payer, "slide", 1, now); // nothing could be made
  return node;
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/nodes/:id/repair", handlePOST);
