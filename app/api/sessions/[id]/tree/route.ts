import { askerId } from "@/lib/account";
import { ownSession, respond, sessionView } from "@/lib/sessions";

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => sessionView(ownSession((await params).id, await askerId(req)).id));
