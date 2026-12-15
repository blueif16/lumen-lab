import { refreshSession, respond } from "@/lib/sessions";

export const POST = (_req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => refreshSession((await params).id));
