import { copy } from "@/lib/copy";
import { getCourseMap } from "@/lib/roadmap/pipeline";
import type { ApiError } from "@/lib/types";

/** The course map (lib/roadmap/types.ts, CourseMap), or 404 for a course that wasn't made from one. Poll it while it's made. */
export async function GET(_request: Request, { params }: RouteContext<"/api/courses/[id]/map">) {
  const map = getCourseMap((await params).id);
  return map
    ? Response.json(map, { headers: { "cache-control": "no-store" } })
    : Response.json({ error: copy.maps.error.noMap } satisfies ApiError, { status: 404 });
}
