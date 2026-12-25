// Digests made again after an outage. While the model is away a slide still gets a digest, from its own words
// (fallbackDigest), so a course can be studied at once; but he then knows nothing of what the slide builds on or where
// students go wrong. Once the model works again (lib/service.ts) those slides are read again and the course's pack is
// written anew. Sessions move to it by themselves (upToDate in lib/sessions.ts).
//
// Which ones they are is read from the slides, not kept beside them: a digest that says nothing but the slide's own words, and
// names no concept, prerequisite or confusion, is no reading of it, wherever it came from. So decks from past outages are found
// as well. What comes back no better than that is never written in its place.
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { courses, db, first, slides } from "../db";
import { dropLease, isLeased, sleep, takeLease } from "../db/shared";
import { launch } from "../jobs/run";
import { isAway, known } from "../service";
import { startNotes } from "../teaching/notes";
import { DEFAULT_TOKENS, type Digest, type PackJson } from "../types";
import { digestSlide, fallbackDigest, summarizeCourse, type SlideInput } from "./digest";
import { assemblePack, extendRecords, getPack, savePack } from "./pack";
import { redigestRun } from "./redigest-flow";

const KEY = "redigest";
const LEASE_MS = 5 * 60_000;
/** What a run had to leave is looked for this often, over all servers: an import that was still going on, a server that stopped. */
const LEFT_OVER_MS = 6 * 3600_000;
/** A step reads about this many slides, some at once, well within a function's 300 s. */
const TURN_SLIDES = 40;
const AT_ONCE = 4;
/** An import that is going on in the course holds this key (lib/ingest/pipeline.ts) and comes first. */
const readingKey = (courseId: string) => `ingest:${courseId}`;
/** It gets this long to finish. A course whose import takes longer keeps its digests until the next time. */
const WAIT_MS = 120_000;

type Row = Pick<typeof slides.$inferSelect, "id" | "courseId" | "order" | "title" | "text" | "notes" | "digest">;

const letters = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();

/** Whether this digest is only the slide's own words: passages of its text, or what fallbackDigest puts together from it. */
export function isFallback({ order, title, text, notes, digest: d }: Omit<Row, "id" | "courseId">): boolean {
  if (!d || !text.trim() || d.concepts.length || d.prerequisites.length || d.likelyConfusions.length) return false;
  const own = letters(text);
  if ([d.summary, ...d.keyPoints].every((said) => own.includes(letters(said)))) return true;
  // It leaves out the title and the buttons, so its summary needn't be one passage. A slide without a title was given its first line as one, so both are tried.
  return [title, ""].some((t) => {
    const own = fallbackDigest({ order, title: t, text, notes, before: [] });
    return own.summary === d.summary && own.keyPoints.join("\n") === d.keyPoints.join("\n");
  });
}

/** Slides whose digest has to be made again, course by course. `after`: those behind this one, so that one that can't be read isn't tried for ever. */
async function waiting(after: { courseId: string; order: number } | null): Promise<Row[]> {
  const rows = await db.select({ id: slides.id, courseId: slides.courseId, order: slides.order, title: slides.title, text: slides.text, notes: slides.notes, digest: slides.digest }).from(slides)
    .where(and(
      eq(slides.status, "ready"), sql`${slides.digest}::jsonb -> 'concepts' = '[]'::jsonb`, sql`${slides.digest}::jsonb -> 'likelyConfusions' = '[]'::jsonb`,
      after ? sql`(${slides.courseId}, ${slides.order}) > (${after.courseId}, ${after.order})` : undefined,
    )).orderBy(asc(slides.courseId), asc(slides.order));
  return rows.filter(isFallback);
}

/** Starts the run, unless one is going on or there is nothing to do. Never throws. */
export async function digestAgain(): Promise<void> {
  const holder = randomUUID();
  try {
    if (!(await waiting(null)).length || !(await takeLease(KEY, LEASE_MS, holder))) return;
    await launch(redigestRun, [holder]);
  } catch (e) {
    console.error("[ingest] reading slides again couldn't be started:", (e as Error).message);
  }
}

/** The same without an outage before it, now and then (lib/service.ts). Never throws. */
export async function digestLeftOver(): Promise<void> {
  if (await takeLease(`${KEY}:look`, LEFT_OVER_MS, randomUUID()).catch(() => false)) await digestAgain();
}

export type Place = { courseId: string; order: number };

/** One step of the run: the next course's slides, as many as fit. Gives where to go on, or null when it's done or the model is away again. */
export async function redigestTurn(holder: string, after: Place | null): Promise<Place | null> {
  if (!(await takeLease(KEY, LEASE_MS, holder))) return null;
  const all = await waiting(after);
  const courseId = all[0]?.courseId;
  const course = courseId && await first(db.select().from(courses).where(eq(courses.id, courseId)).limit(1));
  if (!courseId) {
    await dropLease(KEY, holder);
    return null;
  }
  const part = all.filter((r) => r.courseId === courseId).slice(0, TURN_SLIDES);
  if (course && await untilRead(courseId)) {
    const titles = await db.select({ order: slides.order, title: slides.title }).from(slides).where(eq(slides.courseId, courseId)).orderBy(asc(slides.order));
    const queue = [...part];
    const made = new Map<string, Digest>();
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let row; !isAway(known("model")) && (row = queue.shift()); ) {
        const { order, title, text, notes } = row;
        const input: SlideInput = { order, title, text, notes, before: titles.filter((s) => s.order < order && s.title).slice(-3).map((s) => s.title) };
        const { digest, fallback } = await digestSlide(courseId, course.title, input);
        if (!fallback && !isFallback({ ...row, digest })) made.set(row.id, digest);
      }
    }));
    // The pack first. Until the slides have their digests too they still count as waiting, so whatever stops this in between
    // only means that it's done once more, and never that he goes on teaching from the old words.
    if (made.size && await writePack(courseId, course.title, made, holder)) {
      for (const [id, digest] of made) await db.update(slides).set({ digest }).where(eq(slides.id, id));
      console.log(`[ingest] ${courseId}: ${made.size} slides read again after an outage`);
      await startNotes(courseId);
    }
  }
  if (isAway(known("model"))) {
    // What is left is still recognised by its digest when the model comes back.
    await dropLease(KEY, holder);
    return null;
  }
  return { courseId, order: part.at(-1)!.order };
}

/** Waits until no import is going on in the course. false: it's still going on. */
async function untilRead(courseId: string): Promise<boolean> {
  const until = Date.now() + WAIT_MS;
  while (await isLeased(readingKey(courseId))) {
    if (Date.now() > until) return false;
    await sleep(1_000);
  }
  return true;
}

/**
 * The pack once more, with these new digests. false: it wasn't written, because the model went away again, an import is taking
 * its time, or the course is gone.
 */
async function writePack(courseId: string, courseTitle: string, made: Map<string, Digest>, holder: string): Promise<boolean> {
  for (;;) {
    const prev = (await getPack(courseId))?.json;
    if (!prev) return false;
    const rows = await db.select().from(slides).where(and(eq(slides.courseId, courseId), eq(slides.status, "ready"))).orderBy(asc(slides.order));
    const last = prev.records.at(-1)?.order ?? 0;
    const records: PackJson["records"] = extendRecords([], rows.filter((s) => s.order <= last).map((s) => ({ order: s.order, digest: made.get(s.id) ?? (s.digest as Digest), text: s.text })));
    const { summary, tone } = await summarizeCourse(courseId, courseTitle, records);
    if (isAway(known("model"))) return false;
    while (!(await takeLease(readingKey(courseId), 30_000, holder))) if (!(await untilRead(courseId))) return false;
    try {
      const now = (await getPack(courseId))?.json;
      if (!now) return false;
      // Slides came in while the summary was written, and it has to know them.
      if ((now.records.at(-1)?.order ?? 0) !== last) continue;
      // The style was set by the first slides and stays; only how the teacher sounds may still be missing.
      const style = tone && now.style.tone === DEFAULT_TOKENS.tone ? { ...now.style, tone } : now.style;
      // Without a goal it's only the slides' titles (fallbackSummary), and what was there may be better.
      await savePack(courseId, assemblePack({ ...now, style, records, summary: summary.goal || !now.summary.goal ? summary : now.summary }));
      return true;
    } finally {
      await dropLease(readingKey(courseId), holder);
    }
  }
}
