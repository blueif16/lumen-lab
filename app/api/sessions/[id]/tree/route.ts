import { askerId } from "@/lib/account";
import { ownSession, respond, sessionView } from "@/lib/sessions";
import { timed } from "@/lib/timing";

const handleGET = (req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => sessionView((await ownSession((await params).id, await askerId(req))).id));

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/sessions/:id/tree", handleGET);
