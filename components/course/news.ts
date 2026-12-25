// The one line on a course's card: what is new in the course, or what waits for them there. `lineOf` picks and is pure;
// `linesOf` reads what it needs for all the cards in a few queries. Server-side only.
import { and, asc, inArray, isNull } from "drizzle-orm";
import { ownedBy, type OwnerId } from "@/lib/account/owner";
import { copy } from "@/lib/copy";
import { courses, db, maps, mapUnits, slides } from "@/lib/db";
import { ingestingOf } from "@/lib/ingest/pipeline";
import { NONE, progressOfAll, type CourseProgress } from "@/lib/progress";
import { dueIn } from "@/lib/recall/store";
import { viewMap } from "@/lib/roadmap/store";
import type { CourseMap } from "@/lib/roadmap/types";
import type { SlideStatus } from "@/lib/types";
import { whyFailed } from "./failed";
import { words, type Failure } from "./words";

export interface CourseNow {
  /** null: made from their own slides, without a course map. */
  map: CourseMap | null;
  why: Failure | null;
  /** The course's slides, in order. */
  slides: { id: string; status: SlideStatus }[];
  /** Its slides are being read, or the course is being put together from them. */
  reading: boolean;
  progress: CourseProgress;
  /** Questions from an earlier day that wait today. */
  due: number;
}

export function lineOf(c: CourseNow, now = Date.now()): string {
  const { card } = words;
  const line = c.map ? mapLine(c.map, c, now) : slidesLine(c);
  return c.due && line.studied ? card.also(line.text, card.due(c.due)) : line.text;
}

/** `studied`: there's a lesson to go back to, so a question from the last one can be asked. */
interface Line { text: string; studied: boolean }

function slidesLine({ slides, reading, progress }: CourseNow): Line {
  const { card } = words;
  const say = (text: string): Line => ({ text, studied: progress.lastAt !== null || progress.done.length > 0 });
  const ready = slides.filter((s) => s.status === "ready").length, settled = slides.filter((s) => s.status === "ready" || s.status === "failed").length;
  if (reading || settled < slides.length) return say(card.reading(ready, slides.length));
  if (!slides.length) return say(card.empty);
  if (!ready) return say(card.noneRead);
  const done = progress.done.length;
  return say(done >= ready ? card.allSlides : done ? copy.collection.progress(done, ready) : copy.explore.slides(ready));
}

function mapLine(map: CourseMap, { why, slides, progress }: CourseNow, now: number): Line {
  const { card } = words;
  const later = (text: string): Line => ({ text, studied: false }), say = (text: string): Line => ({ text, studied: true });
  if (map.status === "planning") return later(card.planning);
  if (map.status === "failed" && why?.fault === "danger") return later(card.danger);
  if (map.status === "failed") return later(why?.fault !== "topic" ? card.failed : why.topic === null ? card.failedOwn : card.failedTopic);

  const read = new Set(slides.filter((s) => s.status === "ready").map((s) => s.id));
  const done = new Set(progress.done), opened = new Set([...progress.done, ...progress.started]);
  const made = map.units.filter((u) => u.status === "ready").map((u) => ({ n: u.n, ids: u.slideIds.filter((id) => read.has(id)) }));
  const isNew = made.find((u) => !u.ids.some((id) => opened.has(id)));
  if (isNew) return say(card.unitReady(isNew.n));
  // The first unit they can't study yet.
  const next = map.units.find((u) => u.status !== "ready");
  if (next?.status === "failed") return later(card.unitFailed(next.n));
  if (next?.status === "making") return { text: card.making(next.n), studied: made.length > 0 };
  const left = (u: (typeof made)[number]) => u.ids.some((id) => !done.has(id));
  // Where they stopped comes before anything they left behind.
  const current = made.find((u) => left(u) && u.ids.includes(progress.at?.slideId ?? "")) ?? made.find(left);
  if (current) return say(card.inUnit(current.n, current.ids.filter((id) => done.has(id)).length, current.ids.length));
  if (!next) return say(card.allUnits(map.units.length));
  return say(next.opensAt !== null && next.opensAt > now ? card.opens(next.n, copy.maps.wait(next.opensAt - now)) : card.canMake(next.n));
}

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
