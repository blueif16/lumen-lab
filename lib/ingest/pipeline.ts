// From an upload to a course that can be studied. An upload is stored and gets its slide rows at once; the rest is a
// Workflow run of the course (./flow.ts, lib/jobs/run.ts): one run per course at a time, which reads its slides in order, a
// few in each step (each slide drawn in the headless browser, then its digest), and then writes the course's pack. Slides
// added while it runs are read by that same run. The run holds a lease on the course while it works (`ingest:<course>`).
import { and, asc, eq, gt, inArray, isNull, lt, max, or, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { courses, db, first, leases, maps, mapUnits, slides } from "../db";
import { dropLease, isLeased, takeLease } from "../db/shared";
import { newId } from "../ids";
import { launch, runsSettled } from "../jobs/run";
import { startNotes } from "../teaching/notes";
import type { Digest } from "../types";
import { withBrowser } from "./browser";
import { busyWith, markBusy, nothingLeft, STALE_MS, takeOver } from "./busy";
import { ingestRun } from "./flow";
import { digestSlide, summarizeCourse } from "./digest";
import { parseSrcPath, readStyleSample, readUpload, readUploadInfo, saveAsset, saveStyleSample, saveUpload, saveUploadInfo } from "./files";
import { decodeHtml, findHtmlSlides, splitHtml, type Found } from "./html";
import { measureSlide, type Measured } from "./measure";
import { assemblePack, extendRecords, getPack, nextStyle, savePack } from "./pack";
import { BadFile, MAX_SLIDES, openDeck, readDeck, type DeckPage } from "./pptx";
import type { StyleSample } from "./style";
import { mark, timePart } from "../timing";

type SlideRow = typeof slides.$inferSelect;

const MB = 1024 * 1024;
export const UPLOAD_LIMITS = { files: 50, pptx: 150 * MB, html: 20 * MB, request: 400 * MB };
const DIGESTS_AT_ONCE = 4;
/** Slides measured for the style guide. A few more than it needs, in case one of the first fails. */
const STYLE_CANDIDATES = 6;

/* ---------- state that outlives a module reload ---------- */

interface State {
  uploads: Map<string, Promise<unknown>>;
  digests: number;
  line: (() => void)[];
  /** When this server last looked for work that was cut off. */
  resumedAt: number;
}
const g = globalThis as unknown as { __learneaseIngest?: State };
const state: State = (g.__learneaseIngest ??= { uploads: new Map(), digests: 0, line: [], resumedAt: 0 });

/* ---------- the course's run ---------- */

/** The lease a course's run holds while it works, renewed by its steps: a run that died lets go within RUN_LEASE_MS. */
const runKey = (courseId: string) => `ingest:${courseId}`;
const RUN_LEASE_MS = 60_000;
/** One step reads at most this many slides, and starts no new file after TURN_MS. It writes the pack too when it has time. */
const TURN_SLIDES = 10;
const TURN_MS = 120_000;
const newHolder = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 16);

/** Starts the course's run, unless one is on it: that one reads the new slides too, before it lets go of the course. */
export async function startIngest(courseId: string): Promise<void> {
  const holder = newHolder();
  if (!(await takeLease(runKey(courseId), RUN_LEASE_MS, holder))) return;
  try {
    await launch(ingestRun, [courseId, holder]);
  } catch (e) {
    // Left to resumeIngestion, which looks again once the course has been quiet for a while.
    console.error(`[ingest] ${courseId}: its run couldn't be started:`, e);
    await dropLease(runKey(courseId), holder);
  }
}

/** Whether a run is reading the course's slides or writing its pack now: the course isn't ready until it's done. */
export const isIngesting = (courseId: string) => isLeased(runKey(courseId));
/** The same for several courses at once: those of `ids` that are being read. */
export async function ingestingOf(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const held = await db.select({ key: leases.key }).from(leases)
    .where(and(inArray(leases.key, ids.map(runKey)), sql`${leases.until} >= ${Date.now()}`));
  return new Set(held.map((l) => l.key.slice("ingest:".length)));
}

/** For scripts and tests: waits until a course has nothing left to do. */
export async function ingestionDone(courseId: string) {
  for (;;) {
    await runsSettled();
    if (!(await isIngesting(courseId))) return;
    await new Promise((r) => setTimeout(r, 200));
  }
}

const TO_DO = ["pending", "extracting", "digesting"] as const;
const toDo = async (courseId: string) =>
  !!(await first(db.select({ id: slides.id }).from(slides).where(and(eq(slides.courseId, courseId), inArray(slides.status, [...TO_DO]))).limit(1)));

/**
 * One step of the course's run: reads the next slides, and when none are left writes the pack and lets go of the course.
 * "more": call it again. "lost": another run has the course (this one's lease ran out). A step tried again after a crash
 * goes on from the slides' rows.
 */
export async function ingestTurn(courseId: string, holder: string): Promise<"more" | "done" | "lost"> {
  const key = runKey(courseId);
  if (!(await takeLease(key, RUN_LEASE_MS, holder))) return "lost";
  const renew = setInterval(() => takeLease(key, RUN_LEASE_MS, holder).catch((e: unknown) => console.error(`[lease] ${key}:`, e)), RUN_LEASE_MS / 4);
  renew.unref?.();
  const work = await busyWith(courseId, async (): Promise<"more" | "pack"> => {
    const started = Date.now();
    try {
      await readSome(courseId, started + TURN_MS);
      if (await toDo(courseId)) return "more";
      if (Date.now() - started > TURN_MS) return "more"; // the pack in a step of its own
      try { await updatePack(courseId); } catch (e) { console.error(`[ingest] ${courseId}: the pack couldn't be updated:`, e); }
      return "pack";
    } finally {
      clearInterval(renew);
    }
  });
  if (work === "more") return "more";
  await dropLease(key, holder);
  // Slides added while it let go are read by the run that takes the course next: this one, unless another took it.
  if (await toDo(courseId) && await takeLease(key, RUN_LEASE_MS, holder)) return "more";
  // The course can be studied from here on. What he has to say beyond the slides is written in a run of its own.
  await startNotes(courseId);
  return "done";
}

/** The course's run broke down for good: the slides it hadn't read say so, and the course is free for the next upload. */
export async function ingestFailed(courseId: string, holder: string, reason: string) {
  console.error(`[ingest] ${courseId}: the run stopped: ${reason}`);
  await db.update(slides).set({ status: "failed", error: `the import stopped: ${reason}`.slice(0, 300) })
    .where(and(eq(slides.courseId, courseId), inArray(slides.status, [...TO_DO])));
  await dropLease(runKey(courseId), holder);
}

async function digestTurn<T>(work: () => Promise<T>): Promise<T> {
  if (state.digests >= DIGESTS_AT_ONCE) await new Promise<void>((go) => state.line.push(go));
  else state.digests++;
  try {
    return await work();
  } finally {
    // The place goes straight to the next in line, so it's never counted twice.
    const next = state.line.shift();
    if (next) next(); else state.digests--;
  }
}

/* ---------- uploading ---------- */

export interface UploadFile {
  /** As the browser sent it. Only its ending is used, and it never becomes part of a path. */
  name: string;
  data: Buffer;
  /** The same bytes, already in storage: the browser sent them there (files.ts, stagedKey). Moved, not written again. */
  staged?: string;
}
export interface UploadResult {
  slideIds: string[];
  /** Files that aren't slides we can read. The others went through. */
  skipped: string[];
}

const looksLikeHtml = (data: Buffer) => /<(!doctype\s+html|html|head|body|section|div|main|article|h1|svg|style|p)\b/i.test(decodeHtml(data.subarray(0, 64 * 1024)));

/** Stores the files and creates their slides, in the order given. Reading them starts in the background. */
export function addUploads(courseId: string, files: UploadFile[]): Promise<UploadResult> {
  // Two uploads to one course must not mix their slides, so the second waits until the first has its rows.
  const run = (state.uploads.get(courseId) ?? Promise.resolve()).catch(() => {}).then(() => store(courseId, files));
  state.uploads.set(courseId, run);
  void run.catch(() => {}).then(() => { if (state.uploads.get(courseId) === run) state.uploads.delete(courseId); });
  return run;
}

async function store(courseId: string, files: UploadFile[]): Promise<UploadResult> {
  const result = await storeAll(courseId, files);
  if (result.slideIds.length) await startIngest(courseId);
  return result;
}

async function storeAll(courseId: string, files: UploadFile[]): Promise<UploadResult> {
  const result: UploadResult = { slideIds: [], skipped: [] };
  for (const { name, data, staged } of files) {
    try {
      const ids = /\.pptx$/i.test(name) ? await storePptx(courseId, data, staged) : /\.html?$/i.test(name) ? await storeHtml(courseId, data, staged) : null;
      if (ids) result.slideIds.push(...ids);
      else result.skipped.push(name);
    } catch (e) {
      console.warn("[ingest] skipped an upload:", e instanceof BadFile ? e.message : e);
      result.skipped.push(name);
    }
  }
  return result;
}

async function storePptx(courseId: string, data: Buffer, staged?: string): Promise<string[]> {
  if (data.length > UPLOAD_LIMITS.pptx) throw new BadFile("too large");
  const deck = await readDeck(data);
  if (deck.hidden) console.warn(`[ingest] left out ${deck.hidden} hidden slides`);
  if (deck.slides.length > MAX_SLIDES) console.warn(`[ingest] ${deck.slides.length} slides in one file, kept the first ${MAX_SLIDES}`);
  return addSlides(courseId, "pptx", data, deck.slides.slice(0, MAX_SLIDES).map((s) => ({ part: s.index + 1, notes: s.notes })), undefined, staged);
}

async function storeHtml(courseId: string, data: Buffer, staged?: string): Promise<string[]> {
  if (data.length > UPLOAD_LIMITS.html) throw new BadFile("too large");
  if (!looksLikeHtml(data)) throw new BadFile("not an HTML page");
  // Looking takes well under a second, and then every slide has its place in the course from the start.
  const found = await withBrowser((browser) => findHtmlSlides(browser, decodeHtml(data)));
  return addSlides(courseId, "html", data, Array.from({ length: Math.max(1, found.elements.length) }, (_, i) => ({ part: i + 1, notes: "" })), found, staged);
}

async function addSlides(courseId: string, kind: "pptx" | "html", data: Buffer, parts: { part: number; notes: string }[], info?: Found, staged?: string): Promise<string[]> {
  const ids = parts.map(() => newId("sl"));
  const file = await saveUpload(courseId, ids[0], kind, data, staged);
  if (info) await saveUploadInfo(file, info);
  // The course's row is held while its new slides take the next places, so two uploads at once don't share any.
  await db.transaction(async (tx) => {
    await tx.select({ id: courses.id }).from(courses).where(eq(courses.id, courseId)).for("update");
    await markBusy(courseId, tx); // the new slides have someone to read them from the start: the run startIngest starts
    const last = (await first(tx.select({ n: max(slides.order) }).from(slides).where(eq(slides.courseId, courseId))))?.n ?? 0;
    await tx.insert(slides).values(parts.map(({ part, notes }, i) => ({ id: ids[i], courseId, order: last + i + 1, sourceKind: kind, srcPath: `${file}#${part}`, notes })));
  });
  return ids;
}

/* ---------- one file ---------- */

const update = async (id: string, set: Partial<SlideRow>) => {
  await db.update(slides).set(set).where(eq(slides.id, id));
};
const fail = async (row: SlideRow, e: unknown) => {
  console.error(`[ingest] slide ${row.order} failed:`, e);
  await update(row.id, { status: "failed", error: String((e as Error)?.message ?? e).split("\n")[0].slice(0, 300) });
};

/** Makes the slides of one file, and their digests as soon as each slide is there. A slide that fails leaves the others alone. */
async function readFile(courseId: string, file: string, ids: string[]) {
  const rows = await db.select().from(slides).where(inArray(slides.id, ids)).orderBy(asc(slides.order));
  const started = performance.now();
  const digests: Promise<void>[] = [];
  const done = async (row: SlideRow, html: string, m: Measured, theme?: StyleSample["theme"]) => {
    if (m.style) await saveStyleSample(courseId, row.id, { ...m.style, ...(theme && { theme }) } satisfies StyleSample);
    await update(row.id, { html, shapes: m.shapes, text: m.text, title: m.title, status: "digesting", error: null });
    mark("slide"); // the first slide read, in the step's timing line (lib/timing.ts)
    digests.push(digest(row.id));
  };
  const wantsStyle = (row: SlideRow) => row.order <= STYLE_CANDIDATES;
  try {
    const work = rows[0]?.sourceKind === "pptx" ? readPptx : readHtml;
    await work(courseId, file, rows, done, wantsStyle);
  } catch (e) {
    // The file as a whole can't be read. Whatever it already gave us stays.
    for (const row of await db.select().from(slides).where(inArray(slides.id, ids))) if (row.status === "pending" || row.status === "extracting") await fail(row, e);
  }
  const read = performance.now();
  await Promise.all(digests);
  console.log(`[ingest] ${rows.length} slides: read in ${((read - started) / 1000).toFixed(1)} s, digests done after ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

type Done = (row: SlideRow, html: string, m: Measured, theme?: StyleSample["theme"]) => Promise<void>;

async function readPptx(courseId: string, file: string, rows: SlideRow[], done: Done, wantsStyle: (row: SlideRow) => boolean) {
  const data = await readUpload(file);
  const save = (bytes: Uint8Array, type: string) => saveAsset(courseId, bytes, type);
  await withBrowser(async (browser) => {
    let deck: DeckPage | null = null;
    try {
      for (const row of rows) {
        await update(row.id, { status: "extracting" });
        for (let attempt = 0; ; attempt++) {
          try {
            deck ??= await openDeck(browser, data, save);
            const slide = await deck.convert(parseSrcPath(row.srcPath).slide - 1);
            if (slide.problems.length) console.warn(`[ingest] slide ${row.order}: ${slide.problems.slice(0, 5).join("; ")}`);
            await done(row, slide.html, await measureSlide(browser, slide.html, { web: false, style: wantsStyle(row), log: `slide ${row.order}` }), slide.theme);
            break;
          } catch (e) {
            // A slide can take the page down with it, so the next try gets a fresh one.
            await deck?.close();
            deck = null;
            if (attempt === 0 && browser.isConnected()) continue;
            await fail(row, e);
            break;
          }
        }
      }
    } finally {
      await (deck as DeckPage | null)?.close();
    }
  });
}

async function readHtml(_courseId: string, file: string, rows: SlideRow[], done: Done, wantsStyle: (row: SlideRow) => boolean) {
  const html = decodeHtml(await readUpload(file));
  const found = (await readUploadInfo<Found>(file)) ?? { elements: [] };
  const deck = found.elements.length > 1;
  const byPart = new Map(rows.map((r) => [parseSrcPath(r.srcPath).slide, r]));
  for (const row of rows) await update(row.id, { status: "extracting" });
  const only = new Set(rows.map((r) => parseSrcPath(r.srcPath).slide - 1));
  await withBrowser((browser) => splitHtml(browser, html, found, async (i, slide) => {
    const row = byPart.get(i + 1);
    if (!row) return;
    if (slide instanceof Error) return fail(row, slide);
    try {
      const notes = [...(deck ? [`shown as ${slide.method}`] : []), ...slide.problems];
      if (slide.method !== "live" && notes.length) console.warn(`[ingest] slide ${row.order}: ${notes.join("; ")}`);
      await done(row, slide.html, await timePart("browser.measure", () => measureSlide(browser, slide.html, { web: true, style: wantsStyle(row), slide: deck ? i + 1 : undefined, log: `slide ${row.order}` })));
    } catch (e) {
      await fail(row, e);
    }
  }, undefined, only));
}

/* ---------- digests ---------- */

const digest = (id: string) => digestTurn(async () => {
  const row = await first(db.select().from(slides).where(eq(slides.id, id)).limit(1));
  const course = row && await first(db.select().from(courses).where(eq(courses.id, row.courseId)).limit(1));
  if (!row || !course) return;
  try {
    const before = (await db.select({ order: slides.order, title: slides.title }).from(slides).where(eq(slides.courseId, row.courseId)).orderBy(asc(slides.order)))
      .filter((s) => s.order < row.order && s.title).slice(-3).map((s) => s.title);
    const { digest: d } = await digestSlide(row.courseId, course.title, { order: row.order, title: row.title, text: row.text, notes: row.notes, before });
    await update(id, { digest: d, title: row.title || d.title, status: "ready", error: null });
  } catch (e) {
    await fail(row, e);
  }
});

/* ---------- the pack ---------- */

const readySlides = (courseId: string) => db.select().from(slides).where(and(eq(slides.courseId, courseId), eq(slides.status, "ready"))).orderBy(asc(slides.order));

/** Writes a new pack version when there are ready slides the latest one doesn't have. */
async function updatePack(courseId: string) {
  const course = await first(db.select().from(courses).where(eq(courses.id, courseId)).limit(1));
  if (!course) return;
  const ready = await readySlides(courseId);
  const prev = (await getPack(courseId))?.json ?? null;
  const last = prev?.records.at(-1)?.order ?? 0;
  const fresh = ready.filter((s) => s.order > last);
  if (!fresh.length) return;
  const started = performance.now();
  const records = extendRecords(prev?.records ?? [], fresh.map((s) => ({ order: s.order, digest: s.digest as Digest, text: s.text })));
  const { summary, tone } = await timePart("pack.summary", () => summarizeCourse(courseId, course.title, records));
  const samples = (await Promise.all(ready.filter((s) => s.order <= STYLE_CANDIDATES).map((s) => readStyleSample<StyleSample>(courseId, s.id)))).filter((s) => s !== null);
  const pack = await savePack(courseId, assemblePack({ courseTitle: course.title, ...nextStyle(prev, samples, tone), records, summary }));
  console.log(`[ingest] pack v${pack.version}: ${records.length} slides, about ${pack.tokenEstimate} tokens, ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

/* ---------- the slides a step reads ---------- */

const RESUMED = "picked up again after a restart";

/**
 * Reads the course's next slides that aren't done, in order, a file at a time, up to TURN_SLIDES and starting no new file
 * after `until`. A slide that is still being read or digested when a step starts was cut off (a step of a run, tried again
 * after its function stopped, or a run that died): it is read again, once. If that is cut off too, it is marked failed, so
 * that one slide can't keep bringing a server down.
 */
async function readSome(courseId: string, until: number) {
  const rows = await db.select().from(slides).where(and(eq(slides.courseId, courseId), inArray(slides.status, [...TO_DO]))).orderBy(asc(slides.order));
  const byFile = new Map<string, SlideRow[]>();
  let taken = 0;
  for (const row of rows) {
    if (taken >= TURN_SLIDES) break;
    if (row.status !== "pending") {
      if (row.error === RESUMED) { await fail(row, "stopped twice while this slide was being read"); continue; }
      await update(row.id, { error: RESUMED });
    }
    const { file } = parseSrcPath(row.srcPath);
    byFile.set(file, [...(byFile.get(file) ?? []), row]);
    taken++;
  }
  for (const [file, part] of byFile) {
    if (Date.now() > until) return;
    const [read, unread] = [part.filter((r) => r.status === "digesting" && r.html), part.filter((r) => !(r.status === "digesting" && r.html))];
    if (unread.length) await readFile(courseId, file, unread.map((r) => r.id));
    await Promise.all(read.map((r) => digest(r.id)));
  }
}

/* ---------- work that was cut off ---------- */

const RESUME_EVERY_MS = 60_000;
const DAY_MS = 24 * 3600_000;

/**
 * The safety net under the runs: a course with slides not done, or whose work ended before its pack was written, that
 * nobody has said they are busy with for STALE_MS (lib/ingest/busy.ts) and no run holds, gets a new run. Each server looks
 * at most once a minute, on a request that looks at a course. A course with a map being made is left to resumeMaps
 * (lib/roadmap/pipeline.ts), which picks up its slides too.
 */
export async function resumeIngestion(now = Date.now()) {
  if (now - state.resumedAt < RESUME_EVERY_MS) return;
  state.resumedAt = now;
  const stuck = await db.selectDistinct({ id: slides.courseId }).from(slides).where(inArray(slides.status, [...TO_DO]));
  // Courses whose work ended (or was cut off) in the last day, and those from before anyone said: their pack may be missing.
  const quiet = await db.select({ id: courses.id }).from(courses)
    .where(or(isNull(courses.busyAt), and(gt(courses.busyAt, now - DAY_MS), lt(courses.busyAt, now - STALE_MS))));
  const mapped = new Set([
    ...(await db.select({ id: maps.courseId }).from(maps).where(eq(maps.status, "planning"))).map((m) => m.id),
    ...(await db.selectDistinct({ id: mapUnits.courseId }).from(mapUnits).where(inArray(mapUnits.phase, ["making", "importing"]))).map((u) => u.id),
  ]);
  for (const id of new Set([...stuck, ...quiet].map((c) => c.id))) {
    if (mapped.has(id) || await isIngesting(id) || !(await takeOver(id, now))) continue;
    if (!(await resumeCourse(id))) await nothingLeft(id);
  }
}

/** Starts a run for a course with slides not done, or ready slides its pack doesn't have yet. Says whether there was anything. */
export async function resumeCourse(courseId: string): Promise<boolean> {
  if (!(await toDo(courseId))) {
    const last = (await getPack(courseId))?.json.records.at(-1)?.order ?? 0;
    if (!(await readySlides(courseId)).some((s) => s.order > last)) return false;
  }
  await startIngest(courseId);
  return true;
}
