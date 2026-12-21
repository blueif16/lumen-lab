// Whether a server is working on a course: reading its slides, planning its map or making a unit (courses.busy_at). The
// server doing that says so every minute while it does, and a course is marked busy in the same step that gives it new work,
// so there is no moment where its work looks abandoned. Work on a course nobody has said that about for STALE_MS was cut
// off (its server stopped, or its request ran out of time), and the next server that looks takes it over: `takeOver` is
// one statement, so only one does.
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { courses, db, type Executor } from "../db";

const EVERY_MS = 60_000;
export const STALE_MS = 5 * 60_000;

interface Beat { count: number; timer: ReturnType<typeof setInterval> }
const beats = ((globalThis as unknown as { __lumenBusy?: Map<string, Beat> }).__lumenBusy ??= new Map());

/** Says that this server is working on the course now. `ex`: a transaction it is part of. */
export async function markBusy(courseId: string, ex: Executor = db, at = Date.now()) {
  await ex.update(courses).set({ busyAt: at }).where(eq(courses.id, courseId));
}

/** Runs `work` saying every minute that this server is busy with the course. Work on the same course at once shares it. */
export async function busyWith<T>(courseId: string, work: () => Promise<T>): Promise<T> {
  let beat = beats.get(courseId);
  if (!beat) {
    const timer = setInterval(() => markBusy(courseId).catch((e: unknown) => console.error(`[busy] ${courseId}:`, e)), EVERY_MS);
    timer.unref?.();
    beat = { count: 0, timer };
    beats.set(courseId, beat);
  }
  beat.count++;
  try {
    await markBusy(courseId);
    return await work();
  } finally {
    if (--beat.count === 0) {
      clearInterval(beat.timer);
      beats.delete(courseId);
    }
  }
}

/** Takes over a course nobody has been busy with for STALE_MS (or ever). True for one server only. */
export async function takeOver(courseId: string, now = Date.now()): Promise<boolean> {
  const taken = await db.update(courses).set({ busyAt: now })
    .where(and(eq(courses.id, courseId), or(isNull(courses.busyAt), lt(courses.busyAt, now - STALE_MS)))).returning({ id: courses.id });
  return taken.length === 1;
}

/** A course taken over that had nothing left to do: it is not looked at again until it has work again. */
export const nothingLeft = (courseId: string) => markBusy(courseId, db, 0);
