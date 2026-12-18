import { z } from "zod";
import { copy } from "@/lib/copy";
import { mapsPerDay } from "@/lib/roadmap/limits";
import { startMap } from "@/lib/roadmap/pipeline";
import { mapOfCatalog, nextStart, startsOf } from "@/lib/roadmap/store";
import type { NotToday } from "@/lib/roadmap/types";
import { remember, whoIsAsking } from "@/lib/roadmap/visitor";
import type { ApiError } from "@/lib/types";

const body = z.union([
  z.object({ topic: z.string().trim().min(2).max(200) }),
  z.object({ catalog: z.string().trim().min(1).max(80) }),
]);

/**
 * Starts a course map: 201 `{courseId}` at once, and the planning goes on in the background (GET /api/courses/:id/map).
 * 200 with the course a catalog entry already became. 429 NotToday past the daily limit.
 */
export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return Response.json({ error: copy.maps.error.elsewhere } satisfies ApiError, { status: 403 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: copy.maps.error.topic } satisfies ApiError, { status: 400 });
  const asker = whoIsAsking(request);
  const answer = (data: object, status: number) => remember(Response.json(data, { status }), asker);

  // An entry that is a course already costs nothing, so it doesn't wait for the limit.
  const before = "catalog" in parsed.data ? mapOfCatalog(parsed.data.catalog) : null;
  if (before) return answer({ courseId: before }, 200);
  const now = Date.now();
  const starts = startsOf(asker.id, now);
  const at = nextStart(starts, mapsPerDay(), now);
  if (at !== null) return answer({ error: copy.maps.error.tooMany(starts.length, copy.maps.wait(at - now)), opensAt: at } satisfies NotToday, 429);

  const started = startMap({ ...parsed.data, owner: asker.id });
  if ("error" in started) return answer({ error: started.error === "unknown" ? copy.error.noCatalog : copy.maps.error.catalogHasSlides } satisfies ApiError, started.error === "unknown" ? 404 : 409);
  return answer({ courseId: started.courseId }, started.created ? 201 : 200);
}
