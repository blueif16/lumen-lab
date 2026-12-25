// Where somebody is in a course, and the one thing that comes next. The card on /courses and the course's own page both say it
// from here, so they never tell two stories. Pure, for the server and the browser.
import { copy } from "@/lib/copy";
import type { CourseProgress } from "@/lib/progress";
import type { CourseMap, Unit } from "@/lib/roadmap/types";
import type { SlideStatus } from "@/lib/types";
import { failedLine, words, type Failure } from "./words";

type Slides = { id: string; status: SlideStatus }[];
type Studied = Pick<CourseProgress, "done" | "started" | "at">;

export interface CourseNow {
  /** null: made from their own slides, without a course map. */
  map: CourseMap | null;
  why: Failure | null;
  /** The course's slides, in order. */
  slides: Slides;
  /** Its slides are being read, or the course is being put together from them. */
  reading: boolean;
  progress: CourseProgress;
  /** Questions from an earlier day that wait today. */
  due: number;
}

/* ---------- a course of units ---------- */

/** made: its slides are there, and nobody has opened one. done: they have finished every slide that could be read. */
export type UnitState = "planned" | "failed" | "making" | "made" | "started" | "done";

/** How a unit shows on the thin line of the course, where a full piece means that they have finished it. */
export const LINE = { done: "done", started: "started", making: "making", made: "todo", planned: "todo", failed: "todo" } as const satisfies Record<UnitState, string>;

const readIn = (slides: Slides) => new Set(slides.filter((s) => s.status === "ready").map((s) => s.id));
/** A unit's slides that can be finished: one that couldn't be read can't. */
export const slidesOf = (unit: Pick<Unit, "slideIds">, slides: Slides) => {
  const read = readIn(slides);
  return unit.slideIds.filter((id) => read.has(id));
};

export function unitState(unit: Pick<Unit, "status" | "slideIds">, slides: Slides, { done, started }: Studied): UnitState {
  if (unit.status !== "ready") return unit.status;
  const own = slidesOf(unit, slides);
  if (own.length && own.every((id) => done.includes(id))) return "done";
  return own.some((id) => done.includes(id) || started.includes(id)) ? "started" : "made";
}

/** new: made and never opened. in: the unit they are in the middle of. make: it can be made now. end: every unit is finished. */
export type Step =
  | { is: "new" | "unmade" | "making" | "make"; n: number }
  | { is: "in"; n: number; done: number; total: number }
  | { is: "opens"; n: number; at: number }
  | { is: "end"; units: number };

export interface Where {
  next: Step;
  /** The unit they are in the middle of. */
  open: number | null;
  /** The last unit they have finished. */
  last: number | null;
}

/** For a course that is planned. */
export function stepIn(map: CourseMap, slides: Slides, progress: Studied, now: number): Where {
  const states = map.units.map((u) => ({ u, state: unitState(u, slides, progress), ids: slidesOf(u, slides) }));
  const last = states.findLast((s) => s.state === "done")?.u.n ?? null;
  // Where they stopped comes before anything they left behind.
  const begun = states.filter((s) => s.state === "started");
  const open = begun.find((s) => s.ids.includes(progress.at?.slideId ?? "")) ?? begun[0];
  const next = ((): Step => {
    const isNew = states.find((s) => s.state === "made");
    if (isNew) return { is: "new", n: isNew.u.n };
    // The first unit they can't study yet.
    const ahead = map.units.find((u) => u.status !== "ready");
    if (ahead?.status === "failed") return { is: "unmade", n: ahead.n };
    if (ahead?.status === "making") return { is: "making", n: ahead.n };
    if (open) return { is: "in", n: open.u.n, done: open.ids.filter((id) => progress.done.includes(id)).length, total: open.ids.length };
    if (!ahead) return { is: "end", units: map.units.length };
    return ahead.opensAt !== null && ahead.opensAt > now ? { is: "opens", n: ahead.n, at: ahead.opensAt } : { is: "make", n: ahead.n };
  })();
  return { next, open: open?.u.n ?? null, last };
}

export function stepLine(next: Step, now: number): string {
  const { card } = words;
  switch (next.is) {
    case "new": return card.unitReady(next.n);
    case "unmade": return words.unmade(next.n);
    case "making": return card.making(next.n);
    case "in": return card.inUnit(next.n, next.done, next.total);
    case "make": return card.canMake(next.n);
    case "opens": return card.opens(next.n, copy.maps.wait(next.at - now));
    case "end": return card.allUnits(next.units);
  }
}

/** Unit `n` isn't there and isn't being made, as far as the map says. */
export const isToMake = (map: CourseMap | null, n: number) => !["making", "ready"].includes(map?.units.find((u) => u.n === n)?.status ?? "");

/** The one button at the top of the course's page. `unit` null: the lesson opens where they stopped, and he asks what is due. */
export type Main = { does: "study"; unit: number | null; label: string } | { does: "make"; unit: number; label: string };

/** null: there is nothing to do but wait. */
export function mainOf({ next, open, last }: Where, due: number): Main | null {
  const say = copy.course;
  const study = (unit: number | null, label: string): Main => ({ does: "study", unit, label });
  switch (next.is) {
    case "new": return study(next.n, say.study(next.n));
    case "make": return { does: "make", unit: next.n, label: say.make(next.n) };
    case "unmade": return { does: "make", unit: next.n, label: say.tryAgain };
    // In the middle of one, or the next one isn't there yet, or there is none.
    default: return open !== null || due ? study(open, say.keepStudying) : last !== null ? study(last, say.studyAgain(last)) : null;
  }
}

/* ---------- the line on the card ---------- */

export function lineOf(c: CourseNow, now = Date.now()): string {
  const line = c.map ? mapLine(c.map, c, now) : slidesLine(c);
  return line.studied ? withDue(line.text, c.due) : line.text;
}

/** With the questions from an earlier day that wait. */
export const withDue = (line: string, due: number) => (due ? words.card.also(line, words.card.due(due)) : line);

/** `studied`: there's a lesson to go back to, so a question from the last one can be asked. */
interface Line { text: string; studied: boolean }

function slidesLine({ slides, reading, progress }: CourseNow): Line {
  const { card } = words;
  const say = (text: string): Line => ({ text, studied: progress.lastAt !== null || progress.done.length > 0 });
  const ready = readIn(slides).size, settled = slides.filter((s) => s.status === "ready" || s.status === "failed").length;
  if (reading || settled < slides.length) return say(card.reading(ready, slides.length));
  if (!slides.length) return say(card.empty);
  if (!ready) return say(card.noneRead);
  const done = progress.done.length;
  return say(done >= ready ? card.allSlides : done ? copy.collection.progress(done, ready) : copy.explore.slides(ready));
}

function mapLine(map: CourseMap, { why, slides, progress }: CourseNow, now: number): Line {
  if (map.status === "planning") return { text: words.card.planning, studied: false };
  if (map.status === "failed") return { text: failedLine(why), studied: false };
  const { next } = stepIn(map, slides, progress, now);
  if (next.is === "unmade") return { text: words.card.unitFailed(next.n), studied: false };
  return { text: stepLine(next, now), studied: next.is !== "making" || map.units.some((u) => u.status === "ready") };
}
