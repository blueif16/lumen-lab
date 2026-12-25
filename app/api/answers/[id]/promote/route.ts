import { askerId } from "@/lib/account";
import { notNow, pay, payerOf } from "@/lib/budget";
import { promoteAnswer } from "@/lib/orchestrator";
import { getAnswer, ownSession, respond } from "@/lib/sessions";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id, sessionId } = await getAnswer((await params).id);
  const who = await askerId(req);
  await ownSession(sessionId, who);
  const no = await pay(payerOf(req, who), "slide");
  return no ? notNow(no) : promoteAnswer(id);
});
