// The course-map pipeline: plan a map in the background, then make its units one at a time. The work is Workflow runs
// (./flow.ts, lib/jobs/run.ts): mapRun plans the map and makes unit 1, unitRun makes a later unit. Every stage is written to
// the database before the next begins, and a step works from what is stored, so a step tried again after a crash, or a
// run started again by `resumeMaps`, goes on from the last stage done. A run holds a lease on what it makes (the plan, or
// one unit) while it works, so two never make the same thing. Like the import, what a dead run left is picked up once by
// `resumeMaps`; if that is cut off too, it fails with a message the student can read.
import { shelve } from "../account/shelf";
import { ownerOf } from "./visitor";
import { and, asc, eq, gte, inArray, max } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { findEntry, hasSlides } from "../catalog";
import { copy } from "../copy";
import { db, first, maps, mapUnits, slides } from "../db";
import { dropLease, isLeased, takeLease } from "../db/shared";
import { inOrder } from "../agents/context";
import { withBrowser } from "../ingest/browser";
import { busyWith, markBusy, nothingLeft, takeOver } from "../ingest/busy";
import { addUploads, isIngesting, resumeCourse, resumeIngestion } from "../ingest/pipeline";
import { launch, runsSettled } from "../jobs/run";
import { awayFrom } from "../service";
import { courseLearning } from "../prefs";
import { readDocumentBrief, unitArticles } from "./document";
import { mapRun, unitRun } from "./flow";
import { findMaterial } from "./material";
import { inDanger, MapError, makePlan, readBrief } from "./plan";
import { storage } from "../storage";
import { makeUnitSlides, unitDir } from "./slides";
import { documentOf } from "./source";
import { createMap, getMapRow, getUnitRows, mapOfCatalog, readMap, setCourseTitle, setMap, setUnit, type UnitRow } from "./store";

/* ---------- what is running, across servers ---------- */

interface State { resumedAt: number }
const g = globalThis as unknown as { __learneaseMaps?: State };
const state: State = (g.__learneaseMaps ??= { resumedAt: 0 });

/** The leases a run holds while it plans a map, or makes a unit, renewed by its steps: a dead run lets go within LEASE_MS. */
const planKey = (courseId: string) => `map:${courseId}:plan`;
const unitKey = (courseId: string, n: number) => `map:${courseId}:unit:${n}`;
const LEASE_MS = 60_000;
/** A step goes on to the next stage of the plan, or starts another slide of a unit, only this long after it began. */
const STEP_MS = 60_000;
const newHolder = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 16);

/** Starts a run for `key` unless one holds it. False when one does, or the run couldn't be started (resumeMaps looks again). */
async function begin(key: string, start: (holder: string) => Promise<string>): Promise<boolean> {
  const holder = newHolder();
  if (!(await takeLease(key, LEASE_MS, holder))) return false;
  try {
    await start(holder);
    return true;
  } catch (e) {
    console.error(`[maps] ${key}: its run couldn't be started:`, e);
    await dropLease(key, holder);
    return false;
  }
}
const beginPlan = (courseId: string) => begin(planKey(courseId), (holder) => launch(mapRun, [courseId, holder]));
const beginUnit = (courseId: string, n: number) => begin(unitKey(courseId, n), (holder) => launch(unitRun, [courseId, n, holder]));

/**
 * Runs a step's work holding `key` (taken again if it ran out and nobody took it, renewed meanwhile) and saying that the
 * course is being worked on (lib/ingest/busy.ts). null: another run holds it.
 */
async function holding<T>(courseId: string, key: string, holder: string, work: () => Promise<T>): Promise<T | null> {
  if (!(await takeLease(key, LEASE_MS, holder))) return null;
  const renew = setInterval(() => takeLease(key, LEASE_MS, holder).catch((e: unknown) => console.error(`[lease] ${key}:`, e)), LEASE_MS / 4);
  renew.unref?.();
  try {
    return await busyWith(courseId, work);
  } finally {
    clearInterval(renew);
  }
}

/** For scripts and tests: waits until nothing is running for this course. */
export async function mapDone(courseId: string) {
  for (;;) {
    await runsSettled();
    const keys = [planKey(courseId), ...(await getUnitRows(courseId)).map((u) => unitKey(courseId, u.n))];
    if (!(await Promise.all(keys.map((k) => isLeased(k)))).some(Boolean)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** What the student reads when something failed. The model being away is never their topic's fault, also when only an error's message is left of it. */
const readable = (e: unknown, otherwise: string) => (e instanceof MapError ? e.student : awayFrom(e)?.service === "model" || (e as { status?: number })?.status !== undefined || /fetch|network|timed out|ECONN|abort/i.test(String((e as Error)?.message)) ? copy.maps.error.modelDown : otherwise);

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
    await beginPlan(courseId);
    return { courseId, created: true };
  }
  const topic = opts.topic.replace(/\s+/g, " ").trim();
  const courseId = await createMap({ topic, title: topic, owner: opts.owner, catalog: null });
  await beginPlan(courseId);
  return { courseId, created: true };
}

/** Plans a map whose rows are made already: one of the student's own material (app/api/maps/document). */
export async function planInBackground(courseId: string) {
  await resumeMaps();
  await beginPlan(courseId);
}

/* ---------- planning ---------- */

/**
 * A step of mapRun: the plan's next stages (the brief, the material, the plan with its units), as many as fit in STEP_MS.
 * "more": call it again. "planned": unit 1 is being made, which the run does next. "over": nothing for this run to do (the
 * map is planned already or failed, or another run holds it). A MapError fails the map with the student's words; any
 * other error is the World's to try again, and failMap's after that.
 */
export async function planStep(courseId: string, holder: string): Promise<"more" | "planned" | "over"> {
  const out = await holding(courseId, planKey(courseId), holder, async (): Promise<"more" | "planned" | "over"> => {
    const started = Date.now();
    for (;;) {
      const map = await getMapRow(courseId);
      if (!map || map.status !== "planning") return "over";
      try {
        if (await planStage(courseId, map)) return "planned";
      } catch (e) {
        if (!(e instanceof MapError)) throw e;
        console.error(`[maps] ${courseId}: planning failed:`, e.message);
        await setMap(courseId, { status: "failed", progress: null, error: readable(e, copy.maps.error.planFailed) });
        return "over";
      }
      if (Date.now() - started > STEP_MS) return "more";
    }
  });
  if (out !== "more") await dropLease(planKey(courseId), holder);
  return out ?? "over";
}

/** One stage of the plan, the first one not stored yet. True once the plan is stored and unit 1 is being made. */
async function planStage(courseId: string, map: NonNullable<Awaited<ReturnType<typeof getMapRow>>>): Promise<boolean> {
  const entry = map.catalog ? findEntry(map.catalog) : null;
  const key = `${courseId}:map`;
  // A map of the student's own material has it from the start, and its brief is read from it (lib/roadmap/document.ts).
  const doc = documentOf(map.material);
  if (!map.brief) {
    await setMap(courseId, { progress: { done: 0.05, note: copy.maps.notes.brief } });
    const asked = entry ? `${entry.title}. ${entry.about} For: ${entry.audience}.` : map.topic;
    const read = doc ? await readDocumentBrief(doc, key) : await readBrief(asked, key);
    if (!read) throw new MapError(doc ? copy.documents.notTeachable : copy.maps.error.notTeachable, "not something a course can teach");
    const brief = entry ? { ...read, title: entry.title, audience: entry.audience } : read;
    await setMap(courseId, { brief });
    if (!entry && !doc?.document.named) await setCourseTitle(courseId, brief.title, doc?.title ?? map.topic);
    return false;
  }
  const brief = map.brief;
  // Marked, and then the server stopped before the plan was ended.
  if (brief.danger) throw inDanger(brief.language);
  if (!map.material) {
    await setMap(courseId, { progress: { done: 0.25, note: copy.maps.notes.reading(brief.title) } });
    await setMap(courseId, { material: await findMaterial(brief.searches, brief.language) });
    return false;
  }
  const material = map.material;
  const started = performance.now();
  await setMap(courseId, { progress: { done: 0.5, note: copy.maps.notes.planning } });
  const plan = await makePlan({ topic: map.topic, brief, articles: material, firstUnit: entry?.topics ?? null, affinityKey: key, courseId, learning: await courseLearning(courseId) });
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
  return true;
}

/** mapRun broke down for good: the map says so, in words the student can read. */
export async function failMap(courseId: string, holder: string, reason: string) {
  console.error(`[maps] ${courseId}: planning failed:`, reason);
  const map = await getMapRow(courseId);
  if (map?.status === "planning") await setMap(courseId, { status: "failed", progress: null, error: readable(new Error(reason), copy.maps.error.planFailed) });
  await dropLease(planKey(courseId), holder);
}

/* ---------- units ---------- */

/** Starts making unit `n`. The daily rule and the order are the caller's to check first (mayMake). */
export async function startUnit(courseId: string, n: number) {
  const unit = (await getUnitRows(courseId)).find((u) => u.n === n);
  if (!unit || await isLeased(unitKey(courseId, n))) return;
  // A unit that failed on the way keeps what it made and goes on from there. One whose slides all failed in the import
  // starts again from nothing.
  const fresh = unit.phase === "imported";
  if (fresh) await retire(courseId, unit);
  await markBusy(courseId); // before the unit says it is being made, so no other server takes it for cut off
  await setUnit(courseId, n, {
    phase: "making", startedAt: Date.now(), error: null, resumed: 0, ...(fresh && { slideIds: [], fromOrder: null }),
    progress: { done: 0, note: copy.maps.notes.writing(1, unit.sections.length, unit.sections[0]?.title ?? "") },
  });
  if (!(await beginUnit(courseId, n))) console.warn(`[maps] ${courseId} unit ${n}: no run was started for it`);
}

/** Before a unit is made again from nothing: its earlier slides go, those on disk and the ones in the course. */
async function retire(courseId: string, unit: UnitRow) {
  await storage().removeFolder(unitDir(courseId, unit.n));
  if (unit.slideIds.length) await db.delete(slides).where(and(inArray(slides.id, unit.slideIds), eq(slides.status, "failed")));
}

/**
 * A step of a unit's run: makes the unit's slides that aren't made yet (each kept as soon as it is, lib/roadmap/slides.ts),
 * starting none after STEP_MS, and once all are made hands them to the import like any upload. "more": call it again.
 * "over": the unit is handed over or failed, or another run holds it.
 */
export async function unitStep(courseId: string, n: number, holder: string): Promise<"more" | "over"> {
  const key = unitKey(courseId, n);
  const out = await holding(courseId, key, holder, async (): Promise<"more" | "over"> => {
    const map = await getMapRow(courseId);
    const rows = await getUnitRows(courseId);
    const unit = rows.find((u) => u.n === n);
    if (!map?.brief || !unit || (unit.phase !== "making" && unit.phase !== "importing")) return "over";
    const started = performance.now();
    try {
      const ctx = {
        courseId, brief: map.brief, articles: await unitArticles(courseId, unit.sections, { n, of: rows.length }, map.material ?? []), units: rows.map(({ n, title, about, sections }) => ({ n, title, about, sections })),
        // As they are when this unit is made: a unit made later follows what they've set by then.
        learning: await courseLearning(courseId),
      };
      const total = unit.sections.length;
      // How far it is, saved in the order it comes.
      const progress = inOrder();
      const files = await withBrowser((browser) => makeUnitSlides(browser, ctx, unit, (done, _, next) => {
        progress.add(() => setUnit(courseId, n, { progress: { done: (0.7 * done) / total, note: next ? copy.maps.notes.writing(done + 1, total, next.title) : copy.maps.notes.importing } }));
      }, undefined, Date.now() + STEP_MS));
      await progress.done();
      if (!files) return "more";
      const made = performance.now();
      // A check question that didn't hold was left out (./slides.ts), so the map doesn't promise it either.
      if (files.length < unit.sections.length) await setUnit(courseId, n, { sections: unit.sections.filter((s) => s.template !== "check_question") });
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
      return "over";
    } catch (e) {
      if (!(e instanceof MapError)) throw e;
      console.error(`[maps] ${courseId} unit ${n} failed:`, e.message);
      await setUnit(courseId, n, { phase: "failed", progress: null, error: readable(e, copy.maps.error.unitFailed) });
      return "over";
    }
  });
  if (out !== "more") await dropLease(key, holder);
  return out ?? "over";
}

/** A unit's run broke down for good: the unit says so, in words the student can read. */
export async function failUnit(courseId: string, n: number, holder: string, reason: string) {
  console.error(`[maps] ${courseId} unit ${n} failed:`, reason);
  const unit = (await getUnitRows(courseId)).find((u) => u.n === n);
  if (unit && (unit.phase === "making" || unit.phase === "importing")) {
    await setUnit(courseId, n, { phase: "failed", progress: null, error: readable(new Error(reason), copy.maps.error.unitFailed) });
  }
  await dropLease(unitKey(courseId, n), holder);
}

/* ---------- work that was cut off ---------- */

const RESUME_EVERY_MS = 60_000;

/**
 * The safety net under the runs: maps and units whose run died (no run holds them, and nobody has said for a while that
 * they are busy with the course, lib/ingest/busy.ts) get a new run, and their slides' import too (resumeCourse), once. Each
 * server looks at most once a minute, on a request that looks at a course map.
 */
export async function resumeMaps(now = Date.now()) {
  await resumeIngestion(now);
  if (now - state.resumedAt < RESUME_EVERY_MS) return;
  state.resumedAt = now;
  const planning = await db.select().from(maps).where(eq(maps.status, "planning"));
  const units = await db.select().from(mapUnits).where(inArray(mapUnits.phase, ["making", "importing"]));
  for (const courseId of new Set([...planning, ...units].map((r) => r.courseId))) {
    if (!(await takeOver(courseId, now))) continue;
    let any = !(await isIngesting(courseId)) && await resumeCourse(courseId);
    for (const map of planning.filter((m) => m.courseId === courseId)) {
      any = true;
      if (await isLeased(planKey(courseId))) continue;
      if (map.resumed > 0) { await setMap(courseId, { status: "failed", progress: null, error: copy.maps.error.stopped }); continue; }
      await setMap(courseId, { resumed: map.resumed + 1 });
      await beginPlan(courseId);
    }
    for (const unit of units.filter((u) => u.courseId === courseId)) {
      any = true;
      if (await isLeased(unitKey(courseId, unit.n))) continue;
      if (unit.resumed > 0) { await setUnit(courseId, unit.n, { phase: "failed", progress: null, error: copy.maps.error.stopped }); continue; }
      await setUnit(courseId, unit.n, { resumed: unit.resumed + 1 });
      await beginUnit(courseId, unit.n);
    }
    if (!any) await nothingLeft(courseId);
  }
}

/** The map, after picking up anything that was cut off. */
export async function getCourseMap(courseId: string) {
  await resumeMaps();
  return readMap(courseId);
}
