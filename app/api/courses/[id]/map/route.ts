import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { courseOpenTo } from "@/lib/ingest/courses";
import { getCourseMap } from "@/lib/roadmap/pipeline";
import type { ApiError } from "@/lib/types";

/** The course map (lib/roadmap/types.ts, CourseMap), or 404 for a course that wasn't made from one. Poll it while it's made. */
export async function GET(request: Request, { params }: RouteContext<"/api/courses/[id]/map">) {
  const { id } = await params;
  const map = await courseOpenTo(id, await askerId(request)) ? await getCourseMap(id) : null;
  return map
    ? Response.json(map, { headers: { "cache-control": "no-store" } })
    : Response.json({ error: copy.maps.error.noMap } satisfies ApiError, { status: 404 });
}
