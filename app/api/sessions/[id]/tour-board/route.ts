import { askerId } from "@/lib/account";
import { ownSession, respond } from "@/lib/sessions";
import { tourBoard } from "@/lib/tour/board";

/** The tour's board on slide 2 of this session, made the first time (lib/tour/board.ts). */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => ({ board: await tourBoard((await ownSession((await params).id, await askerId(req))).id) }));
