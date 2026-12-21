import { askerId } from "@/lib/account";
import { startTurn, takeTurnSlot, TOO_MANY_TURNS } from "@/lib/agents/board";
import { ownBoard } from "@/lib/board/store";
import { boardTurnSchema, type BoardStreamEvent } from "@/lib/board/types";
import { checkedStream, HttpError, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** BoardTurn in, an SSE of BoardStreamEvent out. The turn is finished and saved even if the page goes away. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const turn = boardTurnSchema.safeParse(await req.json().catch(() => null));
  if (!turn.success) throw new HttpError(400, turn.error.issues[0]?.message ?? "A turn needs {input, events}.");
  await ownBoard(id, await askerId(req));
  if (!(await takeTurnSlot(id))) throw new HttpError(429, TOO_MANY_TURNS);
  return checkedStream<BoardStreamEvent>((send) => startTurn(id, turn.data, send));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/boards/:id/turn", handlePOST);
