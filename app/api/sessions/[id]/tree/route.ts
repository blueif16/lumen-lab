import { respond, sessionView } from "@/lib/sessions";

export const GET = (_req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => sessionView((await params).id));
