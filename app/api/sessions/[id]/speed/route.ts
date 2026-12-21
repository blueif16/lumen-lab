import { askerId } from "@/lib/account";
import { ownSession, respond } from "@/lib/sessions";
import { sessionSpeed } from "@/lib/speed";

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => sessionSpeed((await ownSession((await params).id, await askerId(req))).id));
