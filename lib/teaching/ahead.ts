// The lessons of our own courses (lib/catalog.ts), written before anybody comes: once such a course has been read in and has its
// notes, every slide gets its own lesson (./prepared.ts), so that the first visitor hears the same one as everybody after them.
// In a course somebody uploaded, a slide's lesson is the first one they hear there: many slides of an upload are never opened.
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, lt, or } from "drizzle-orm";
import type { Browser } from "playwright";
import { findEntry, hasSlides } from "../catalog";
import { courses, db, first, leases, preparedLessons, slideNotes, slides } from "../db";
import { dropLease, takeLease } from "../db/shared";
import { FAKE_ORIGIN, openStage, within } from "../ingest/browser";
import { launch } from "../jobs/run";
import { warmBrowser } from "../picture";
import { parseFrameMessage } from "../slide-kit/messages";
import { buildSrcdoc } from "../slide-kit/srcdoc";
import { DEFAULT_TOKENS, type Target } from "../types";
import { lessonsRun } from "./flow";
import { keptLesson } from "./kept";
import { key as slideKey, LEASE_MS as SLIDE_LEASE_MS, onlyItsOwn, PREPARED_VERSION, prepareTurn } from "./prepared";

const key = (courseId: string) => `lessons:${courseId}`;
const LEASE_MS = 60_000;
/** One takes about 20 s with its checks, twice that when it is written again: a step is well within a function's 300 s. */
const TURN_SLIDES = 12, AT_ONCE = 4;

/** The slides of one of our courses that have their notes and no lesson yet, or an old one. null: it isn't one of ours. */
async function without(courseId: string) {
  const course = await first(db.select({ catalog: courses.catalog }).from(courses).where(eq(courses.id, courseId)).limit(1));
  const entry = course?.catalog ? findEntry(course.catalog) : undefined;
  if (!entry || !hasSlides(entry)) return null;
  const rows = (await db.select({ id: slides.id, order: slides.order, title: slides.title, text: slides.text, sourceKind: slides.sourceKind })
    .from(slides).innerJoin(slideNotes, eq(slideNotes.slideId, slides.id)).leftJoin(preparedLessons, eq(preparedLessons.slideId, slides.id))
    .where(and(eq(slides.courseId, courseId), eq(slides.status, "ready"), or(isNull(preparedLessons.checkedAt), lt(preparedLessons.version, PREPARED_VERSION))))
    .orderBy(asc(slides.order))).filter((s) => !keptLesson(entry.slug, s.title));
  if (!rows.length) return [];
  // One is being written, or didn't work out a short while ago.
  const left = new Set((await db.select({ key: leases.key }).from(leases)
    .where(and(inArray(leases.key, rows.map((s) => slideKey(s.id))), gte(leases.until, Date.now())))).map((l) => l.key));
  return rows.filter((s) => !left.has(slideKey(s.id)));
}

/** Starts writing what is missing. false: this isn't one of our courses. Never throws: nobody waits for it. */
export async function startLessons(courseId: string): Promise<boolean> {
  const holder = randomUUID();
  try {
    const todo = await without(courseId);
    if (!todo) return false;
    if (!todo.length || !(await takeLease(key(courseId), LEASE_MS, holder))) return true;
    await launch(lessonsRun, [courseId, holder]);
  } catch (e) {
    console.error(`[lessons] ${courseId}: couldn't be started:`, (e as Error).message);
  }
  return true;
}

/** One step of the run: the next slides, a few at once. "more": call it again. */
export async function lessonsTurn(courseId: string, holder: string): Promise<"more" | "done"> {
  if (!(await takeLease(key(courseId), LEASE_MS, holder))) return "done";
  const renew = setInterval(() => takeLease(key(courseId), LEASE_MS, holder).catch((e: unknown) => console.error(`[lease] ${key(courseId)}:`, e)), LEASE_MS / 3);
  try {
    const todo = (await without(courseId)) ?? [], queue = todo.slice(0, TURN_SLIDES);
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let slide; (slide = queue.shift()); ) {
        // It is held from here on, so a slide that fails is left alone for as long as this lasts, and the run comes to its end.
        if (!(await takeLease(slideKey(slide.id), SLIDE_LEASE_MS, holder))) continue;
        try {
          const { html } = (await first(db.select({ html: slides.html }).from(slides).where(eq(slides.id, slide.id))))!;
          const targets = onlyItsOwn(await thingsOn(await warmBrowser(), html, slide.sourceKind === "html"), slide), set = { targets };
          await db.insert(preparedLessons).values({ slideId: slide.id, courseId, version: 0, targets, createdAt: Date.now() }).onConflictDoUpdate({ target: preparedLessons.slideId, set });
          await prepareTurn(slide.id, holder);
        } catch (e) {
          console.error(`[lessons] ${courseId}: slide ${slide.order}:`, (e as Error).message);
        }
      }
    }));
    clearInterval(renew);
    if (todo.length > TURN_SLIDES) return "more";
    await dropLease(key(courseId), holder);
    return "done";
  } finally {
    clearInterval(renew);
  }
}

/** The things he can point at on a slide, numbered as a student's page numbers them: the slide's own frame is asked, as there. */
export async function thingsOn(browser: Browser, html: string, web: boolean): Promise<Target[]> {
  const token = randomUUID();
  const stage = await openStage(browser, buildSrcdoc({ html, title: "", tokens: DEFAULT_TOKENS }, { token, origin: FAKE_ORIGIN, source: "upload", interactive: false }), { web });
  try {
    await within(stage.frame.evaluate(() => document.fonts.ready.then(() => true)), 6_000, "Loading the fonts").catch(() => {});
    await stage.settle(ARRIVED_MS);
    const answer = stage.page.evaluate((id) => new Promise<unknown>((done) => {
      addEventListener("message", (e) => { if (e.data?.type === "targets" && e.data.id === id) done(e.data); });
      document.querySelector("iframe")!.contentWindow!.postMessage({ type: "targets", id }, "*");
    }), token);
    await stage.settle(ARRIVED_MS);
    const said = parseFrameMessage(await within(answer, 8_000, "Listing what is on the slide"), token);
    return said?.type === "targets" ? said.targets.map(({ n, kind, text, bbox }) => ({ n, kind, text, bbox })) : [];
  } finally {
    await stage.close();
  }
}
/** A page asks a slide about this long after it came up. */
const ARRIVED_MS = 1_500;
