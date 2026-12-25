// Why a course couldn't be planned, as it really was. Server-side only.
//
// `maps.error` is what we told them, and it isn't always true. Until Dec 24, 2026 a plan that failed because the model was
// away asked them for "a few more words": the reason was lost on the way out of its Workflow step, so the fault looked like
// theirs. Every call of a plan is written down with its own error (`calls`, under the plan's affinity key), and that says
// what happened, also for the courses that failed before.
import { and, desc, eq, gte } from "drizzle-orm";
import { copy } from "@/lib/copy";
import { calls, db, first } from "@/lib/db";
import { documentOf } from "@/lib/roadmap/source";
import { helpIn } from "@/lib/roadmap/help";
import { getMapRow, mapOf, type MapRow } from "@/lib/roadmap/store";
import { awayFrom, meaning } from "@/lib/service";
import type { Failure, Plan } from "./words";

/** What rows from before Dec 25, 2026 hold where it now says `planFailed`. It wasn't their words, and there is no box to write more in. */
const ASKED_FOR_MORE = "The plan for this course didn't come together. Try again, perhaps with a few more words about what you'd like to learn.";

/** Whether a call didn't come through because of the model, and not because of what we sent. `error`: the provider's words ("402 …"). */
export function wasAway(call: { status: string; error: string | null } | undefined): boolean {
  if (!call || call.status === "ok" || call.status === "truncated") return false;
  if (call.status === "timeout" || awayFrom(call.error ?? "")) return true;
  const status = /^(\d{3})\b/.exec(call.error ?? "")?.[1];
  return !!meaning({ status: status ? Number(status) : undefined, text: call.error ?? "" });
}

/** null: it didn't fail. */
export async function whyFailed(map: Pick<MapRow, "courseId" | "status" | "error" | "topic" | "brief" | "material" | "catalog" | "createdAt">): Promise<Failure | null> {
  if (map.status !== "failed") return null;
  const { error } = copy.maps;
  if (map.brief?.danger) return { fault: "danger", error: helpIn(map.brief.language).words, topic: null };
  // What they gave us, when it can be put differently: not their own document, and not a course of the library.
  const topic = map.catalog || documentOf(map.material) ? null : map.topic;
  if (map.error === error.notTeachable || map.error === copy.documents.notTeachable) return { fault: "topic", error: map.error, topic };
  // A plan is made one call after the other, so the last one is what it ended on. Calls from before it was planned again don't count.
  const last = await first(db.select({ status: calls.status, error: calls.error }).from(calls)
    .where(and(eq(calls.affinityKey, `${map.courseId}:map`), eq(calls.role, "map_plan"), gte(calls.createdAt, map.createdAt))).orderBy(desc(calls.createdAt)).limit(1));
  if (wasAway(last)) return { fault: "ours", error: error.modelDown, topic };
  return { fault: "ours", error: map.error && map.error !== ASKED_FOR_MORE ? map.error : error.planFailed, topic };
}

/**
 * What the course's page knows at the first look, so that where they are and what comes next stand there at once. `asOf`: the
 * time it is true for. The browser starts from the same one, and says when a unit opens in the student's own time.
 */
export async function planAtFirst(courseId: string, asOf = Date.now()): Promise<Plan & { asOf: number }> {
  const row = await getMapRow(courseId);
  if (!row) return { map: null, why: null, asOf };
  const [map, why] = await Promise.all([mapOf(row, asOf), whyFailed(row)]);
  return { map, why, asOf };
}
