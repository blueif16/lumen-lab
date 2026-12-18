// The tour's steps and how it moves through them. Pure: what happened goes in, the new state comes out. Each step ends when
// the session shows that the student did the thing, never on a "next" click (docs/design/tour.md).
import { readingMs } from "../lesson/loop";
import type { Snap, TourEvent } from "./snapshot";

export const STEPS = ["next", "ask", "resume", "drop", "make", "import"] as const;
/** Where the last step sends them: the import box on My courses (docs/design/tour.md, "The last step"). */
export const IMPORT_PAGE = "/courses#import";
export type StepId = (typeof STEPS)[number];

/**
 * doing: the task is on the card. waiting: they did it, and what it brings is on its way. ready: it's there and needs one more
 * small action (opening the slide that was made). done: the green line that names what happened, before the next task.
 */
export type Phase = "doing" | "waiting" | "ready" | "done";

export interface TourState {
  v: 1;
  /** on: running. left: they closed it. finished: they reached the end. */
  status: "on" | "left" | "finished";
  /** The tour belongs to this session. Any other one shows nothing of it. */
  sessionId: string;
  /** The sample course it runs in. */
  courseId: string;
  step: StepId;
  phase: Phase;
  /** When this step or phase began, so the card can add a hint when nothing happens. */
  since: number;
  /** A question sent during this step didn't come back. */
  failed: boolean;
  /** The slide made for them during "make". */
  made: string | null;
  /** "import": the course they're adding slides to, and how many it had when they came. */
  course: { id: string; slides: number } | null;
  /** "import": the courses that already existed when they set off, so a new one can be told apart. Missing until known. */
  known?: string[];
  done: StepId[];
  skipped: StepId[];
}

export type TourInput =
  | TourEvent
  /** The green line has been up long enough. */
  | { type: "continue" }
  | { type: "skip" }
  | { type: "leave" }
  /** Ends it where they are, without their own slides. */
  | { type: "finish" }
  /** "import": a course page that isn't the sample is open, with this many slides on it. */
  | { type: "course"; id: string; slides: number }
  /** "import": that course has this many slides now. */
  | { type: "slides"; id: string; slides: number }
  /** "import": the courses that exist as they set off for their own slides. */
  | { type: "known"; ids: string[] };

export function startTour(sessionId: string, courseId: string, now: number): TourState {
  return { v: 1, status: "on", sessionId, courseId, step: "next", phase: "doing", since: now, failed: false, made: null, course: null, done: [], skipped: [] };
}

/** A step can be left out when what it needs isn't there: Resume needs an answer on screen. */
function isPossible(step: StepId, snap: Snap | undefined): boolean {
  return step !== "resume" || !snap || snap.aside;
}

function enter(t: TourState, step: StepId | undefined, now: number, snap: Snap | undefined): TourState {
  if (!step) return { ...t, status: "finished", phase: "done", since: now };
  const fresh = { ...t, step, phase: "doing" as const, since: now, failed: false, made: null };
  // Done already: they pressed Resume while the line about their answer was still up.
  if (t.done.includes(step)) return enter(fresh, STEPS[STEPS.indexOf(step) + 1], now, snap);
  if (isPossible(step, snap)) return fresh;
  return enter({ ...fresh, skipped: [...fresh.skipped, step] }, STEPS[STEPS.indexOf(step) + 1], now, snap);
}
const following = (t: TourState) => STEPS[STEPS.indexOf(t.step) + 1];
const phase = (t: TourState, phase: Phase, now: number, changes: Partial<TourState> = {}): TourState => ({ ...t, phase, since: now, failed: false, ...changes });
const finish = (t: TourState, now: number) => phase(t, "done", now, { done: t.done.includes(t.step) ? t.done : [...t.done, t.step] });

/** What happened, applied to the tour. `snap`: how the session stands now, when there is one (in the deck). */
export function advance(t: TourState, input: TourInput, now: number, snap?: Snap): TourState {
  if (t.status !== "on") return t;
  switch (input.type) {
    case "leave": return { ...t, status: "left", since: now };
    case "finish": return { ...t, status: "finished", since: now };
    case "skip": return t.phase === "done" ? enter(t, following(t), now, snap) : enter({ ...t, skipped: [...t.skipped, t.step] }, following(t), now, snap);
    case "continue": return t.phase === "done" ? enter(t, following(t), now, snap) : t;
  }
  if (t.phase === "done") {
    // Resume before its task came up still counts as doing it.
    if (input.type === "resumed" && following(t) === "resume" && !t.done.includes("resume")) return { ...t, done: [...t.done, "resume"] };
    return t;
  }
  switch (t.step) {
    case "next":
      return input.type === "forward" ? finish(t, now) : t;
    case "ask":
    case "drop": {
      // Their own words count, typed or spoken (a preset button in the ask box too). His offered questions and a drop are something else.
      const isTheirs = input.type === "asked" && (t.step === "drop" ? input.source === "drop" : input.source !== "drop" && input.source !== "option");
      if (isTheirs) return phase(t, "waiting", now);
      if (t.phase !== "waiting") return t;
      // His answer is on the slide, or it came as a slide of its own.
      if (input.type === "answered" || input.type === "made") return finish(t, now);
      if (input.type === "askFailed") return phase(t, "doing", now, { failed: true });
      return t;
    }
    case "resume":
      return input.type === "resumed" ? finish(t, now) : t;
    case "make":
      if (input.type === "made" && !t.made) return phase(t, "waiting", now, { made: input.nodeId });
      if (input.type === "ready" && input.nodeId === t.made) return phase(t, "ready", now, { made: t.made });
      // They may open it before it's finished: it shows as being made, and that is the real thing too.
      if (input.type === "opened" && input.nodeId === t.made) return finish(t, now);
      if (input.type === "askFailed" && t.phase === "doing") return { ...t, failed: true };
      return t;
    case "import":
      if (input.type === "known") return t.known ? t : { ...t, known: input.ids };
      // The import box sends the files before the course page opens, so a course made since they set off may arrive with its slides.
      if (input.type === "course" && input.id !== t.courseId && t.known && !t.known.includes(input.id) && input.slides > 0) return finish(t, now);
      if (input.type === "course" && input.id !== t.courseId && t.course?.id !== input.id) return phase(t, "waiting", now, { course: { id: input.id, slides: input.slides } });
      if (input.type === "slides" && t.course?.id === input.id && input.slides > t.course.slides) return finish(t, now);
      return t;
  }
}

/** How long the green line stays before the next task: as long as one of his own steps would. */
export const gateMs = (line: string) => readingMs(line);

/** After this long without the step being done, the card adds a more concrete hint. */
export const HINT_MS = 25_000;
export const needsHint = (t: TourState, now: number) => t.phase === "doing" && now - t.since >= HINT_MS;

/** Where the card shows: in the deck of the tour's session, or on the other pages (the home page, a course page). */
export function shownIn(t: TourState | null, where: "deck" | "pages", sessionId?: string): boolean {
  if (!t || t.status !== "on") return false;
  if (where === "deck") return t.sessionId === sessionId && (t.step !== "import" || t.phase === "doing");
  return true;
}

/** Read back from storage. Anything that isn't a tour of this version counts as none. */
export function parseTour(raw: string | null): TourState | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as Partial<TourState>;
    const isValid = t.v === 1 && typeof t.sessionId === "string" && typeof t.courseId === "string" && STEPS.includes(t.step as StepId)
      && (t.status === "on" || t.status === "left" || t.status === "finished") && ["doing", "waiting", "ready", "done"].includes(t.phase as string)
      && Array.isArray(t.done) && Array.isArray(t.skipped) && typeof t.since === "number";
    return isValid ? { failed: false, made: null, course: null, ...t } as TourState : null;
  } catch {
    return null;
  }
}
