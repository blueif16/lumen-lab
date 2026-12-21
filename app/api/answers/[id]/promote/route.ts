import { askerId } from "@/lib/account";
import { promoteAnswer } from "@/lib/orchestrator";
import { getAnswer, ownSession, respond } from "@/lib/sessions";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id, sessionId } = getAnswer((await params).id);
  ownSession(sessionId, await askerId(req));
  return promoteAnswer(id);
});
