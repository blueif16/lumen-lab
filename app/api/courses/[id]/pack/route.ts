import { getPack } from "../../../../../lib/ingest/pack";
import type { ApiError } from "../../../../../lib/types";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const pack = getPack((await params).id);
  return pack ? Response.json(pack) : Response.json({ error: "This course has no slides ready yet." } satisfies ApiError, { status: 404 }); // COPY:
}
