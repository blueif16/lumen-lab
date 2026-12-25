import { z } from "zod";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { helpFor } from "@/lib/danger";
import { mapsPerDay } from "@/lib/roadmap/limits";
import { startMap } from "@/lib/roadmap/pipeline";
import { openHelp } from "@/lib/roadmap/plan";
import { mapOfCatalog, nextStart, startsOf } from "@/lib/roadmap/store";
import type { NotToday } from "@/lib/roadmap/types";
import { modelAway } from "@/lib/service";
import { ownerOf, whoIsAsking } from "@/lib/roadmap/visitor";
import type { ApiError } from "@/lib/types";
import { timed } from "@/lib/timing";

const body = z.union([
  z.object({ topic: z.string().trim().min(2).max(200) }),
  z.object({ catalog: z.string().trim().min(1).max(80) }),
]);

/**
 * Starts a course map: 201 `{courseId}` at once, and the planning goes on in the background (GET /api/courses/:id/map).
 * 200 with the course a catalog entry already became. 429 NotToday past the daily limit. 503 while the model is away.
 */
async function handlePOST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return Response.json({ error: copy.maps.error.elsewhere } satisfies ApiError, { status: 403 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: copy.maps.error.topic } satisfies ApiError, { status: 400 });
  const asker = await whoIsAsking(request);
  const answer = (data: object, status: number) => Response.json(data, { status });

  // An entry that is a course already costs nothing, so it doesn't wait for the limit.
  const before = "catalog" in parsed.data ? await mapOfCatalog(parsed.data.catalog) : null;
  if (before) return answer({ courseId: before }, 200);
  // Whoever writes that they're in danger reads where help is: also today's fourth time, and while the model is away.
  const help = "topic" in parsed.data ? helpFor(parsed.data.topic) : null;
  if (help) return answer({ courseId: await openHelp(help, asker.id) }, 201);
  const now = Date.now();
  const starts = await startsOf(asker.id, now);
  const at = nextStart(starts, mapsPerDay(), now);
  if (at !== null) return answer({ error: copy.maps.error.tooMany(starts.length, copy.maps.wait(at - now)), opensAt: at } satisfies NotToday, 429);

  // Before anything is made or counted: what they typed stays in the box, and today's course is still theirs.
  if (await modelAway()) return answer({ error: copy.maps.error.modelDown } satisfies ApiError, 503);
  const payer = payerOf(request, ownerOf(asker.id));
  const no = await pay(payer, "course", 1, now);
  if (no) return notNow(no);
  const started = await startMap({ ...parsed.data, owner: asker.id });
  if ("error" in started || !started.created) await giveBack(payer, "course", 1, now); // nothing is planned
  if ("error" in started) return answer({ error: started.error === "unknown" ? copy.error.noCatalog : copy.maps.error.catalogHasSlides } satisfies ApiError, started.error === "unknown" ? 404 : 409);
  return answer({ courseId: started.courseId }, started.created ? 201 : 200);
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/maps", handlePOST);
