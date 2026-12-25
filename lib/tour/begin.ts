// How a tour begins, for the two places that begin one: /tour, and the box on the front page once somebody presses Start in it.
// It makes a session of its own in the sample course (the heart), marked as the tour's, so nothing of theirs is touched and it
// never becomes the place they go on studying from (lib/progress.ts). Nothing here runs because somebody only looks.
import { playInSession } from "../client/speech";
import { untilReady } from "../client/start-course";
import { copy } from "../copy";
import type { ApiError } from "../types";
import { startTour } from "./steps";
import { tourStore } from "./store";

/** The sample course: the library's entry, or a course with its title from before the library had it. */
const SAMPLE_ENTRY = "heart";
const SAMPLE_TITLE = "The heart and circulation";
const words = copy.tour;

/** `sessionId`: the tour's lesson, to be opened. Otherwise why not, in words for them. `again`: trying again may help. */
export type Begun = { sessionId: string } | { problem: string; again: boolean };

/** The server says no for today, and when it's possible again (lib/budget.ts, notNow). */
class NotNow extends Error {}

async function ask<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (res.ok) return await res.json() as T;
  const said = ((await res.json().catch(() => null)) as ApiError | null)?.error;
  if (res.status === 429 && said) throw new NotNow(said);
  throw new Error(String(res.status));
}

/** Theirs already, or added to their courses from the library (made once for everyone, then shared). null: this install hasn't got it. */
async function sampleCourse(): Promise<string | null> {
  const courses = await ask<{ id: string; title: string; catalog: string | null }[]>("/api/courses");
  const mine = courses.find((c) => c.catalog === SAMPLE_ENTRY) ?? courses.find((c) => c.title === SAMPLE_TITLE);
  if (mine) return mine.id;
  return ask<{ id: string }>(`/api/catalog/${SAMPLE_ENTRY}`, {}).then((c) => c.id, (e: unknown) => { if (e instanceof NotNow) throw e; return null; });
}

/** `waiting`: the course's slides are being read first, which happens once on an install. */
export async function beginTour(waiting: () => void): Promise<Begun> {
  try {
    const courseId = await sampleCourse();
    if (!courseId) return { problem: words.noSample, again: false };
    await untilReady(courseId, waiting);
    const session = await ask<{ id: string }>("/api/sessions", { courseId, tour: true });
    // The board the tour opens on slide 2 (./board.ts). Without it the tour still runs; that step can be skipped.
    await ask(`/api/sessions/${session.id}/tour-board`, {}).catch(() => null);
    // He talks the tour through: this session opens in Play. Their other sessions keep their own.
    playInSession(session.id);
    tourStore.answered("yes");
    tourStore.set(startTour(session.id, courseId, Date.now()));
    return { sessionId: session.id };
  } catch (e) {
    return e instanceof NotNow ? { problem: e.message, again: false } : { problem: words.startFailed, again: true };
  }
}
