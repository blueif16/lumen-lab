import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { startAsk } from "@/lib/orchestrator";
import { checkedStream, HttpError, ownSession, respond, takeAskSlot } from "@/lib/sessions";
import { askEventSchema, type AskStreamEvent } from "@/lib/types";
import { timed } from "@/lib/timing";

const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const ask = askEventSchema.safeParse(await req.json().catch(() => null));
  if (!ask.success) throw new HttpError(400, ask.error.issues[0]?.message ?? "This question isn't complete.");
  await ownSession(id, await askerId(req));
  // One that takes the place of another has its slot too: somebody who goes on talking hasn't asked twice.
  if (!ask.data.replaces && !(await takeAskSlot(id))) throw new HttpError(429, copy.error.tooMany);
  return checkedStream<AskStreamEvent>((send) => startAsk(id, ask.data, send));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/ask", handlePOST);
