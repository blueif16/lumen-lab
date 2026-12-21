// The course-map pipeline: plan a map in the background, then make its units one at a time. Every step is written to the
// database before the next begins, so when work is cut off (its server stopped, or its request ran out of time) `resumeMaps`
// goes on from the last step done, on whichever server looks next. Like the import, what was cut off is picked up once; if
// that is cut off too, it fails with a message the student can read.
import { shelve } from "../account/shelf";
import { ownerOf } from "./visitor";
import { and, asc, eq, gte, inArray, max } from "drizzle-orm";
import { findEntry, hasSlides } from "../catalog";
import { copy } from "../copy";
import { db, first, maps, mapUnits, slides } from "../db";
import { inOrder } from "../agents/context";
import { withBrowser } from "../ingest/browser";
import { busyWith, markBusy, nothingLeft, takeOver } from "../ingest/busy";
import { addUploads, isIngesting, resumeCourse, resumeIngestion } from "../ingest/pipeline";
import { courseLearning } from "../prefs";
import { readDocumentBrief } from "./document";
import { findMaterial } from "./material";
import { MapError, makePlan, readBrief } from "./plan";
import { storage } from "../storage";
import { makeUnitSlides, unitDir } from "./slides";
import { documentOf } from "./source";
import { createMap, getMapRow, getUnitRows, mapOfCatalog, readMap, setCourseTitle, setMap, setUnit, type UnitRow } from "./store";

/* ---------- what is running, across module reloads ---------- */

interface State { running: Map<string, Promise<void>>; resumedAt: number }
const g = globalThis as unknown as { __learneaseMaps?: State };
const state: State = (g.__learneaseMaps ??= { running: new Map(), resumedAt: 0 });

/** Runs the course's work once on this server, saying meanwhile that it is busy with the course (lib/ingest/busy.ts). */
function run(courseId: string, key: string, work: () => Promise<void>) {
  if (state.running.has(key)) return;
  const job = busyWith(courseId, work).catch((e) => console.error(`[maps] ${key}:`, e)).finally(() => state.running.delete(key));
  state.running.set(key, job);
}
const planKey = (courseId: string) => `plan:${courseId}`;
const unitKey = (courseId: string, n: number) => `unit:${courseId}:${n}`;

/** For scripts and tests: waits until nothing is running for this course. */
export async function mapDone(courseId: string) {
  for (;;) {
    const jobs = [...state.running].filter(([k]) => k.includes(courseId)).map(([, p]) => p);
    if (!jobs.length) return;
    await Promise.all(jobs);
  }
}

/** What the student reads when something failed. */
const readable = (e: unknown, otherwise: string) => (e instanceof MapError ? e.student : (e as { status?: number })?.status !== undefined || /fetch|network|timed out|ECONN|abort/i.test(String((e as Error)?.message)) ? copy.maps.error.modelDown : otherwise);

/* ---------- starting ---------- */

export type Started = { courseId: string; created: boolean } | { error: "unknown" | "hasSlides" };

/** Makes the course at once and plans it in the background. The daily limit is the caller's to check first. */
export async function startMap(opts: { topic: string; owner: string } | { catalog: string; owner: string }): Promise<Started> {
  await resumeMaps();
  if ("catalog" in opts) {
    const entry = findEntry(opts.catalog);
    if (!entry) return { error: "unknown" };
    if (hasSlides(entry)) return { error: "hasSlides" };
    // A catalog course is one course for everyone; making it puts it in the asker's collection (lib/account/shelf.ts).
    const before = await mapOfCatalog(entry.slug);
    if (before) {
      await shelve(before, ownerOf(opts.owner));
      return { courseId: before, created: false };
    }
    const courseId = await createMap({ topic: entry.title, title: entry.title, owner: opts.owner, catalog: entry.slug });
    await shelve(courseId, ownerOf(opts.owner));
    run(courseId, planKey(courseId), () => planMap(courseId));
    return { courseId, created: true };
  }
  const topic = opts.topic.replace(/\s+/g, " ").trim();
  const courseId = await createMap({ topic, title: topic, owner: opts.owner, catalog: null });
  run(courseId, planKey(courseId), () => planMap(courseId));
  return { courseId, created: true };
}

/** Plans a map whose rows are made already: one of the student's own material (app/api/maps/document). */
export async function planInBackground(courseId: string) {
  await resumeMaps();
  run(courseId, planKey(courseId), () => planMap(courseId));
}

/* ---------- planning ---------- */

async function planMap(courseId: string) {
  const map = await getMapRow(courseId);
  if (!map || map.status !== "planning") return;
  const entry = map.catalog ? findEntry(map.catalog) : null;
  const key = `${courseId}:map`;
  const started = performance.now();
  try {
    let brief = map.brief;
    // A map of the student's own material has it from the start, and its brief is read from it (lib/roadmap/document.ts).
    const doc = documentOf(map.material);
    if (!brief) {
      await setMap(courseId, { progress: { done: 0.05, note: copy.maps.notes.brief } });
      const asked = entry ? `${entry.title}. ${entry.about} For: ${entry.audience}.` : map.topic;
      const read = doc ? await readDocumentBrief(doc, key) : await readBrief(asked, key);
      if (!read) throw new MapError(doc ? copy.documents.notTeachable : copy.maps.error.notTeachable, "not something a course can teach");
      brief = entry ? { ...read, title: entry.title, audience: entry.audience } : read;
      await setMap(courseId, { brief });
      if (!entry && !doc?.document.named) await setCourseTitle(courseId, brief.title);
    }
    let material = map.material;
    if (!material) {
      await setMap(courseId, { progress: { done: 0.25, note: copy.maps.notes.reading(brief.title) } });
      material = await findMaterial(brief.searches, brief.language);
      await setMap(courseId, { material });
    }
    await setMap(courseId, { progress: { done: 0.5, note: copy.maps.notes.planning } });
    const plan = await makePlan({ topic: map.topic, brief, articles: material, firstUnit: entry?.topics ?? null, affinityKey: key, learning: await courseLearning(courseId) });
    const now = Date.now();
    // Unit 1 starts in the same step, so a restart can't leave a plan with nothing being made.
    await db.transaction(async (tx) => {
      for (const [i, u] of plan.units.entries()) await tx.insert(mapUnits).values({
        courseId, n: i + 1, title: u.title, about: u.about, sections: u.sections,
        ...(i === 0 && { phase: "making" as const, startedAt: now, progress: { done: 0, note: copy.maps.notes.writing(1, u.sections.length, u.sections[0].title) } }),
      });
      await tx.update(maps).set({ status: "ready", material: plan.used.length ? plan.used : material, progress: null, error: null }).where(eq(maps.courseId, courseId));
    });
    console.log(`[maps] ${courseId}: planned ${plan.units.length} units from ${material.length} articles in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  } catch (e) {
    console.error(`[maps] ${courseId}: planning failed:`, (e as Error).message);
    await setMap(courseId, { status: "failed", progress: null, error: readable(e, copy.maps.error.planFailed) });
    return;
  }
  run(courseId, unitKey(courseId, 1), () => makeUnit(courseId, 1));
}

/* ---------- units ---------- */

/** Starts making unit `n`. The daily rule and the order are the caller's to check first (mayMake). */
export async function startUnit(courseId: string, n: number) {
  const unit = (await getUnitRows(courseId)).find((u) => u.n === n);
  if (!unit || state.running.has(unitKey(courseId, n))) return;
  // A unit that failed on the way keeps what it made and goes on from there. One whose slides all failed in the import
  // starts again from nothing.
  const fresh = unit.phase === "imported";
  if (fresh) await retire(courseId, unit);
  await markBusy(courseId); // before the unit says it is being made, so no other server takes it for cut off
  await setUnit(courseId, n, {
    phase: "making", startedAt: Date.now(), error: null, resumed: 0, ...(fresh && { slideIds: [], fromOrder: null }),
    progress: { done: 0, note: copy.maps.notes.writing(1, unit.sections.length, unit.sections[0]?.title ?? "") },
  });
  run(courseId, unitKey(courseId, n), () => makeUnit(courseId, n));
}

/** Before a unit is made again from nothing: its earlier slides go, those on disk and the ones in the course. */
async function retire(courseId: string, unit: UnitRow) {
  await storage().removeFolder(unitDir(courseId, unit.n));
  if (unit.slideIds.length) await db.delete(slides).where(and(inArray(slides.id, unit.slideIds), eq(slides.status, "failed")));
}

async function makeUnit(courseId: string, n: number) {
  const map = await getMapRow(courseId);
  const rows = await getUnitRows(courseId);
  const unit = rows.find((u) => u.n === n);
  if (!map?.brief || !unit || (unit.phase !== "making" && unit.phase !== "importing")) return;
  const started = performance.now();
  try {
    const ctx = {
      courseId, brief: map.brief, articles: map.material ?? [], units: rows.map(({ n, title, about, sections }) => ({ n, title, about, sections })),
      // As they are when this unit is made: a unit made later follows what they've set by then.
      learning: await courseLearning(courseId),
    };
    const total = unit.sections.length;
    // How far it is, saved in the order it comes.
    const progress = inOrder();
    const files = await withBrowser((browser) => makeUnitSlides(browser, ctx, unit, (done, _, next) => {
      progress.add(() => setUnit(courseId, n, { progress: { done: (0.7 * done) / total, note: next ? copy.maps.notes.writing(done + 1, total, next.title) : copy.maps.notes.importing } }));
    }));
    await progress.done();
    const made = performance.now();
    // The slides this unit already has in the course, when a restart cut the hand-over short: each file is one slide.
    let fromOrder = (await getUnitRows(courseId)).find((u) => u.n === n)!.fromOrder;
    if (fromOrder === null) {
      fromOrder = ((await first(db.select({ n: max(slides.order) }).from(slides).where(eq(slides.courseId, courseId))))?.n ?? 0) + 1;
      await setUnit(courseId, n, { phase: "importing", fromOrder, progress: { done: 0.7, note: copy.maps.notes.importing } });
    }
    const already = (await db.select({ id: slides.id }).from(slides).where(and(eq(slides.courseId, courseId), gte(slides.order, fromOrder))).orderBy(asc(slides.order))).map((s) => s.id);
    const result = await addUploads(courseId, files.slice(already.length).map((data, i) => ({ name: `unit-${n}-${already.length + i + 1}.html`, data })));
    if (result.skipped.length) console.warn(`[maps] ${courseId} unit ${n}: the import skipped ${result.skipped.join(", ")}`);
    await setUnit(courseId, n, { phase: "imported", slideIds: [...already, ...result.slideIds], progress: null });
    console.log(`[maps] ${courseId} unit ${n}: ${total} slides made in ${((made - started) / 1000).toFixed(1)} s, handed to the import after ${((performance.now() - started) / 1000).toFixed(1)} s`);
  } catch (e) {
    console.error(`[maps] ${courseId} unit ${n} failed:`, (e as Error).message);
    await setUnit(courseId, n, { phase: "failed", progress: null, error: readable(e, copy.maps.error.unitFailed) });
  }
}

/* ---------- work that was cut off ---------- */

const RESUME_EVERY_MS = 60_000;

/**
 * Picks up maps and units whose work was cut off, and their slides' import (resumeCourse), once: a course nobody has said
 * they are busy with for a while (lib/ingest/busy.ts) is taken over by one server. Each server looks at most once a minute,
 * on a request that looks at a course map.
 */
export async function resumeMaps(now = Date.now()) {
  await resumeIngestion(now);
  if (now - state.resumedAt < RESUME_EVERY_MS) return;
  state.resumedAt = now;
  const planning = await db.select().from(maps).where(eq(maps.status, "planning"));
  const units = await db.select().from(mapUnits).where(inArray(mapUnits.phase, ["making", "importing"]));
  const mine = (courseId: string) => [...state.running.keys()].some((k) => k.includes(courseId));
  for (const courseId of new Set([...planning, ...units].map((r) => r.courseId))) {
    if (mine(courseId) || !(await takeOver(courseId, now))) continue;
    let any = !isIngesting(courseId) && await resumeCourse(courseId);
    for (const map of planning.filter((m) => m.courseId === courseId)) {
      any = true;
      if (map.resumed > 0) { await setMap(courseId, { status: "failed", progress: null, error: copy.maps.error.stopped }); continue; }
      await setMap(courseId, { resumed: map.resumed + 1 });
      run(courseId, planKey(courseId), () => planMap(courseId));
    }
    for (const unit of units.filter((u) => u.courseId === courseId)) {
      any = true;
      if (unit.resumed > 0) { await setUnit(courseId, unit.n, { phase: "failed", progress: null, error: copy.maps.error.stopped }); continue; }
      await setUnit(courseId, unit.n, { resumed: unit.resumed + 1 });
      run(courseId, unitKey(courseId, unit.n), () => makeUnit(courseId, unit.n));
    }
    if (!any) await nothingLeft(courseId);
  }
}

/** The map, after picking up anything that was cut off. */
export async function getCourseMap(courseId: string) {
  await resumeMaps();
  return readMap(courseId);
}
