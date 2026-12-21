import { askerId } from "@/lib/account";
import { ownSession, refreshSession, respond } from "@/lib/sessions";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => refreshSession((await ownSession((await params).id, await askerId(req))).id));
