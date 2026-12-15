import { promoteAnswer } from "@/lib/orchestrator";
import { respond } from "@/lib/sessions";

export const POST = (_req: Request, { params }: { params: Promise<{ id: string }> }) =>
  respond(async () => promoteAnswer((await params).id));
