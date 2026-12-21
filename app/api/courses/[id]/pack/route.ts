import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { courseOpenTo } from "../../../../../lib/ingest/courses";
import { getPack } from "../../../../../lib/ingest/pack";
import type { ApiError } from "../../../../../lib/types";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const pack = await courseOpenTo(id, await askerId(request)) && await getPack(id);
  return pack ? Response.json(pack) : Response.json({ error: copy.error.noPack } satisfies ApiError, { status: 404 });
}
