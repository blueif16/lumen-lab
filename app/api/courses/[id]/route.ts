import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { getCourse } from "../../../../lib/ingest/courses";
import type { ApiError } from "../../../../lib/types";

/** Someone else's course is a 404, as if it didn't exist. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const detail = await getCourse((await params).id, await askerId(request));
  return detail ? Response.json(detail) : Response.json({ error: copy.error.noCourse } satisfies ApiError, { status: 404 });
}
