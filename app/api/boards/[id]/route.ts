import { askerId } from "@/lib/account";
import { boardView, ownBoard } from "@/lib/board/store";
import { respond } from "@/lib/sessions";

/** The board as it is now: BoardView. */
export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () =>
  boardView((await ownBoard((await params).id, await askerId(req))).id));
