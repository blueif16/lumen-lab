import { z } from "zod";
import { repairNode } from "@/lib/orchestrator";
import { HttpError, respond } from "@/lib/sessions";

const body = z.object({
  reason: z.enum(["check", "retry"]),
  issues: z.array(z.object({ kind: z.enum(["error", "layout"]), message: z.string() })).max(50).default([]),
});

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A repair needs {reason, issues}.");
  return repairNode((await params).id, parsed.data);
});
