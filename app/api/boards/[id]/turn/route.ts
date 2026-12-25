import { askerId } from "@/lib/account";
import { startTurn, takeTurnSlot, TOO_MANY_TURNS } from "@/lib/agents/board";
import { ownBoard } from "@/lib/board/store";
import { boardTurnSchema, type BoardStreamEvent } from "@/lib/board/types";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { checkedStream, HttpError, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** BoardTurn in, an SSE of BoardStreamEvent out. The turn is finished and saved even if the page goes away. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const turn = boardTurnSchema.safeParse(await req.json().catch(() => null));
  if (!turn.success) throw new HttpError(400, turn.error.issues[0]?.message ?? "A turn needs {input, events}.");
  const who = await askerId(req);
  await ownBoard(id, who);
  const payer = payerOf(req, who), now = Date.now();
  const [free, no] = await Promise.all([takeTurnSlot(id), pay(payer, "boardTurn", 1, now)]);
  if (!free) {
    if (!no) await giveBack(payer, "boardTurn", 1, now); // nobody answers it
    throw new HttpError(429, TOO_MANY_TURNS);
  }
  if (no) return notNow(no);
  return checkedStream<BoardStreamEvent>(async (send) => {
    const { finished } = await startTurn(id, turn.data, send);
    // Nobody pays for an answer that never came because the model was away.
    return { finished: finished.then(({ away }) => (away ? giveBack(payer, "boardTurn", 1, now) : undefined)) };
  });
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/boards/:id/turn", handlePOST);
