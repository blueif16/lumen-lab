// Course maps in the database, the daily rules, and the CourseMap the pages read (lib/roadmap/types.ts).
import { ownerOf } from "./visitor";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { copy } from "../copy";
import { courses, db, first, maps, mapUnits, slides } from "../db";
import { createCourse } from "../ingest/courses";
import { isIngesting } from "../ingest/pipeline";
import { readingOf } from "../passages/reading";
import type { SlideStatus } from "../types";
import { DAY_MS } from "./limits";
import type { MapPhase, UnitPhase } from "./records";
import { documentOf, givenAs } from "./source";
import type { CourseMap, Unit, UnitStatus } from "./types";

export type MapRow = typeof maps.$inferSelect;
export type UnitRow = typeof mapUnits.$inferSelect;

/* ---------- the rules, pure ---------- */

export interface UnitClock {
  n: number;
  phase: UnitPhase;
  startedAt: number | null;
}

/**
 * When unit `n` can be made, or null when it can be now (or is made already). A unit opens a day after the one before it
 * was started. When that one hasn't been started yet, the earliest it could be is counted from now.
 */
export function opensAt(units: UnitClock[], n: number, now: number): number | null {
  const unit = units[n - 1];
  if (!unit || (unit.phase !== "planned" && unit.phase !== "failed")) return null;
  const earliest = (k: number): number => {
    if (k <= 1) return now;
    const before = units[k - 2];
    return (before.startedAt ?? Math.max(now, earliest(k - 1))) + DAY_MS;
  };
  const at = earliest(n);
  return at > now ? at : null;
}

/** null: one more may be started now. Otherwise when the next one can be. `starts`: when this person started the others. */
export function nextStart(starts: number[], perDay: number, now: number): number | null {
  const recent = starts.filter((t) => t > now - DAY_MS).sort((a, b) => a - b);
  if (recent.length < perDay) return null;
  if (perDay <= 0 || !recent.length) return now + DAY_MS;
  return recent[recent.length - perDay] + DAY_MS;
}

export type Verdict = { ok: true } | { ok: false; status: 404 | 409; error: string } | { ok: false; status: 429; error: string; opensAt: number };

/** May unit `n` be made now? `units` as the student sees them. */
export function mayMake(map: { status: CourseMap["status"] }, units: (UnitClock & { status: UnitStatus })[], n: number, now: number): Verdict {
  if (map.status === "planning") return { ok: false, status: 409, error: copy.maps.error.planning };
  if (map.status === "failed") return { ok: false, status: 409, error: copy.maps.error.failedMap };
  const unit = units[n - 1];
  if (!unit) return { ok: false, status: 404, error: copy.maps.error.noUnit(n) };
  if (unit.status === "making") return { ok: false, status: 409, error: copy.maps.error.making(n) };
  if (unit.status === "ready") return { ok: false, status: 409, error: copy.maps.error.made(n) };
  const waiting = units.slice(0, n - 1).find((u) => u.status !== "ready");
  if (waiting) return { ok: false, status: 409, error: copy.maps.error.before(n, waiting.n) };
  const at = opensAt(units, n, now);
  if (at !== null) return { ok: false, status: 429, error: copy.maps.error.tooSoon(n, copy.maps.wait(at - now)), opensAt: at };
  return { ok: true };
}

/** What the student sees of a unit whose slides are in the course: their own status says how far along it is. */
export function importedStatus(own: SlideStatus[], ingesting: boolean): { status: UnitStatus; progress?: Unit["progress"]; error?: string } {
  const settled = own.filter((s) => s === "ready" || s === "failed").length;
  if (own.length && settled === own.length && !ingesting) {
    return own.some((s) => s === "ready") ? { status: "ready" } : { status: "failed", error: copy.maps.error.noSlides };
  }
  return { status: "making", progress: { done: Math.min(0.99, 0.7 + (0.3 * settled) / Math.max(1, own.length)), note: copy.maps.notes.importing } };
}

/* ---------- rows ---------- */

export async function createMap(opts: { topic: string; title: string; owner: string; catalog: string | null }): Promise<string> {
  return db.transaction(async (tx) => {
    const course = await createCourse(opts.title, opts.catalog, ownerOf(opts.owner), tx);
    await tx.insert(maps).values({ courseId: course.id, topic: opts.topic, owner: opts.owner, status: "planning", catalog: opts.catalog, createdAt: Date.now() });
    return course.id;
  });
}

export const getMapRow = async (courseId: string): Promise<MapRow | null> => (await first(db.select().from(maps).where(eq(maps.courseId, courseId)).limit(1))) ?? null;
export const getUnitRows = async (courseId: string): Promise<UnitRow[]> => db.select().from(mapUnits).where(eq(mapUnits.courseId, courseId)).orderBy(asc(mapUnits.n));
export const setMap = async (courseId: string, set: Partial<Omit<MapRow, "courseId">>) => {
  await db.update(maps).set(set).where(eq(maps.courseId, courseId));
};
export const setUnit = async (courseId: string, n: number, set: Partial<Omit<UnitRow, "courseId" | "n">>) => {
  await db.update(mapUnits).set(set).where(and(eq(mapUnits.courseId, courseId), eq(mapUnits.n, n)));
};
/** `instead`: only in place of this name, the one we gave it until now. A name they have given it themselves meanwhile stays. */
export const setCourseTitle = async (courseId: string, title: string, instead: string) => {
  await db.update(courses).set({ title }).where(and(eq(courses.id, courseId), eq(courses.title, instead)));
};

/** When this person started the maps that count against their day: all but those that failed before they had a plan. */
export async function startsOf(owner: string, now: number): Promise<number[]> {
  const rows = await db.select({ courseId: maps.courseId, status: maps.status, createdAt: maps.createdAt }).from(maps)
    .where(and(eq(maps.owner, owner), gt(maps.createdAt, now - DAY_MS)));
  const planned = new Set(rows.length ? (await db.select({ courseId: mapUnits.courseId }).from(mapUnits).where(inArray(mapUnits.courseId, rows.map((r) => r.courseId)))).map((r) => r.courseId) : []);
  return rows.filter((r) => r.status !== "failed" || planned.has(r.courseId)).map((r) => r.createdAt);
}

/** The course made from a catalog entry, if there is one. */
export const mapOfCatalog = async (slug: string): Promise<string | null> =>
  (await first(db.select({ id: maps.courseId }).from(maps).where(eq(maps.catalog, slug)).limit(1)))?.id ?? null;

/* ---------- what the pages read ---------- */

function unitView(row: UnitRow, own: Map<string, SlideStatus>, ingesting: boolean, units: UnitClock[], now: number): Unit {
  const base = { n: row.n, title: row.title, about: row.about, sections: row.sections.map((s) => s.title), slideIds: row.slideIds, opensAt: opensAt(units, row.n, now) };
  switch (row.phase) {
    case "planned": return { ...base, status: "planned" };
    case "failed": return { ...base, status: "failed", error: row.error ?? copy.maps.error.unitFailed };
    case "making":
    case "importing": return { ...base, status: "making", progress: row.progress ?? { done: 0, note: copy.maps.notes.writing(1, row.sections.length, row.sections[0]?.title ?? "") } };
    case "imported": return { ...base, ...importedStatus(row.slideIds.map((id) => own.get(id) ?? "failed"), ingesting) };
  }
}

export function viewMap(map: MapRow, rows: UnitRow[], own: Map<string, SlideStatus>, ingesting: boolean, now = Date.now()): CourseMap {
  const clocks = rows.map((r) => ({ n: r.n, phase: r.phase, startedAt: r.startedAt }));
  const status: MapPhase = map.status;
  const doc = documentOf(map.material)?.document;
  return {
    courseId: map.courseId, topic: map.topic, status, ...(map.brief?.language && { language: map.brief.language }),
    units: rows.map((r) => unitView(r, own, ingesting, clocks, now)),
    sources: (map.material ?? []).map(({ title, url }) => ({ title, url })),
    // Maps from before Dec 25 have no courseId and no record of what was read: a long document was cut, and nothing says where.
    ...(doc && { from: givenAs(doc), ...(status === "ready" && doc.courseId && { reading: readingOf(doc) }) }),
    createdAt: map.createdAt,
    ...(status === "planning" && { progress: map.progress ?? { done: 0, note: copy.maps.notes.brief } }),
    ...(status === "failed" && { error: map.error ?? copy.maps.error.planFailed }),
  };
}

export async function readMap(courseId: string): Promise<CourseMap | null> {
  const map = await getMapRow(courseId);
  return map && mapOf(map);
}

export async function mapOf(map: MapRow, now = Date.now()): Promise<CourseMap> {
  const { courseId } = map;
  const [rows, own, ingesting] = await Promise.all([
    getUnitRows(courseId), db.select({ id: slides.id, status: slides.status }).from(slides).where(eq(slides.courseId, courseId)), isIngesting(courseId),
  ]);
  return viewMap(map, rows, new Map(own.map((s) => [s.id, s.status])), ingesting, now);
}
