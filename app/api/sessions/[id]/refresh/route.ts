import { askerId } from "@/lib/account";
import { ownSession, refreshSession, respond } from "@/lib/sessions";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => refreshSession(ownSession((await params).id, askerId(req)).id));
