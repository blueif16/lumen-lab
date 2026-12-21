// From an upload to a course that can be studied. An upload is stored and gets its slide rows at once; the rest runs in
// the background. Each course has one queue, so its files are handled strictly in the order they came.
import { and, asc, eq, gt, inArray, isNull, lt, max, or } from "drizzle-orm";
import { courses, db, first, maps, mapUnits, slides } from "../db";
import { newId } from "../ids";
import type { Digest } from "../types";
import { withBrowser } from "./browser";
import { busyWith, markBusy, nothingLeft, STALE_MS, takeOver } from "./busy";
import { digestSlide, summarizeCourse } from "./digest";
import { parseSrcPath, readStyleSample, readUpload, readUploadInfo, saveAsset, saveStyleSample, saveUpload, saveUploadInfo } from "./files";
import { decodeHtml, findHtmlSlides, splitHtml, type Found } from "./html";
import { measureSlide, type Measured } from "./measure";
import { assemblePack, extendRecords, getPack, nextStyle, savePack } from "./pack";
import { BadFile, MAX_SLIDES, openDeck, readDeck, type DeckPage } from "./pptx";
import type { StyleSample } from "./style";

type SlideRow = typeof slides.$inferSelect;

const MB = 1024 * 1024;
export const UPLOAD_LIMITS = { files: 50, pptx: 150 * MB, html: 20 * MB, request: 400 * MB };
const DIGESTS_AT_ONCE = 4;
/** Slides measured for the style guide. A few more than it needs, in case one of the first fails. */
const STYLE_CANDIDATES = 6;

/* ---------- state that outlives a module reload ---------- */

interface State {
  /** The end of each course's queue, and how much is in it. */
  queues: Map<string, Promise<void>>;
  waiting: Map<string, number>;
  uploads: Map<string, Promise<unknown>>;
  digests: number;
  line: (() => void)[];
  /** When this server last looked for work that was cut off. */
  resumedAt: number;
}
const g = globalThis as unknown as { __learneaseIngest?: State };
const state: State = (g.__learneaseIngest ??= { queues: new Map(), waiting: new Map(), uploads: new Map(), digests: 0, line: [], resumedAt: 0 });

/**
 * Runs `work` after everything already queued for this course. When nothing else is waiting, the pack is brought up to date.
 * Meanwhile this server says it is busy with the course (lib/ingest/busy.ts).
 */
function enqueue(courseId: string, work: () => Promise<void>) {
  state.waiting.set(courseId, (state.waiting.get(courseId) ?? 0) + 1);
  const run = (state.queues.get(courseId) ?? Promise.resolve()).then(() => busyWith(courseId, async () => {
    try { await work(); } catch (e) { console.error(`[ingest] ${courseId}:`, e); }
    const left = state.waiting.get(courseId)! - 1;
    state.waiting.set(courseId, left);
    if (left > 0) return;
    try { await updatePack(courseId); } catch (e) { console.error(`[ingest] ${courseId}: the pack couldn't be updated:`, e); }
    if (state.waiting.get(courseId) === 0) { state.waiting.delete(courseId); state.queues.delete(courseId); }
  })).catch((e: unknown) => console.error(`[ingest] ${courseId}:`, e));
  state.queues.set(courseId, run);
}

export const isIngesting = (courseId: string) => state.waiting.has(courseId);
/** For scripts and tests: waits until a course has nothing left to do. */
export async function ingestionDone(courseId: string) {
  while (state.queues.has(courseId)) await state.queues.get(courseId);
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
    await markBusy(courseId, tx); // the new slides are this server's to read from the start
    const last = (await first(tx.select({ n: max(slides.order) }).from(slides).where(eq(slides.courseId, courseId))))?.n ?? 0;
    await tx.insert(slides).values(parts.map(({ part, notes }, i) => ({ id: ids[i], courseId, order: last + i + 1, sourceKind: kind, srcPath: `${file}#${part}`, notes })));
  });
  enqueue(courseId, () => readFile(courseId, file, ids));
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
  await withBrowser((browser) => splitHtml(browser, html, found, async (i, slide) => {
    const row = byPart.get(i + 1);
    if (!row) return;
    if (slide instanceof Error) return fail(row, slide);
    try {
      const notes = [...(deck ? [`shown as ${slide.method}`] : []), ...slide.problems];
      if (slide.method !== "live" && notes.length) console.warn(`[ingest] slide ${row.order}: ${notes.join("; ")}`);
      await done(row, slide.html, await measureSlide(browser, slide.html, { web: true, style: wantsStyle(row), slide: deck ? i + 1 : undefined, log: `slide ${row.order}` }));
    } catch (e) {
      await fail(row, e);
    }
  }));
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
  const { summary, tone } = await summarizeCourse(courseId, course.title, records);
  const samples = (await Promise.all(ready.filter((s) => s.order <= STYLE_CANDIDATES).map((s) => readStyleSample<StyleSample>(courseId, s.id)))).filter((s) => s !== null);
  const pack = await savePack(courseId, assemblePack({ courseTitle: course.title, ...nextStyle(prev, samples, tone), records, summary }));
  console.log(`[ingest] pack v${pack.version}: ${records.length} slides, about ${pack.tokenEstimate} tokens, ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

/* ---------- work that was cut off ---------- */

const RESUMED = "picked up again after a restart";
const RESUME_EVERY_MS = 60_000;
const DAY_MS = 24 * 3600_000;
const STUCK = ["pending", "extracting", "digesting"] as const;

/**
 * Slides whose reading was cut off (lib/ingest/busy.ts) are picked up again, once. If that is cut off too, they are marked
 * failed, so that one slide can't keep bringing a server down. A course whose work ended before its pack was written gets it
 * written. Each server looks at most once a minute, on a request that looks at a course. A course with a map being made is
 * left to resumeMaps (lib/roadmap/pipeline.ts), which picks up its slides too.
 */
export async function resumeIngestion(now = Date.now()) {
  if (now - state.resumedAt < RESUME_EVERY_MS) return;
  state.resumedAt = now;
  const stuck = await db.selectDistinct({ id: slides.courseId }).from(slides).where(inArray(slides.status, [...STUCK]));
  // Courses whose work ended (or was cut off) in the last day, and those from before anyone said: their pack may be missing.
  const quiet = await db.select({ id: courses.id }).from(courses)
    .where(or(isNull(courses.busyAt), and(gt(courses.busyAt, now - DAY_MS), lt(courses.busyAt, now - STALE_MS))));
  const mapped = new Set([
    ...(await db.select({ id: maps.courseId }).from(maps).where(eq(maps.status, "planning"))).map((m) => m.id),
    ...(await db.selectDistinct({ id: mapUnits.courseId }).from(mapUnits).where(inArray(mapUnits.phase, ["making", "importing"]))).map((u) => u.id),
  ]);
  for (const id of new Set([...stuck, ...quiet].map((c) => c.id))) {
    if (mapped.has(id) || isIngesting(id) || !(await takeOver(id, now))) continue;
    if (!(await resumeCourse(id))) await nothingLeft(id);
  }
}

/** Picks up a course's slides that were cut off, and its pack. Call it holding the course (takeOver). Says whether there was anything. */
export async function resumeCourse(courseId: string): Promise<boolean> {
  const stuck = await db.select().from(slides).where(and(eq(slides.courseId, courseId), inArray(slides.status, [...STUCK]))).orderBy(asc(slides.order));
  const byFile = new Map<string, SlideRow[]>();
  for (const row of stuck) {
    if (row.error === RESUMED && row.status !== "pending") { await fail(row, "stopped twice while this slide was being read"); continue; }
    await update(row.id, { error: RESUMED });
    const { file } = parseSrcPath(row.srcPath);
    byFile.set(file, [...(byFile.get(file) ?? []), row]);
  }
  for (const [file, rows] of byFile) {
    const [read, unread] = [rows.filter((r) => r.status === "digesting" && r.html), rows.filter((r) => !(r.status === "digesting" && r.html))];
    enqueue(courseId, async () => {
      if (unread.length) await readFile(courseId, file, unread.map((r) => r.id));
      await Promise.all(read.map((r) => digest(r.id)));
    });
  }
  if (byFile.size) return true;
  // Stopped after the last slide but before the pack was written.
  const last = (await getPack(courseId))?.json.records.at(-1)?.order ?? 0;
  if (!(await readySlides(courseId)).some((s) => s.order > last)) return false;
  enqueue(courseId, async () => {});
  return true;
}
