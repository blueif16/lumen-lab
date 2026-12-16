import { getSession, respond } from "@/lib/sessions";
import { sessionSpeed } from "@/lib/speed";

export const GET = (_req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => sessionSpeed(getSession((await params).id).id));
