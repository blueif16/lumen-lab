import { askerId } from "@/lib/account";
import { promoteAnswer } from "@/lib/orchestrator";
import { getAnswer, ownSession, respond } from "@/lib/sessions";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id, sessionId } = await getAnswer((await params).id);
  await ownSession(sessionId, await askerId(req));
  return promoteAnswer(id);
});
