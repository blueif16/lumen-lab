import { askerId } from "@/lib/account";
import { boardView, ownBoard } from "@/lib/board/store";
import { respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** The board as it is now: BoardView. */
const handleGET = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () =>
  boardView((await ownBoard((await params).id, await askerId(req))).id));

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/boards/:id", handleGET);
