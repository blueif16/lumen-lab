// The one line on a course's card: what is new in the course, or what waits for them there. `lineOf` picks (./next.ts);
// `linesOf` reads what it needs for all the cards in a few queries. Server-side only.
import { and, asc, inArray, isNull } from "drizzle-orm";
import { ownedBy, type OwnerId } from "@/lib/account/owner";
import { courses, db, maps, mapUnits, slides } from "@/lib/db";
import { ingestingOf } from "@/lib/ingest/pipeline";
import { NONE, progressOfAll } from "@/lib/progress";
import { dueIn } from "@/lib/recall/store";
import { viewMap } from "@/lib/roadmap/store";
import { whyFailed } from "./failed";
import { lineOf } from "./next";

export { lineOf, type CourseNow } from "./next";

/** The line for each course `who` made, by the course's id. */
export async function linesOf(who: OwnerId, now = Date.now()): Promise<Record<string, string>> {
  const ids = (await db.select({ id: courses.id }).from(courses).where(and(isNull(courses.catalog), ownedBy(courses.ownerId, who)))).map((c) => c.id);
  if (!ids.length) return {};
  const [mapRows, unitRows, slideRows, reading, progress, due] = await Promise.all([
    db.select().from(maps).where(inArray(maps.courseId, ids)),
    db.select().from(mapUnits).where(inArray(mapUnits.courseId, ids)).orderBy(asc(mapUnits.n)),
    db.select({ id: slides.id, courseId: slides.courseId, status: slides.status }).from(slides).where(inArray(slides.courseId, ids)).orderBy(asc(slides.order)),
    ingestingOf(ids),
    progressOfAll(ids, who, ownedBy),
    dueIn(ids, who),
  ]);
  return Object.fromEntries(await Promise.all(ids.map(async (id) => {
    const row = mapRows.find((m) => m.courseId === id), own = slideRows.filter((s) => s.courseId === id);
    const map = row ? viewMap(row, unitRows.filter((u) => u.courseId === id), new Map(own.map((s) => [s.id, s.status])), reading.has(id), now) : null;
    return [id, lineOf({ map, why: row ? await whyFailed(row) : null, slides: own, reading: reading.has(id), progress: progress[id] ?? NONE, due: due[id] ?? 0 }, now)] as const;
  })));
}
