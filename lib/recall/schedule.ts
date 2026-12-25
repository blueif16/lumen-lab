// When a question comes back, and what the answers so far say. Pure. The evidence and the choices are in
// docs/design/memory.md.
import type { Asking } from "./types";

export const DAY_MS = 86_400_000;
/** Answers this far apart are on different days, wherever the learner lives: a night lies between them. */
export const LATER_MS = 8 * 3_600_000;
/** Days until it's asked again: the next day after a miss, and further apart each time they know it by themselves. */
export const GAPS = [1, 3, 7, 21, 60] as const;
const MISSED = GAPS[0], TAUGHT = GAPS[1];

/** They knew it: the first answer was right, and nobody had helped. */
export const isAlone = (a: Asking) => a.right && !a.helped;
/** Asked later than the lesson that taught it, and on another day than the time before. Only this shows what stayed. */
const isLater = (a: Asking, before: Asking | undefined) => !!a.again && !!before && a.at - before.at >= LATER_MS;

/**
 * Days until it comes back after the last of `askings`. Right and alone on a later day widens the gap. Right in the lesson
 * itself says little, because he had just explained it, so that never widens it. With help: it stays as it was, a miss brings
 * it back the next day.
 */
export function gapAfter(askings: Asking[], gap: number | null): number {
  const last = askings.at(-1);
  if (!last || !last.right) return MISSED;
  if (!isAlone(last)) return Math.min(gap ?? MISSED, TAUGHT);
  if (isLater(last, askings.at(-2))) return GAPS.find((g) => g > (gap ?? 0)) ?? GAPS.at(-1)!;
  return gap ?? TAUGHT;
}

/**
 * solid: known alone on a later day, and not missed since. shaky: missed, or only right with help, and nothing better since.
 * new: right by themselves, but only while it was being taught. known: they said so themselves, so it isn't asked any more.
 */
export type Standing = "solid" | "shaky" | "new" | "known";
export function standingOf({ askings, dueAt }: { askings: Asking[]; dueAt: number | null }): Standing {
  if (dueAt === null) return "known";
  const proof = askings.findLastIndex((a, i) => isAlone(a) && isLater(a, askings[i - 1]));
  const slip = askings.findLastIndex((a) => !isAlone(a));
  if (proof > slip) return "solid";
  return slip >= 0 ? "shaky" : "new";
}

/** The learner's day, as their browser has it. */
export interface Day { from: number; to: number; now: number }
/** `midnight` is the start of their day. One that can't be today's is left out, and then it's the last 24 hours. */
export function dayOf(midnight: number | undefined, now = Date.now()): Day {
  const from = midnight !== undefined && midnight <= now && now - midnight < 1.1 * DAY_MS ? midnight : now - DAY_MS + 1;
  return { from, to: from + DAY_MS, now };
}
/** `dueAt` of a question they asked for themselves ("Ask me again"): it comes with their next visit, also on the same day. */
export const WISHED = 0;
interface When { dueAt: number | null; lastAt: number; offeredAt: number | null }
const wasOffered = (r: When, day: Day) => r.offeredAt !== null && r.offeredAt >= day.from;
/** It comes back at any time of the day it's due, but never on the day it was answered or was already brought up. */
export const isDue = (r: When, day: Day) =>
  r.dueAt !== null && !wasOffered(r, day) && (r.dueAt === WISHED || (r.dueAt < day.to && r.lastAt < day.from && day.now - r.lastAt >= LATER_MS));

interface Waiting { slideId: string | null; askings: Asking[]; dueAt: number | null; lastAt: number }
/** At most this many when they come back: a warm-up, never a wall. */
export const MOST_BACK = 3;
/**
 * Which of the due ones to ask, and in what order. What they asked for themselves comes first. Then what they missed counts
 * most, and most of all what they were sure of; one question for each slide. Of those, the one they are most likely to know
 * goes first: people come back more when the start is winnable. `here`: the slide they are looking at. It may show the
 * answer, so its own questions are only asked when there are no others.
 */
export function choose<T extends Waiting>(due: T[], most = MOST_BACK, here: string | null = null): T[] {
  const last = (r: T) => r.askings.at(-1);
  const need = (r: T) => (last(r) && !last(r)!.right ? (last(r)!.sure ? 3 : 2) : isAlone(last(r)!) ? 0 : 1);
  const wished = (r: T) => (r.dueAt === WISHED ? 0 : 1), isHere = (r: T) => (here !== null && r.slideId === here ? 1 : 0);
  const ranked = due.filter((r) => r.askings.length).sort((a, b) => wished(a) - wished(b) || isHere(a) - isHere(b) || need(b) - need(a) || a.dueAt! - b.dueAt!);
  const seen = new Set<string>();
  const picked = ranked.filter((r) => !wished(r) || !r.slideId || (!seen.has(r.slideId) && !!seen.add(r.slideId))).slice(0, most);
  return picked.sort((a, b) => wished(a) - wished(b) || need(a) - need(b) || a.lastAt - b.lastAt);
}

/** What could come today, of `all` the questions in a course: the due ones once a day, and what they asked for themselves at any time. */
export const dueToday = <T extends When>(all: T[], day: Day): T[] => {
  const onlyWished = all.some((r) => wasOffered(r, day));
  return all.filter((r) => isDue(r, day) && (r.dueAt === WISHED || !onlyWished));
};
/** What he brings of it. The course's card counts the same ones (dueIn in ./store.ts), so both say the same number. */
export function todays<T extends Waiting & When>(all: T[], day: Day, { canAsk = () => true, here = null }: { canAsk?: (r: T) => boolean; here?: string | null } = {}): T[] {
  // The first time it's two: a short start that they can win. What they asked for themselves always counts in full.
  const due = dueToday(all, day).filter(canAsk), isFirst = !all.some((r) => r.offeredAt !== null);
  return choose(due, isFirst ? Math.max(MOST_BACK - 1, Math.min(MOST_BACK, due.filter((r) => r.dueAt === WISHED).length)) : MOST_BACK, here);
}
