// The tour's steps and how it moves through them. Pure: what happened goes in, the new state comes out. Each step ends when
// the session shows that the student did the thing, never on a "next" click (docs/design/tour.md).
import { readingMs } from "../lesson/loop";
import type { TourEvent } from "./snapshot";

/**
 * In order. A new step is a new id here, its row in `advance`, its words in lib/copy.ts and its card in
 * components/tour/TourInDeck.tsx. "board" and "return" are the design's "Your board" and "Back to the slide"; its "A brand-new
 * board" is still to come (docs/design/tour.md).
 */
export const STEPS = ["listen", "ask", "board", "make", "return", "game", "map", "import"] as const;
/**
 * The short one, in their own lesson on the slide they're on (./quick.ts): stop him, open the box to ask, open the map, let him go on.
 * Every step is a key or a button, so none of them needs anything made for it.
 */
export const QUICK_STEPS = ["pause", "box", "map", "on"] as const;
/** The steps that happen on a board, or open it. For every other one an open board lies over what the step needs. */
export const isOnBoard = (step: StepId) => step === "board" || step === "make" || step === "return";
/** Where the last step sends them: the import box on My courses (docs/design/tour.md, "The last step"). */
export const IMPORT_PAGE = "/courses#import";
export type StepId = (typeof STEPS)[number] | (typeof QUICK_STEPS)[number];

/**
 * doing: the task is on the card. waiting: they did it, and what it brings is on its way. ready: it's there and needs one more
 * small action (opening the slide that was made). playing: they opened the game and are playing it. done: the green line
 * that names what happened, before the next task.
 */
export type Phase = "doing" | "waiting" | "ready" | "playing" | "done";
const PHASES: Phase[] = ["doing", "waiting", "ready", "playing", "done"];

/** 2: the tour on the heart course, Dec 20. A tour kept from before is dropped. */
const VERSION = 2;

export interface TourState {
  v: typeof VERSION;
  /** quick: the short one. Missing: the tour with a lesson of its own. */
  kind?: "quick";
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
  /** The game made for them during "game". */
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
  | { type: "known"; ids: string[] }
  /** "make": the open board shows these kinds of widget. */
  | { type: "boardHas"; lab: boolean; picture: boolean }
  /** "map": the course map is open. */
  | { type: "mapOpen" }
  /** "box": the box to ask in is open. */
  | { type: "boxOpen" };

export const stepsOf = (t: Pick<TourState, "kind">): readonly StepId[] => (t.kind === "quick" ? QUICK_STEPS : STEPS);

export function startTour(sessionId: string, courseId: string, now: number, kind?: "quick"): TourState {
  return { v: VERSION, ...(kind && { kind }), status: "on", sessionId, courseId, step: stepsOf({ kind })[0], phase: "doing", since: now, failed: false, made: null, course: null, done: [], skipped: [] };
}

const after = (t: TourState, step: StepId): StepId | undefined => stepsOf(t)[stepsOf(t).indexOf(step) + 1];
function enter(t: TourState, step: StepId | undefined, now: number): TourState {
  if (!step) return { ...t, status: "finished", phase: "done", since: now };
  // There is no board to go back from when they skipped opening it.
  if ((step === "return" || step === "make") && t.skipped.includes("board")) return enter({ ...t, skipped: [...t.skipped, step] }, after(t, step), now);
  return { ...t, step, phase: "doing", since: now, failed: false, made: null };
}
const following = (t: TourState) => after(t, t.step);
const phase = (t: TourState, phase: Phase, now: number, changes: Partial<TourState> = {}): TourState => ({ ...t, phase, since: now, failed: false, ...changes });
const finish = (t: TourState, now: number) => phase(t, "done", now, { done: t.done.includes(t.step) ? t.done : [...t.done, t.step] });

/** What happened, applied to the tour. */
export function advance(t: TourState, input: TourInput, now: number): TourState {
  if (t.status !== "on") return t;
  switch (input.type) {
    case "leave": return { ...t, status: "left", since: now };
    case "finish": return { ...t, status: "finished", since: now };
    case "skip": return t.phase === "done" ? enter(t, following(t), now) : enter({ ...t, skipped: [...t.skipped, t.step] }, following(t), now);
    case "continue": return t.phase === "done" ? enter(t, following(t), now) : t;
  }
  if (t.phase === "done") return t;
  switch (t.step) {
    case "listen":
      // He has said one whole step out loud. Steps they only read, in Step mode, don't count.
      return input.type === "said" ? finish(t, now) : t;
    case "ask": {
      // Any way of asking counts: typed, spoken, or him dropped on the slide. Picking one of his own offered questions doesn't.
      if (input.type === "asked" && input.source !== "option") return phase(t, "waiting", now);
      if (t.phase !== "waiting") return t;
      // His answer is on the slide, or it came as a slide of its own.
      if (input.type === "answered" || input.type === "made") return finish(t, now);
      if (input.type === "askFailed") return phase(t, "doing", now, { failed: true });
      return t;
    }
    case "board":
      // They asked him for it, by voice, typing or the card's button. His answer opens it over the deck.
      if (input.type === "asked" && t.phase === "doing") return phase(t, "waiting", now);
      if (input.type === "boardOpened") return finish(t, now);
      if (input.type === "askFailed") return phase(t, "doing", now, { failed: true });
      // He answered without opening it: the task is on the card again.
      if (input.type === "resumed" && t.phase === "waiting") return phase(t, "doing", now);
      return t;
    case "make":
      // The 3D heart is on the board: asked by voice, typed or the card's button. A picture alone moves the card on to "ready".
      if (input.type === "boardHas" && input.lab) return finish(t, now);
      if (input.type === "boardHas" && input.picture && t.phase === "doing") return phase(t, "ready", now);
      // They went back to the slide first: nothing to ask the board for, and nothing to go back from.
      if (input.type === "boardClosed") return enter({ ...t, skipped: [...t.skipped, "make", "return"] }, "game", now);
      return t;
    case "return":
      // The board's "Back to the slide", or his own Return, closed it.
      return input.type === "boardClosed" ? finish(t, now) : t;
    case "game":
      if (input.type === "made" && !t.made) return phase(t, "waiting", now, { made: input.nodeId });
      if (input.type === "ready" && input.nodeId === t.made && t.phase === "waiting") return phase(t, "ready", now, { made: t.made });
      // They may open it before it's finished: it shows as being made, and they play it once it's there.
      if (input.type === "opened" && input.nodeId === t.made) return phase(t, "playing", now, { made: t.made });
      // The session keeps which games were played to the end (LoopState.finished).
      if (input.type === "played" && input.nodeId === t.made) return finish(t, now);
      if (input.type === "askFailed" && t.phase === "doing") return { ...t, failed: true };
      return t;
    case "map":
      return input.type === "mapOpen" ? finish(t, now) : t;
    case "pause":
      return input.type === "paused" ? finish(t, now) : t;
    case "box":
      // Dropping him on something is asking too.
      return input.type === "boxOpen" || input.type === "asked" ? finish(t, now) : t;
    case "on":
      // He's talking again, so there's nothing left to say about it.
      return input.type === "goesOn" ? { ...finish(t, now), status: "finished" } : t;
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
    const isValid = t.v === VERSION && typeof t.sessionId === "string" && typeof t.courseId === "string" && stepsOf(t).includes(t.step as StepId)
      && (t.status === "on" || t.status === "left" || t.status === "finished") && PHASES.includes(t.phase as Phase)
      && Array.isArray(t.done) && Array.isArray(t.skipped) && typeof t.since === "number";
    return isValid ? { failed: false, made: null, course: null, ...t } as TourState : null;
  } catch {
    return null;
  }
}
