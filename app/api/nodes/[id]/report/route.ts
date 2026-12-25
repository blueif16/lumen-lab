import { z } from "zod";
import { askerId } from "@/lib/account";
import { recheck } from "@/lib/agents/report";
import { notNow, pay, payerOf } from "@/lib/budget";
import { getNode, HttpError, ownSession, readyNode, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

const body = z.object({ said: z.string().trim().max(1200).default("") });

/** "I think this is wrong": he works the slide out again and says what came of it (lib/agents/report.ts). Costs what a question costs. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "This needs {said}, up to 1200 characters.");
  const { id, sessionId } = await getNode((await params).id);
  const who = await askerId(req);
  const session = await ownSession(sessionId, who);
  const node = await readyNode(sessionId, id);
  const no = await pay(payerOf(req, who), "question");
  if (no) return notNow(no);
  return recheck(session, node, parsed.data.said);
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/nodes/:id/report", handlePOST);
