import { and, eq, notExists, sql } from "drizzle-orm";
import { z } from "zod";
import { whyFailed } from "@/components/course/failed";
import { words } from "@/components/course/words";
import { askerId } from "@/lib/account";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { helpFor } from "@/lib/danger";
import { db, maps, mapUnits } from "@/lib/db";
import { markBusy } from "@/lib/ingest/busy";
import { courseOpenTo } from "@/lib/ingest/courses";
import { mapsPerDay } from "@/lib/roadmap/limits";
import { planInBackground } from "@/lib/roadmap/pipeline";
import { openHelp } from "@/lib/roadmap/plan";
import { getMapRow, nextStart, setCourseTitle, startsOf } from "@/lib/roadmap/store";
import type { NotToday } from "@/lib/roadmap/types";
import { whoIsAsking } from "@/lib/roadmap/visitor";
import { modelAway } from "@/lib/service";
import type { ApiError } from "@/lib/types";
import { timed } from "@/lib/timing";

const refuse = (status: number, error: string) => Response.json({ error } satisfies ApiError, { status });
const mapFor = async (request: Request, id: string) => ((await courseOpenTo(id, await askerId(request))) ? getMapRow(id) : null);

/** Why this course couldn't be planned: `Failure` (components/course/words.ts), or null when it didn't fail. */
async function handleGET(request: Request, { params }: RouteContext<"/api/maps/[id]/again">) {
  const map = await mapFor(request, (await params).id);
  return map ? Response.json(await whyFailed(map), { headers: { "cache-control": "no-store" } }) : refuse(404, copy.maps.error.noMap);
}

/** `topic`: put differently, for a topic we couldn't make anything of. Without it, it's planned from what is stored. */
const body = z.object({ topic: z.string().transform((s) => s.replace(/\s+/g, " ").trim()).pipe(z.string().min(1).max(200)).optional() });

/**
 * Plans a course again that couldn't be planned: the same course, from the topic or the material it has. What was made on the
 * way (the brief, the articles) is kept, so it goes on where it stopped. 202, also when it's being planned already: another tab
 * or a second press starts nothing twice. It counts as a course of today, like any other; the failed try didn't.
 */
async function handlePOST(request: Request, { params }: RouteContext<"/api/maps/[id]/again">) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return refuse(403, copy.maps.error.elsewhere);
  const { id } = await params;
  const map = await mapFor(request, id);
  if (!map) return refuse(404, copy.maps.error.noMap);
  if (map.status === "planning") return new Response(null, { status: 202 });
  const why = await whyFailed(map);
  if (!why) return refuse(409, words.isPlanned);
  if (why.fault === "danger") return refuse(409, why.error);
  const parsed = body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return refuse(400, copy.maps.error.topic);
  const topic = why.topic !== null && parsed.data.topic !== why.topic ? parsed.data.topic : undefined;

  // Theirs, or a topic from a day when nobody could read it: the page says where help is, and nothing is planned.
  const help = why.topic !== null ? helpFor(topic ?? why.topic) : null;
  if (help) {
    await openHelp(help, map.owner, map);
    return new Response(null, { status: 202 });
  }
  const asker = await whoIsAsking(request), now = Date.now();
  const starts = await startsOf(asker.id, now);
  const at = nextStart(starts, mapsPerDay(), now);
  if (at !== null) return Response.json({ error: copy.maps.error.tooMany(starts.length, copy.maps.wait(at - now)), opensAt: at } satisfies NotToday, { status: 429 });
  // Before anything changes: the course stays as it is, with its button.
  if (await modelAway()) return refuse(503, copy.maps.error.modelDown);
  const payer = payerOf(request, await askerId(request));
  const no = await pay(payer, "course", 1, now);
  if (no) return notNow(no);

  // Marked busy first, so that no server takes a plan without a run for one that was cut off (lib/ingest/busy.ts).
  await markBusy(id);
  const taken = await db.update(maps)
    .set({ status: "planning", error: null, progress: null, resumed: 0, createdAt: now, owner: asker.id, ...(topic && { topic, brief: null, material: null }) })
    .where(and(eq(maps.courseId, id), eq(maps.status, "failed"), notExists(db.select({ one: sql`1` }).from(mapUnits).where(eq(mapUnits.courseId, id))))).returning({ id: maps.courseId });
  // Another tab was first, so this one planned nothing.
  if (!taken.length) await giveBack(payer, "course", 1, now);
  else {
    if (topic) await setCourseTitle(id, topic, map.topic);
    await planInBackground(id);
  }
  return new Response(null, { status: 202 });
}

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/maps/:id/again", handleGET);
export const POST = timed("POST /api/maps/:id/again", handlePOST);
