import { askerId } from "@/lib/account";
import { copy } from "@/lib/copy";
import { courseOpenTo } from "@/lib/ingest/courses";
import { getCourseMap } from "@/lib/roadmap/pipeline";
import type { ApiError } from "@/lib/types";
import { timed } from "@/lib/timing";

/** The course map (lib/roadmap/types.ts, CourseMap), or 404 for a course that wasn't made from one. Poll it while it's made. */
async function handleGET(request: Request, { params }: RouteContext<"/api/courses/[id]/map">) {
  const { id } = await params;
  const map = await courseOpenTo(id, await askerId(request)) ? await getCourseMap(id) : null;
  return map
    ? Response.json(map, { headers: { "cache-control": "no-store" } })
    : Response.json({ error: copy.maps.error.noMap } satisfies ApiError, { status: 404 });
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/courses/:id/map", handleGET);
