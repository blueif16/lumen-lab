// What a course says on its card: the one line of what is new in it or waits for them there, and what its button does.
// `newsOf` picks (./next.ts); `newsIn` reads what it needs for all the cards of a page in a few queries. Server-side only.
import { and, asc, inArray } from "drizzle-orm";
import { visibleTo, type OwnerId } from "@/lib/account/owner";
import { courses, db, maps, mapUnits, slides } from "@/lib/db";
import { ingestingOf } from "@/lib/ingest/pipeline";
import { NONE, progressIn, type CourseProgress } from "@/lib/progress";
import { viewMap } from "@/lib/roadmap/store";
import { whyFailed } from "./failed";
import { newsOf, unitState, type News, type UnitState } from "./next";

export { lineOf, type CourseNow, type News } from "./next";

/** A course's card. */
export interface Card extends News {
  /** The slide its picture is of: the first one that could be read. null until then. */
  cover: string | null;
  /** The language its name is in, once it is planned. */
  language?: string;
  /** null: a course of imported slides. `here`: they stopped in it. */
  units: { n: number; title: string; state: UnitState; here: boolean }[] | null;
}
type Which = { id: string; catalog: string | null };

/** The card of each of these courses, by the course's id. `known`: how far they are, when the page has read that already. */
export async function newsIn(list: Which[], who: OwnerId, { known, now = Date.now() }: { known?: Record<string, CourseProgress>; now?: number } = {}): Promise<Record<string, Card>> {
  const ids = list.map((c) => c.id);
  if (!ids.length) return {};
  const [mapRows, unitRows, slideRows, reading, progress] = await Promise.all([
    db.select().from(maps).where(inArray(maps.courseId, ids)),
    db.select().from(mapUnits).where(inArray(mapUnits.courseId, ids)).orderBy(asc(mapUnits.n)),
    db.select({ id: slides.id, courseId: slides.courseId, status: slides.status }).from(slides).where(inArray(slides.courseId, ids)).orderBy(asc(slides.order)),
    ingestingOf(ids),
    known ?? progressIn(list, who),
  ]);
  return Object.fromEntries(await Promise.all(ids.map(async (id) => {
    const row = mapRows.find((m) => m.courseId === id), own = slideRows.filter((s) => s.courseId === id), at = progress[id] ?? NONE;
    const map = row ? viewMap(row, unitRows.filter((u) => u.courseId === id), new Map(own.map((s) => [s.id, s.status])), reading.has(id), now) : null;
    const first = own.find((s) => s.status !== "failed");
    return [id, {
      ...newsOf({ map, why: row ? await whyFailed(row) : null, slides: own, reading: reading.has(id), progress: at, due: at.due ?? 0 }, now),
      cover: first?.status === "ready" ? first.id : null, language: map?.language,
      units: map && map.units.map((u) => ({ n: u.n, title: u.title, state: unitState(u, own, at), here: !!at.at && u.slideIds.includes(at.at.slideId) })),
    } satisfies Card] as const;
  })));
}

/** The lines of those of these courses that `who` may see, for a page that waits for one to change (./KeepUp.tsx). */
export async function linesFor(ids: string[], who: OwnerId): Promise<Record<string, string>> {
  const list = ids.length ? await db.select({ id: courses.id, catalog: courses.catalog }).from(courses).where(and(inArray(courses.id, ids), visibleTo(courses.ownerId, who))) : [];
  return Object.fromEntries(Object.entries(await newsIn(list, who)).map(([id, { line }]) => [id, line]));
}
