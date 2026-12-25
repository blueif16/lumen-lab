import { askerId } from "@/lib/account";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { promoteAnswer } from "@/lib/orchestrator";
import { awayFrom } from "@/lib/service";
import { getAnswer, ownSession, respond } from "@/lib/sessions";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id, sessionId } = await getAnswer((await params).id);
  const who = await askerId(req);
  await ownSession(sessionId, who);
  const [payer, now] = [payerOf(req, who), Date.now()];
  const no = await pay(payer, "slide", 1, now);
  if (no) return notNow(no);
  const node = await promoteAnswer(id);
  if (node.status === "failed" && awayFrom(node.error)) await giveBack(payer, "slide", 1, now); // nothing could be made
  return node;
});
