// The rules of the teaching loop: where the student stands, what "next" and "back" do, and what happens when a lesson comes
// late, in pieces, broken or changed. docs/TEACHING.md is the specification. Nothing here knows about React, timers or the
// network: the store says what happened, and reads off what to do next.
import { nextId, parentId, pathTo, prevId } from "../client/tree";
import { isGame } from "../formats";
import { hadHelp, type Shown } from "../recall/helped";
import { LATER_MS } from "../recall/schedule";
import { isOpening, isRecall, type RecallStream, type RecallWhy } from "../recall/types";
import { sentenceStart } from "./timing";
import type { BoardLayout } from "../board/types";
import type {
  FrameTarget, Lesson, LessonPlace, LessonStep, Move, Play, StepAct, TrailEvent, TrailRequest, TreeNode,
} from "../types";

/** With no next step after this long, the companion stops thinking. */
export const LATE_MS = 6000;
/** Someone who has been on a slide this long isn't just passing by, so a lesson is worth writing. */
export const STAYED_MS = 1500;
/** After this many steps that came by themselves, the next one waits for the student. */
const MAX_AUTO = 2;
/** In Play, at the end of an answer: this long before he goes back to the lesson by himself. Any move of theirs stops it. */
export const COUNTDOWN_MS = 3000;

/* ---------- state ---------- */

/**
 * What the student is waiting for.
 * start: they came here in the loop, so the lesson begins as soon as it's there.
 * auto:  a step's time was up before the next one had arrived.
 * show:  the answer to their question, as new steps in this lesson.
 * go:    he took them here to show them something. Like start, but the lesson they came from stays the one to go back to.
 * press: they pressed "next" and there was nothing to go on to yet. Only this one can lead to another slide.
 */
export type Wants = "start" | "auto" | "show" | "go" | "press";

/** stepId: null when the lesson hadn't begun there. over: they were through with that slide, so what comes after it is where the lesson goes on. */
export interface Home { nodeId: string; stepId: string | null; over?: true }

/**
 * A board he opened with a step's act `board` (docs/design/board.md, "Opening and closing"). While it's open the lesson
 * waits at the sentence it was on: no voice, no clock. Closing it goes back there.
 */
export interface OpenBoard {
  boardId: string; layout: BoardLayout; topic: string; nodeId: string; lessonId: string; stepId: string; say: string;
  /** They've been at this step before, so they come back to the board: it's there as they left it, and nothing is asked of him. */
  again: boolean;
}

/**
 * Questions that come back (lib/recall). asking: the server is looking whether there are any. `holds`: the lesson waits for
 * that, because they've been here before; in a new session it begins as soon as it's there. offered: they're here, and he has
 * said so; nothing begins before the student wants it. going: they're the stream beside the lesson now, or wait behind an
 * answer about one of them.
 */
export type Recalling = { phase: "asking"; why: RecallWhy; holds: boolean } | (RecallStream & { phase: "offered" | "going" });

/** A step the server has taken out of the lesson because the answer `aside` says it. `after`: the step before it. */
export interface Spared { step: LessonStep; after: string; aside: string }

export interface LoopState {
  /** The student's switch. Without it only answers are played. */
  teaching: boolean;
  nodeId: string | null;
  /** Each slide's own lesson, as the server has it. `stepsAt` gives the order on the page. */
  lessons: Record<string, Lesson>;
  /** What came of the student's questions on each slide, oldest first. */
  asides: Record<string, Lesson[]>;
  /**
   * Steps that an answer has made needless and whose answer they haven't heard to its end. The server has taken them out as
   * soon as that answer was written. Here they stay in the lesson until its last step is shown, so leaving it early costs nothing.
   */
  spared: Record<string, Spared[]>;
  /** Asides that are over: the student asked something else, or went back to the lesson. Steps they hadn't seen don't come any more. */
  closed: string[];
  /** The last question about this slide is on its way, and nothing of the answer is here yet. Nothing starts by itself until then. */
  asking: boolean;
  /** Where the lesson stood when they left it: for an answer, or for another slide. null while they're in it. */
  home: Home | null;
  /** For each slide, the steps they've been shown, in the order they first came up. */
  seen: Record<string, string[]>;
  places: Record<string, LessonPlace>;
  /** What can be pointed at on each slide, as its frame last said. */
  targets: Record<string, FrameTarget[]>;
  /** What the lessons were written from: every list that went to the server, so a step's thing is known by its place too. */
  told: Record<string, FrameTarget[]>;
  /** One of this slide's steps is showing. false: nothing has begun here on this visit. */
  playing: boolean;
  wants: Wants | null;
  /** What their tap on a "click" step came to, or the answer they picked. */
  reply: "right" | "wrong" | null;
  /** The answer they picked last, on a step with the act "choose". */
  picked: number | null;
  /** How many steps in a row have come by themselves. Counted as it happens, because a script can change on the way. */
  row: number;
  /** The student did something of their own during this step, or went back to it. It no longer goes on by itself. */
  paused: boolean;
  /** They've begun to use the slide's own controls during this step, so the companion makes room. */
  handsOn: boolean;
  /** Something of the student's lies over the slide: the question box, a card, the pen. Nothing moves under it. */
  boxed: boolean;
  /** They had stopped him themselves before that. Then he stays stopped when it's put away. */
  held: boolean;
  /** Nobody is looking: the tab is hidden. */
  away: boolean;
  /** They've been on this slide for STAYED_MS. */
  stayed: boolean;
  /** The next step didn't come in time, so "next" doesn't wait for it any more. */
  late: boolean;
  /** Quizzes and games that are over. */
  finished: string[];
  /** Slides whose lesson isn't up to date here, because a change got lost or it had failed before. */
  behind: Record<string, number>;
  /** The session was opened again. The companion offers to go on. */
  resumes: boolean;
  /** They're through, and there is nothing after this. No step shows any more. */
  ended: boolean;
  /** Moves the server doesn't have yet, oldest first. */
  outbox: TrailRequest[];
  /**
   * Play: he says every step out loud and goes on by himself when he has said it, and from the end of a slide to the next one.
   * Step: the student moves him on, as before. docs/TEACHING.md, "Play mode".
   */
  play: boolean;
  /** In Play, how long he waits after a step before the next one. */
  gap: number;
  /** How far he got in saying each line on this visit (lineKey): the word where he was stopped, or all of it. */
  voiced: Record<string, number | "done">;
  /** Steps whose question they got right ("<slide> <step>"). Coming back to one in Play, he doesn't wait for it again. */
  solved: string[];
  /** The board that is open, if one is. */
  board: OpenBoard | null;
  /** The questions that come back, while there are any. */
  recall: Recalling | null;
  /** Every step he has shown on each slide, each time it came up, for as long as it says something about an answer (lib/recall/helped.ts). */
  cameUp: Record<string, Shown[]>;
  /** Their first answer to each question today ("<slide> <step>"), and whether they had help with it before that. */
  firsts: Record<string, { right: boolean; helped: boolean; at: number }>;
  /** What they picked last at each question (stepKey), for the chat, where it can be read again. */
  chosen: Record<string, number>;
  /** Slides where they got something wrong that the next slide's lesson hasn't heard of yet: it was written before. */
  untold: string[];
  /** Lessons for slides that have been corrected since. The server may still be writing one of them, and nobody hears it. */
  withdrawn: string[];
}

export const initialLoop: LoopState = {
  teaching: true, nodeId: null, lessons: {}, asides: {}, spared: {}, closed: [], asking: false, home: null, seen: {}, places: {}, targets: {}, told: {},
  playing: false, wants: null, reply: null, picked: null, row: 0, paused: false, handsOn: false,
  boxed: false, held: false, away: false, stayed: false, late: false, finished: [], behind: {}, resumes: false, ended: false, outbox: [],
  play: false, gap: 1500, voiced: {}, solved: [], board: null, recall: null, cameUp: {}, firsts: {}, chosen: {}, untold: [], withdrawn: [],
};

/**
 * They opened this slide on purpose, and nobody has been on it ("Study unit 2"): the lesson begins here, and there is nothing
 * to go on with. `pressed`: with something they have just pressed, so in Play he may talk. `due`: questions from an earlier day
 * may be waiting, and those come first.
 */
export interface Begins { pressed: boolean; due: boolean }

/** Kept in the browser: the moves the server doesn't have yet, and what it doesn't say. Memory from before has only the first two. */
export type LoopMemory = Pick<LoopState, "seen" | "outbox"> & Partial<Pick<LoopState, "told" | "home" | "closed" | "recall" | "spared" | "cameUp" | "firsts" | "chosen">>;
export function memoryOf({ seen, outbox, told, home, closed, recall, spared, cameUp, firsts, chosen, lessons, asides }: LoopState): LoopMemory {
  // Only what the steps refer to, and whatever could be taken for it.
  const needed = Object.entries(told).map(([id, list]) => {
    const steps = [lessons[id], ...(asides[id] ?? [])].flatMap((l) => l?.steps ?? []);
    const texts = new Set(steps.flatMap((s) => s.anchors.map((a) => plain(a.text))));
    return [id, list.filter((t) => texts.has(plain(t.text)))];
  });
  // Ones they haven't begun are looked for again: the server has the same ones as long as nobody has answered them.
  return { seen, outbox, home, closed, spared, cameUp, firsts, chosen, ...(recall?.phase === "going" && { recall }), told: Object.fromEntries(needed) };
}

export type LoopAction =
  /* the student */
  | { type: "next" }
  | { type: "back" }
  /** On the slide, during a step that asks for a tap. */
  | { type: "tap"; n: number | null }
  /** An answer, on a step with the act "choose". */
  | { type: "choose"; option: number }
  /** Back to the lesson, at the step where they left it. With teaching off: the answer is put away. */
  | { type: "resume" }
  /** See LoopState. */
  | { type: "asking"; on: boolean }
  /** They took this question back, because the sentence went on. */
  | { type: "forget"; eventId: string }
  /** Straight to a slide. teach: begin at once, as with a slide that was made for them. */
  | { type: "goto"; nodeId: string; teach: boolean }
  | { type: "teaching"; on: boolean }
  /** They turned to something else: one of the slide's own controls, or the chat. */
  | { type: "touched"; onSlide: boolean }
  | { type: "play"; nodeId: string; play: Play }
  /* around them */
  | { type: "opened"; nodeId: string | null; teaching: boolean; lessons: Lesson[]; places: LessonPlace[]; memory: LoopMemory | null; fresh: boolean; begins?: Begins | null }
  | { type: "boxed"; on: boolean }
  | { type: "away"; on: boolean }
  /** The time of this step is up. */
  | { type: "time"; stepId: string }
  /** The slides have changed: one that was being made is there now. */
  | { type: "slides" }
  | { type: "stayed"; nodeId: string }
  | { type: "late"; nodeId: string }
  | { type: "targets"; nodeId: string; targets: FrameTarget[] }
  /** This list is on its way to the server, and steps will be written from it. */
  | { type: "told"; nodeId: string; targets: FrameTarget[] }
  /* lessons */
  /** A whole lesson, or one that has just been started. passed: they've asked something else since, so this answer is only there to read. */
  | { type: "lesson"; lesson: Lesson; passed?: boolean }
  | { type: "step"; lessonId: string; step: LessonStep; passed?: boolean }
  /** lessonId: only for an aside. say: what he says in place of the slide's own lesson, when that couldn't be written. */
  | { type: "lessonFailed"; nodeId: string; lessonId?: string; say?: string }
  /** What kept lessons from being written is over: those he said something in place of are asked for again. */
  | { type: "again" }
  /** The connection broke for good. What came through can still be used. */
  | { type: "lessonLost"; nodeId: string }
  | { type: "changed"; lesson: Lesson; after: string }
  /** Something on this slide was false, and it has been corrected or taken away. was: the lessons that were written for the false one. */
  | { type: "redrawn"; nodeId: string; was: string[] }
  /** The server has the first `count` entries of the outbox. */
  | { type: "sent"; count: number }
  /* play */
  /** Play or Step, and the pause between steps in Play. start: he begins now, because the student asked for it. */
  | { type: "pace"; play: boolean; gap: number; start?: boolean }
  /** In Play: they pause him, or let him go on. */
  | { type: "hold"; on: boolean }
  /** How far his voice got in a line: the word where it stopped, or all of it. */
  | { type: "voiced"; key: string; word: number | "done" }
  /* boards: a step with the act "board" opens one when it's shown */
  /** The board goes back to the slide: his `return`, or the button. The lesson goes on where it stopped. */
  | { type: "boardClosed" }
  /** They open the board of an earlier answer again, from its card. The lesson waits meanwhile, as under any board. */
  | { type: "openBoard"; nodeId: string; stepId: string }
  /* questions that come back */
  /** The page is open, so it's the moment to see whether any are due. Until that's known, nothing new begins. */
  | { type: "look" }
  /** The missed ones, once more: they asked for them at the end of the course. */
  | { type: "askAgain" }
  /** What the server had. null: nothing. */
  | { type: "recall"; stream: RecallStream | null }
  /** Not now: on with the lesson. They come back another day. */
  | { type: "skipRecall" }
  /** The next lesson has heard what went wrong on this slide. */
  | { type: "heard"; nodeId: string };

export interface LoopContext {
  /** As the student sees them: a slide still in its render check is pending. */
  nodes: TreeNode[];
  now: number;
}

/* ---------- steps ---------- */

/** The same content gives the same string, whatever order its fields came in. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join()}]`;
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null";
  return `{${Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join()}}`;
}
export const isSameStep = (a: LessonStep, b: LessonStep | undefined) => !!b && stable(a) === stable(b);

/**
 * The steps in the order the student gets them: the ones they've seen, as they saw them, then the ones to come. New steps
 * from a question go first among those, also when the student had already moved on by the time they arrived.
 */
export function stepsOf(lesson: Lesson | undefined, seen: string[] = []): LessonStep[] {
  if (!lesson) return [];
  const been = seen.flatMap((id) => lesson.steps.find((s) => s.id === id) ?? []);
  // What was put in front of it belongs at its beginning, and nowhere once it has begun.
  const rest = lesson.steps.filter((s) => !been.includes(s) && !(been.length && isOpening(s.id)));
  return [...been, ...rest.filter((s) => s.detour), ...rest.filter((s) => !s.detour)];
}
/** The answer that is being given on this slide, or was last. There is at most one, and it begins with its first step. */
export const openAside = (s: LoopState, nodeId: string): Lesson | null =>
  s.asides[nodeId]?.find((l) => l.steps.length > 0 && !s.closed.includes(l.id)) ?? null;
/**
 * Everything on this slide in the order the student gets it: what they've seen, then the rest of the open aside, then the rest
 * of the lesson. With teaching off there are only the answers.
 */
export function stepsAt(s: LoopState, nodeId: string): LessonStep[] {
  const own = s.teaching ? s.lessons[nodeId] : undefined;
  const seen = s.seen[nodeId] ?? [];
  const asides = s.asides[nodeId] ?? [];
  if (!asides.length) return stepsOf(own, seen);
  const all = [...(own?.steps ?? []), ...asides.flatMap((l) => l.steps)];
  const been = seen.flatMap((id) => all.find((x) => x.id === id) ?? []);
  const rest = (l: Lesson | null | undefined) => stepsOf(l ?? undefined, seen).filter((x) => !seen.includes(x.id));
  return [...been, ...rest(openAside(s, nodeId)), ...rest(own)];
}
/** The stream a step belongs to. */
export const streamOf = (s: LoopState, nodeId: string, stepId: string): Lesson | null =>
  [s.lessons[nodeId], ...(s.asides[nodeId] ?? [])].find((l) => l?.steps.some((x) => x.id === stepId)) ?? null;
/** The steps of every lesson are called s1, s2 and so on, so a step is known by its lesson too. */
export const stepKey = (s: LoopState, nodeId: string, stepId: string) => `${streamOf(s, nodeId, stepId)?.id} ${stepId}`;
/** They've seen something of this answer. */
const hasBegun = (s: LoopState, aside: Lesson) => aside.steps.some((x) => s.seen[aside.nodeId]?.includes(x.id));
/** The first step of an answer that they haven't seen anything of yet. */
function newAnswer(s: LoopState, nodeId: string): LessonStep | null {
  const aside = openAside(s, nodeId);
  return aside && !hasBegun(s, aside) ? aside.steps[0] : null;
}

/**
 * A stream that is only on this page: what he says when a lesson or an answer couldn't be written. The server has no such
 * steps, so nothing about them goes there (emit).
 */
export const isLocal = (lessonId: string) => lessonId === "" || lessonId.startsWith("here:");
/** He has explained something in this course, today or on an earlier visit, and it's there to go back to. */
export const hasExplained = (s: LoopState): boolean =>
  Object.values(s.cameUp).some((steps) => steps.length > 0) || Object.values(s.places).some((p) => !isLocal(p.lessonId));
/** A step of such a stream: he only says something, and maybe offers something. */
export const localStep = (id: string, say: string, act?: StepAct): LessonStep =>
  ({ id, detour: false, say, move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, anchors: [], ...(act && { act }) });

/** No more steps are on their way. */
const isOver = (lesson: Lesson) => lesson.status !== "writing";

/** The step that is being shown, or null when there is none. Then `standing` says why. */
export function currentStep(s: LoopState): LessonStep | null {
  const place = s.nodeId ? s.places[s.nodeId] : undefined;
  if (!s.playing || !place) return null;
  const stream = streamOf(s, place.nodeId, place.stepId);
  return (s.teaching || stream?.aside) ? stream?.steps.find((x) => x.id === place.stepId) ?? null : null;
}
/** → and ← go from step to step: he teaches, or he's giving an answer. Otherwise they change the slide. */
export const isLeading = (s: LoopState): boolean => s.teaching || !!currentStep(s);

/** They're on an answer, and the rest of it is still being written. */
function isGrowing(s: LoopState): boolean {
  const aside = s.nodeId ? openAside(s, s.nodeId) : null;
  const step = currentStep(s);
  return !!aside && !isOver(aside) && !s.late && !!step && aside.steps.includes(step);
}

/** They're through with this slide and still at its end. `done` alone also holds while they look at it once more. */
function isAtEnd(s: LoopState, nodeId: string): boolean {
  const place = s.places[nodeId];
  return !!place?.done && stepsAt(s, nodeId).at(-1)?.id === place.stepId;
}

/**
 * What it begins with on this slide: an answer they haven't seen yet, or else their place, or the lesson from the top when they
 * had finished it.
 */
function opening(s: LoopState): { step: LessonStep; by?: "asked" | "resume" } | null {
  const nodeId = s.nodeId!;
  const place = s.places[nodeId];
  const at = stepsAt(s, nodeId).find((x) => x.id === place?.stepId);
  const answer = newAnswer(s, nodeId);
  if (answer) return { step: answer, by: "asked" };
  if (at && !isAtEnd(s, nodeId) && (s.teaching || openAside(s, nodeId)?.steps.includes(at))) return { step: at, by: "resume" };
  const first = s.teaching && stepsOf(s.lessons[nodeId], s.seen[nodeId])[0];
  return first ? { step: first } : null;
}

/** The step after the one that is being shown, or the one it begins with. */
export function upcoming(s: LoopState): LessonStep | null {
  if (!s.nodeId) return null;
  const now = currentStep(s);
  if (!now) return opening(s)?.step ?? null;
  const steps = stepsAt(s, s.nodeId);
  const next = steps[steps.indexOf(now) + 1] ?? null;
  // The lesson doesn't go on before the answer is complete.
  return next && isGrowing(s) && !openAside(s, s.nodeId)!.steps.includes(next) ? null : next;
}

/** The questions that came back and that they haven't had yet, while that stream is going. */
function recallLeft(s: LoopState): LessonStep[] {
  const r = s.recall;
  return r?.phase === "going" && r.lesson.nodeId === s.nodeId ? r.lesson.steps.filter((x) => !s.seen[r.lesson.nodeId]?.includes(x.id)) : [];
}
/**
 * Where those questions go on after an answer from him: at the one they asked him about, when they haven't answered it yet, as
 * in a lesson. Otherwise at the first one they haven't had.
 */
function recallNext(s: LoopState): LessonStep | null {
  const r = s.recall;
  if (r?.phase !== "going" || r.lesson.nodeId !== s.nodeId) return null;
  const last = s.seen[s.nodeId]?.findLast((id) => r.lesson.steps.some((x) => x.id === id));
  const open = r.lesson.steps.find((x) => x.id === last && !s.firsts[solvedKey(r.lesson.nodeId, x.id)]);
  return open ?? recallLeft(s)[0] ?? null;
}
/**
 * "Next" leads back from here: they've had the last question that came back, or the answer about one of them is over and there
 * are more. Any other answer at its end goes on with the lesson.
 */
export function goesBack(s: LoopState): boolean {
  const step = currentStep(s);
  const stream = step && streamOf(s, s.nodeId!, step.id);
  if (!stream?.aside || s.recall?.phase !== "going" || isGrowing(s)) return false;
  const next = upcoming(s);
  return !(next && stream.steps.includes(next)) && (stream.id === s.recall.lesson.id || !!recallNext(s));
}
/** At the end of the course the missed ones can be asked once more. Some that were left in the middle on another slide don't stand in the way. */
export const canAskAgain = (s: LoopState): boolean => !s.recall || (s.recall.phase === "going" && s.recall.lesson.nodeId !== s.nodeId);
/** The slide the question he's asking comes from, when it's one that came back from another slide. */
export function askedBefore(s: LoopState): { order: number; title: string } | null {
  const step = currentStep(s);
  return (step && s.recall && s.recall.phase !== "asking" && s.recall.about[step.id]) || null;
}
/**
 * At the last step of a slide's lesson: how the questions there that can come back went on this visit. open: the first answer
 * was wrong, or came after help. null: nothing was asked, or they aren't there.
 */
export function slideEnd(s: LoopState): { open: number; alone: number } | null {
  const step = currentStep(s);
  const own = s.nodeId ? s.lessons[s.nodeId] : undefined;
  if (!step || !own || !isOver(own) || own.steps.length < 2 || own.steps.at(-1) !== step || step.check || step.act?.type === "choose") return null;
  const firsts = own.steps.flatMap((x) => (x.act?.type === "choose" && s.firsts[solvedKey(own.nodeId, x.id)]) || []);
  const alone = firsts.filter((f) => f.right && !f.helped).length;
  return firsts.length ? { open: firsts.length - alone, alone } : null;
}

/** No night lies between then and now. */
const isToday = ({ at }: { at: number }, c: LoopContext) => c.now - at < LATER_MS;
const isReady = (c: LoopContext, id: string | null) => c.nodes.find((n) => n.id === id)?.status === "ready";

/** The next step may still come. */
function isBeingWritten(s: LoopState, c: LoopContext): boolean {
  if (!s.nodeId || !isReady(c, s.nodeId)) return false;
  const lesson = s.lessons[s.nodeId];
  return isGrowing(s) || (s.teaching && (!lesson || !isOver(lesson)));
}
/** And it's worth waiting for: it isn't late yet. */
const isComing = (s: LoopState, c: LoopContext): boolean => !s.late && isBeingWritten(s, c);
/** While nothing shows, there is nothing else to look at than that he's thinking, so he goes on with that however late it gets. */
const isAwaited = (s: LoopState, c: LoopContext): boolean => (currentStep(s) ? isComing(s, c) : isBeingWritten(s, c));

/** Where the student stands. There is always a step, or one clear reason why not. */
export type Standing =
  | "step"
  /** The slide itself isn't there yet, or didn't work out. */
  | "noSlide"
  /** The next step is being written. */
  | "thinking"
  /** They came here on their own. A press starts the lesson, or goes on with it. */
  | "waiting"
  /** There is no lesson here, so "next" goes on to the next slide. */
  | "noLesson"
  | "off";
export function standing(s: LoopState, c: LoopContext): Standing {
  if (!s.nodeId || !(isLeading(s) || s.asking)) return "off";
  if (!isReady(c, s.nodeId)) return "noSlide";
  if (s.asking || (s.wants && isAwaited(s, c) && !upcoming(s))) return "thinking";
  if (currentStep(s)) return "step";
  return stepsAt(s, s.nodeId).length || isComing(s, c) ? "waiting" : "noLesson";
}

/** Where "back" leads: to a step on this slide, or to the slide before. null on the very first step. */
function stepBefore(s: LoopState, c: LoopContext): LessonStep | { nodeId: string } | null {
  if (!s.nodeId || !isLeading(s)) return null;
  const steps = stepsAt(s, s.nodeId);
  const place = s.places[s.nodeId];
  const at = steps.findIndex((x) => x.id === place?.stepId);
  // Finished earlier and looked at again: the way back starts at its last step.
  if (!s.playing && at >= 0 && isAtEnd(s, s.nodeId)) return steps[at];
  if (at > 0) return steps[at - 1];
  const nodeId = prevId(c.nodes, s.nodeId) ?? parentId(c.nodes, s.nodeId);
  return nodeId ? { nodeId } : null;
}

/** Where this step takes them with "next", if it has somewhere to go. `step`: the one it names, when it's here. */
function leadsTo(s: LoopState, step: LessonStep | null, c: LoopContext): { nodeId: string; step?: LessonStep } | null {
  if (step?.act?.type !== "go") return null;
  const { nodeId, stepId } = step.act;
  const there = stepsAt(s, nodeId).find((x) => x.id === stepId);
  return c.nodes.some((n) => n.id === nodeId) && (there || nodeId !== s.nodeId) ? { nodeId, step: there } : null;
}

/** What the buttons around the companion show. */
export interface Track {
  /** What's shown isn't the lesson: an answer, a slide made for them, or a slide they went to themselves. It has another colour. */
  aside: boolean;
  /** There is a place in the lesson to go back to. */
  canResume: boolean;
  canBack: boolean;
  /** This stream goes on after the current step: another step is here, or being written, or it leads to another slide. A short answer has nothing after it. */
  more: boolean;
}
export function trackOf(s: LoopState, c: LoopContext): Track {
  if (!s.nodeId) return { aside: false, canResume: false, canBack: false, more: false };
  const step = currentStep(s);
  const stream = step && streamOf(s, s.nodeId, step.id);
  const isElsewhere = s.teaching && !!s.home && s.home.nodeId !== s.nodeId;
  const aside = !!stream?.aside || isElsewhere;
  const own = s.lessons[s.nodeId];
  const next = upcoming(s);
  return {
    // On a slide whose lesson didn't work out there is nothing to go back to.
    aside, canResume: isElsewhere || (aside && s.teaching && !!s.home && (!own || !isOver(own) || own.steps.length > 0)),
    canBack: !!stepBefore(s, c),
    more: !!stream && (!!leadsTo(s, step, c) || goesBack(s) || (next ? stream.steps.includes(next) : isGrowing(s) || (!stream.aside && !isOver(stream)))),
  };
}

/* ---------- pace ---------- */

const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
/** Two Chinese, Japanese or Korean characters count as one word. */
export function countWords(text: string): number {
  const wide = text.match(WIDE)?.length ?? 0;
  return wide / 2 + text.replace(WIDE, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
export const readingMs = (text: string) => 1500 + Math.round(280 * countWords(text));

/** What the companion says to what they tapped or picked. */
export function replyTo(s: LoopState): string | null {
  const step = currentStep(s);
  if (!step || !s.reply) return null;
  return step.act?.type === "choose" ? step.act.options[s.picked ?? -1]?.reply ?? null : step.check?.[s.reply] ?? null;
}

/** He has asked them something, or has something to choose from, so he waits. What else a step does goes at its own pace. */
const WAITS: StepAct["type"][] = ["choose", "offer", "go", "reply"];

/** How long until the current step goes on by itself. null: it waits for the student. */
export function stayMs(s: LoopState, nodes: TreeNode[] = []): number | null {
  const step = currentStep(s);
  if (!step || !s.nodeId || s.wants || s.asking || s.paused || s.boxed || s.away || s.board) return null;
  if (s.play) return playClock(s, nodes)?.ms ?? null;
  // Nothing after it in its own stream: a step never leaves the slide by itself, and an answer never runs on into the lesson.
  const stream = streamOf(s, s.nodeId, step.id)!;
  const next = upcoming(s);
  if (next ? !stream.steps.includes(next) : isOver(stream)) return null;
  if (s.reply) {
    const said = replyTo(s);
    return s.reply === "right" && said ? readingMs(said) : null;
  }
  if (step.act && WAITS.includes(step.act.type)) return null;
  return step.pace === "auto" && s.row < MAX_AUTO ? readingMs(step.say) : null;
}

/* ---------- play: he says it out loud ---------- */

/** Something he says out loud: the sentence of a step, or what he says to their tap ("right", "wrong") or to the answer they picked. */
export interface Line { nodeId: string; lessonId: string; stepId: string; part: "say" | "right" | "wrong" | number; text: string }
export const lineKey = ({ nodeId, stepId, part }: Pick<Line, "nodeId" | "stepId" | "part">) => `${nodeId} ${stepId} ${part}`;
const solvedKey = (nodeId: string, stepId: string) => `${nodeId} ${stepId}`;

function lineOf(s: LoopState, nodeId: string, step: LessonStep, part: Line["part"] = "say"): Line | null {
  const stream = streamOf(s, nodeId, step.id), lessonId = stream?.id;
  // The help words are only to read: somebody else may be in the room, and they stay until the student goes on.
  if (stream?.aside?.help) return null;
  const act = step.act;
  const text = part === "say" ? step.say : typeof part === "number" ? (act?.type === "choose" ? act.options[part]?.reply : undefined) : step.check?.[part];
  return lessonId && text ? { nodeId, lessonId, stepId: step.id, part, text } : null;
}

/** What he's saying on the current step: its sentence, or once they've tapped or picked, what he says to that. */
export function lineNow(s: LoopState): Line | null {
  const step = currentStep(s);
  if (!step || !s.nodeId) return null;
  if (!s.reply) return lineOf(s, s.nodeId, step);
  return lineOf(s, s.nodeId, step, step.act?.type === "choose" ? s.picked ?? -1 : s.reply);
}

/** In Play: the line to say now, and the word to start at. After he was cut off, that's the start of the sentence he was in. */
export function voiceNow(s: LoopState): { line: Line; from: number } | null {
  if (!s.play || s.paused || s.away || s.asking || s.wants === "show" || s.board) return null;
  const line = lineNow(s);
  const at = line ? s.voiced[lineKey(line)] : undefined;
  if (!line || at === "done") return null;
  return { line, from: at === undefined ? 0 : sentenceStart(line.text, at) };
}

/** They've answered what this step asks or offers, in their own words or by picking an offer. */
const isAnsweredFrom = (s: LoopState, nodeId: string, step: LessonStep) =>
  (s.asides[nodeId] ?? []).some((l) => l.aside?.after === step.id && hasBegun(s, l));

/** The slide they asked for is there to be opened, and he has said all he had to say. That waits until they open it or go on with the lesson. */
export function isOffering(s: LoopState, nodes: TreeNode[]): boolean {
  const step = currentStep(s), act = step?.act;
  if (act?.type !== "make" || !nodes.some((n) => n.id === act.nodeId && n.status === "ready")) return false;
  const line = lineNow(s), stream = streamOf(s, s.nodeId!, step!.id)!, next = upcoming(s);
  return !!stream.aside && !(line && s.voiced[lineKey(line)] !== "done") && !(next && stream.steps.includes(next)) && !isGrowing(s);
}

/**
 * In Play: what comes after the current step once he has said it, and how long after. next: the next step, also on the next
 * slide. home: the answer is over, so back to the lesson where he was cut off, after a countdown. null: he waits for them.
 * `nodes`: whether the slide he has made for them is there.
 */
export function playClock(s: LoopState, nodes: TreeNode[] = []): { ms: number; then: "next" | "home" } | null {
  const step = currentStep(s);
  if (!s.play || !step || !s.nodeId || s.wants || s.asking || s.paused || s.boxed || s.away || s.board) return null;
  const line = lineNow(s);
  if (line && s.voiced[lineKey(line)] !== "done") return null;
  if (s.reply === "wrong") return null; // they try again
  const solved = s.reply === "right" || s.solved.includes(solvedKey(s.nodeId, step.id));
  if (!solved && (isAsking(s) || step.act?.type === "choose")) return null;
  if ((step.act?.type === "offer" || step.act?.type === "reply") && !isAnsweredFrom(s, s.nodeId, step)) return null;
  const stream = streamOf(s, s.nodeId, step.id)!;
  const next = upcoming(s);
  // There's no lesson here, only his word about that. He doesn't run on through the slides with nothing to say about them.
  if (!stream.aside && isLocal(stream.id)) return null;
  if (stream.aside?.help) return null;
  // An answer goes on through its own steps, and waits for the ones still being written. Then it goes back to the lesson.
  if (!stream.aside || (next && stream.steps.includes(next)) || isGrowing(s)) return { ms: s.gap, then: "next" };
  if (isOffering(s, nodes)) return null;
  return s.teaching && s.home ? { ms: COUNTDOWN_MS, then: "home" } : null;
}
/** In Play: he's going through it by himself right now. Not when he has been stopped, at the end, while the map lies over the slide, or while a slide they asked for waits to be opened. */
export const isTalking = (s: LoopState, nodes: TreeNode[] = []) => s.play && !s.paused && !s.away && !!currentStep(s) && !isOffering(s, nodes);
/** In Play, at the end of an answer: the countdown before he goes back to the lesson is running. */
export const isCountingDown = (s: LoopState, nodes: TreeNode[] = []) => playClock(s, nodes)?.then === "home";

/** In Play: what he'll say soon, the most urgent first, so its voice can be made before it's needed. */
export function linesAhead(s: LoopState, c: LoopContext): Line[] {
  if (!s.play || !s.nodeId || s.board) return [];
  const nodeId = s.nodeId;
  const step = currentStep(s);
  const say = (id: string, x: LessonStep) => lineOf(s, id, x);
  const out: (Line | null)[] = [lineNow(s)];
  if (step) {
    out.push(say(nodeId, step));
    // What he may say to their tap or their pick.
    if (step.check && isAsking(s)) out.push(lineOf(s, nodeId, step, "right"), lineOf(s, nodeId, step, "wrong"));
    if (step.act?.type === "choose") out.push(...step.act.options.map((_, i) => lineOf(s, nodeId, step, i)));
  }
  const steps = stepsAt(s, nodeId);
  const after = step ? steps.slice(steps.indexOf(step) + 1) : [upcoming(s)].filter((x) => !!x);
  out.push(...after.map((x) => say(nodeId, x)));
  const ahead = whereNext(s, c.nodes, nodeId)?.nodeId;
  const there = ahead ? s.lessons[ahead] : undefined;
  if (ahead && there) out.push(...stepsOf(there, s.seen[ahead]).slice(0, 3).map((x) => say(ahead, x)));
  const keys = new Set<string>();
  return out.filter((l): l is Line => !!l && !keys.has(lineKey(l)) && !!keys.add(lineKey(l)));
}

/** Forgets how far he got in the lines of one step, so he says it from the beginning. */
function unsaid(voiced: LoopState["voiced"], nodeId: string, stepId: string, part?: Line["part"]): LoopState["voiced"] {
  const prefix = part === undefined ? `${nodeId} ${stepId} ` : lineKey({ nodeId, stepId, part });
  const keys = Object.keys(voiced).filter((k) => (part === undefined ? k.startsWith(prefix) : k === prefix));
  if (!keys.length) return voiced;
  const rest = { ...voiced };
  for (const k of keys) delete rest[k];
  return rest;
}

/* ---------- pointing ---------- */

const plain = (text: string) => text.replace(/\s+/g, " ").trim();
const noDigits = (text: string) => plain(text).replace(/\d+([.,]\d+)*/g, "0");

/** In the same place: each covers at least half of the smaller one, and neither is the panel the other one lies on. */
function isThere({ bbox: a }: FrameTarget, { bbox: b }: FrameTarget): boolean {
  const size = ([x0, y0, x1, y1]: FrameTarget["bbox"]) => (x1 - x0) * (y1 - y0);
  const both = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return both > 0 && both >= Math.min(size(a), size(b)) * 0.5 && both >= Math.max(size(a), size(b)) * 0.2;
}

/**
 * The thing a number stood for when the step was written, if it's still on the slide. It never settles for something else.
 * told: the lists that steps on this slide were written from. After a reload in another browser there are none.
 */
export function findTarget(step: Pick<LessonStep, "anchors">, n: number | null, all: FrameTarget[], told: FrameTarget[] = []): FrameTarget | null {
  const anchor = n === null ? undefined : step.anchors.find((a) => a.n === n);
  if (!anchor) return null;
  const text = plain(anchor.text);
  const alikeThen = told.filter((t) => t.kind === anchor.kind && plain(t.text) === text);
  const then = alikeThen.find((t) => t.n === n);
  // Others that said the same then, and still do, aren't the one that was meant.
  const others = then ? alikeThen.filter((t) => !isThere(t, then)) : [];
  const targets = all.filter((t) => !(plain(t.text) === text && others.some((o) => isThere(t, o))));
  if (then) {
    const here = targets.filter((t) => t.kind === anchor.kind && isThere(t, then));
    const still = here.find((t) => plain(t.text) === text);
    if (still) return still;
    // A number that was running when the list was made: it stands where it stood, and says something else now.
    const ran = here.filter((t) => noDigits(t.text) === noDigits(text));
    if (ran.length === 1 && !targets.some((t) => t.kind === anchor.kind && plain(t.text) === text)) return ran[0];
  }
  const same = targets.filter((t) => t.kind === anchor.kind && plain(t.text) === text);
  const exact = same.find((t) => t.n === n);
  if (exact) return exact;
  if (!text) return null;
  // The same words twice, and neither where it was: nobody can say which one was meant.
  if (same.length) return same.length === 1 ? same[0] : null;
  const alike = targets.filter((t) => plain(t.text) === text);
  if (alike.length) return alike.length === 1 ? alike[0] : null;
  // A counter runs on the slide: the same words with other digits. A few words are enough when it's also where it was. When the
  // slide has built itself up and the numbers have moved on, it takes a whole phrase: "Layer 2" isn't "Layer 1".
  const counts = targets.filter((t) => t.kind === anchor.kind && noDigits(t.text) === noDigits(text));
  if (counts.length !== 1) return null;
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  return letters >= (counts[0].n === n ? 3 : 12) ? counts[0] : null;
}

export interface Aim { move: Move; at: FrameTarget | null; to: FrameTarget | null }
const NOWHERE: Aim = { move: "none", at: null, to: null };

/**
 * What the companion does over the slide during a step, with everything checked against what is really there. A mark of the act
 * "draw" is the same with the step's anchors: aimOf({ ...mark, anchors: step.anchors }, …).
 */
export function aimOf(step: Pick<LessonStep, "move" | "at" | "to" | "anchors">, targets: FrameTarget[] | undefined, told?: FrameTarget[]): Aim {
  if (step.move === "none" || !targets) return NOWHERE;
  const at = findTarget(step, step.at, targets, told);
  if (!at) return NOWHERE;
  if (step.move !== "trace") return { move: step.move, at, to: null };
  const to = findTarget(step, step.to, targets, told);
  return to && to.n !== at.n ? { move: "trace", at, to } : { move: "point", at, to: null };
}

/** Is the tapped thing what the step asked for? A label inside the drawing that was meant is part of it. null: what it asked for is gone. */
export function checkTap(step: LessonStep, targets: FrameTarget[], n: number | null, told?: FrameTarget[]): boolean | null {
  const wanted = step.check && findTarget(step, step.check.n, targets, told);
  if (!wanted) return null;
  const hit = targets.find((t) => t.n === n);
  if (!hit) return false;
  const [x0, y0, x1, y1] = wanted.bbox;
  const [a, b, c, d] = hit.bbox;
  const slack = 0.004;
  return hit.n === wanted.n || (a >= x0 - slack && b >= y0 - slack && c <= x1 + slack && d <= y1 + slack);
}

/** The current step waits for a tap on one particular thing, and that thing is there. */
export function isAsking(s: LoopState): boolean {
  const step = currentStep(s);
  return !!step && !!s.nodeId && step.pace === "click" && s.reply !== "right" && checkTap(step, s.targets[s.nodeId] ?? [], null, s.told[s.nodeId]) !== null;
}

export type TapMeaning =
  | "next" | "check"
  /** Ask about what was tapped. */
  | "ask"
  /** Put the question box away. */
  | "close"
  | "nothing";
/** What a single tap on the slide means right now. `onSomething`: it hit something that can be asked about. */
export function tapMeans(s: LoopState, node: TreeNode, boxOpen: boolean, onSomething: boolean): TapMeaning {
  if (!s.teaching || boxOpen) return onSomething ? "ask" : "close";
  if (isAsking(s)) return "check";
  // They tap the cards to play, and after the end to look at them again. Neither means "go on".
  return isGame(node.template) && (onSomething || !s.finished.includes(node.id)) ? "nothing" : "next";
}

/* ---------- changes to a lesson ---------- */

/** Every step the student has seen is in there, unchanged. */
const keepsSeen = (ours: Lesson, theirs: Lesson, seen: string[]) =>
  ours.steps.every((x) => !seen.includes(x.id) || isSameStep(x, theirs.steps.find((y) => y.id === x.id)));

/** Can this change go in? Its version has to be the very next one, and nothing up to `after`, or that was seen, may differ. */
export function canApply(ours: Lesson | undefined, change: Lesson, after: string, seen: string[] = []): boolean {
  if (!ours?.id) return true; // there is nothing here that it could disagree with
  if (change.id !== ours.id || change.version !== ours.version + 1) return false;
  const upTo = ours.steps.findIndex((x) => x.id === after) + 1;
  return upTo > 0 && ours.steps.slice(0, upTo).every((x, i) => isSameStep(x, change.steps[i])) && keepsSeen(ours, change, seen);
}

/**
 * A step they've been shown keeps its words. What stands beside them can still change: an answer's first step is compared with
 * the course when they have it already (lib/agents/aside.ts). That settles whether it's from their slides, and that a question
 * about what they meant marks nothing. `isPicked`: they've picked an answer there, so it stays as they saw it.
 */
function asChecked(ours: LessonStep, theirs: LessonStep | undefined, isPicked: boolean): LessonStep {
  if (!theirs || theirs.say !== ours.say) return ours;
  const step = { ...ours, added: theirs.added };
  if (!step.added) delete step.added;
  if (ours.act?.type === "choose" && theirs.act?.type === "offer" && !isPicked) step.act = theirs.act;
  return step;
}

/** A whole lesson against the one that's here. Which of the two holds? `picked`: the step where they've picked an answer. */
function merge(ours: Lesson | undefined, theirs: Lesson, seen: string[], picked: string | null = null): Lesson {
  if (!ours?.id || ours.id !== theirs.id) return theirs;
  if (theirs.version < ours.version) return ours;
  if (theirs.version > ours.version) return keepsSeen(ours, theirs, seen) ? theirs : ours;
  if (ours.status === "ready" || (ours.status === theirs.status && ours.steps.length === theirs.steps.length)) return ours;
  // Two looks at the same writing: the one with more steps is the later one.
  if (!isOver(theirs) && theirs.steps.length <= ours.steps.length) return ours.status === "failed" ? { ...ours, status: "writing" } : ours;
  if (keepsSeen(ours, theirs, seen)) return theirs;
  const shown = ours.steps.filter((x) => seen.includes(x.id)).map((x) => asChecked(x, theirs.steps.find((y) => y.id === x.id), x.id === picked));
  return { ...theirs, steps: [...shown, ...theirs.steps.filter((x) => !seen.includes(x.id))] };
}

function omit<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const rest = { ...record };
  delete rest[key];
  return rest;
}
const upToDate = (s: LoopState, nodeId: string): LoopState => (nodeId in s.behind ? { ...s, behind: omit(s.behind, nodeId) } : s);

/** They've had every step of this answer. */
const isHeard = (s: LoopState, aside: Lesson) => isOver(aside) && aside.steps.every((x) => s.seen[aside.nodeId]?.includes(x.id));

/** A lesson as the server has it, with the steps put back that are spared here. */
function withSpared(s: LoopState, theirs: Lesson): Lesson {
  const ours = s.lessons[theirs.nodeId];
  if (ours && ours.id !== theirs.id) return theirs;
  // A new ending takes the place of everything still to come, and of these too.
  const isNew = !!ours && theirs.steps.some((x) => !ours.steps.some((y) => y.id === x.id));
  const steps = [...theirs.steps];
  for (const { step, after } of s.spared[theirs.nodeId] ?? []) {
    const at = steps.findIndex((x) => x.id === after);
    if (at >= 0 && !steps.some((x) => x.id === step.id) && (!isNew || s.seen[theirs.nodeId]?.includes(step.id))) steps.splice(at + 1, 0, step);
  }
  return steps.length === theirs.steps.length ? theirs : { ...theirs, steps };
}

/** Notes what a new version of the lesson leaves out because of an answer they haven't heard to its end. */
function spare(s: LoopState, theirs: Lesson): LoopState {
  const { nodeId } = theirs;
  const ours = s.lessons[nodeId];
  if (!ours?.id || ours.id !== theirs.id || theirs.version <= ours.version) return s;
  const known = s.spared[nodeId] ?? [];
  // A new ending, or one that is being written: it takes the place of everything they haven't had, and so of these.
  if (!isOver(theirs) || theirs.steps.some((x) => !ours.steps.some((y) => y.id === x.id))) {
    const had = known.filter((k) => s.seen[nodeId]?.includes(k.step.id));
    return had.length === known.length ? s : { ...s, spared: { ...s.spared, [nodeId]: had } };
  }
  // The change follows its answer, so that is the last one that was written to its end.
  const aside = s.asides[nodeId]?.findLast((l) => l.steps.length > 0 && isOver(l));
  if (!aside || isHeard(s, aside)) return s;
  const out = ours.steps.flatMap((step, i): Spared[] =>
    (i > 0 && ![...theirs.steps, ...known.map((k) => k.step)].some((x) => x.id === step.id) ? [{ step, after: ours.steps[i - 1].id, aside: aside.id }] : []));
  // In the order of the lesson, so that each one finds the step before it.
  const place = (x: Spared) => ours.steps.findIndex((y) => y.id === x.step.id);
  return out.length ? { ...s, spared: { ...s.spared, [nodeId]: [...known, ...out].sort((a, b) => place(a) - place(b)) } } : s;
}

/** They've heard an answer to its end, so the steps it stood in for have nothing left to say. */
function unspare(s: LoopState, nodeId: string): LoopState {
  const lesson = s.lessons[nodeId];
  const heard = (x: Spared) => s.asides[nodeId]?.some((l) => l.id === x.aside && isHeard(s, l)) && !s.seen[nodeId]?.includes(x.step.id);
  const over = (s.spared[nodeId] ?? []).filter(heard);
  if (!over.length || !lesson) return s;
  return {
    ...s, spared: { ...s.spared, [nodeId]: s.spared[nodeId].filter((x) => !over.includes(x)) },
    lessons: { ...s.lessons, [nodeId]: { ...lesson, steps: lesson.steps.filter((x) => !over.some((o) => o.step.id === x.id)) } },
  };
}

/** Another lesson for this slide. Its steps have the same names, and nothing they did in the old ones counts for those. */
function forgetSteps(s: LoopState, { nodeId, steps }: Lesson): LoopState {
  const old = new Set(steps.map((x) => solvedKey(nodeId, x.id)));
  return {
    ...s, voiced: steps.reduce((voiced, x) => unsaid(voiced, nodeId, x.id), s.voiced), solved: s.solved.filter((k) => !old.has(k)),
    firsts: Object.fromEntries(Object.entries(s.firsts).filter(([k]) => !old.has(k))),
  };
}

/** Puts a lesson in its slide's place, and makes sure that the student's own place is one of its steps. */
function setLesson(before: LoopState, lesson: Lesson): LoopState {
  const { nodeId } = lesson;
  const old = before.lessons[nodeId];
  const s = old?.id && old.id !== lesson.id ? forgetSteps(before, old) : before;
  const next = { ...s, lessons: { ...s.lessons, [nodeId]: lesson } };
  const place = s.places[nodeId];
  if (!place) return { ...next, seen: omit(next.seen, nodeId) };
  // They're reading an answer. That place holds, whatever happens to the lesson under it.
  if (s.asides[nodeId]?.some((l) => l.id === place.lessonId)) return next;
  const at = lesson.steps.findIndex((x) => x.id === place.stepId);
  if (place.lessonId !== lesson.id || (at < 0 && isOver(lesson))) {
    // Their step isn't in this lesson. It starts from the top instead of showing some other step as theirs.
    return { ...next, places: omit(s.places, nodeId), seen: omit(s.seen, nodeId) };
  }
  const seen = (s.seen[nodeId] ?? []).filter((id) => !!streamOf(next, nodeId, id));
  // Without a record of it, everything before their place counts as seen.
  return { ...next, seen: { ...s.seen, [nodeId]: at < 0 || seen.includes(place.stepId) ? seen : lesson.steps.slice(0, at + 1).map((x) => x.id) } };
}

/** The lesson of a slide they had finished has a step that wasn't in it before, so it isn't finished any more. */
function reopen(s: LoopState, nodeId: string, before: Lesson | undefined): LoopState {
  const place = s.places[nodeId];
  if (!place?.done || !s.lessons[nodeId]?.steps.some((x) => !before?.steps.some((y) => y.id === x.id) && !s.seen[nodeId]?.includes(x.id))) return s;
  const open = { ...place, done: false };
  return emit({ ...s, places: { ...s.places, [nodeId]: open }, ended: nodeId !== s.nodeId && s.ended }, [], open);
}

/** In place of a lesson that couldn't be written he says why. The lesson is asked for again with the next visit, or by "again". */
function sayInstead(s: LoopState, nodeId: string, say: string): LoopState {
  const failed = s.lessons[nodeId];
  if (failed?.status !== "failed" || failed.steps.length) return s;
  const next = { ...s, lessons: { ...s.lessons, [nodeId]: { ...failed, id: `here:${nodeId}`, steps: [localStep("here", say)] } } };
  // Also to someone who has waited so long that he had stopped thinking.
  return nodeId === s.nodeId && s.late && !currentStep(s) ? { ...next, wants: s.wants ?? "start" } : next;
}

/** Takes that back. If it was showing, the lesson begins as soon as there is one. */
function unsay(s: LoopState, nodeId: string): LoopState {
  const said = s.lessons[nodeId];
  if (!said || !isLocal(said.id)) return s;
  const step = nodeId === s.nodeId ? currentStep(s) : null;
  return {
    ...s, lessons: omit(s.lessons, nodeId), places: s.places[nodeId]?.lessonId === said.id ? omit(s.places, nodeId) : s.places,
    seen: s.seen[nodeId] ? { ...s.seen, [nodeId]: s.seen[nodeId].filter((id) => !said.steps.some((x) => x.id === id)) } : s.seen,
    ...(step && said.steps.includes(step) && { playing: false, wants: "start" as const, reply: null, picked: null, late: false }),
  };
}

/**
 * Another drawing in the place of a false one. The lesson was about that one, so it goes, with the place they had in it and
 * what they did there, and he begins with the new drawing. An answer they're reading stays, and leads to the new lesson.
 */
function redraw(s: LoopState, nodeId: string, was: string[]): LoopState {
  const old = s.lessons[nodeId], steps = new Set(old?.steps.map((x) => x.id));
  const isShowing = nodeId === s.nodeId && !!old && steps.has(currentStep(s)?.id ?? "") && s.places[nodeId]?.lessonId === old.id;
  return {
    ...(old ? forgetSteps(s, old) : s), withdrawn: [...new Set([...s.withdrawn, ...was])],
    lessons: omit(s.lessons, nodeId), spared: omit(s.spared, nodeId), behind: omit(s.behind, nodeId), targets: omit(s.targets, nodeId), told: omit(s.told, nodeId),
    places: old && s.places[nodeId]?.lessonId === old.id ? omit(s.places, nodeId) : s.places,
    seen: s.seen[nodeId] ? { ...s.seen, [nodeId]: s.seen[nodeId].filter((id) => !steps.has(id)) } : s.seen,
    // The steps of the new lesson have the same names, and none of them is where they were.
    asides: s.asides[nodeId] ? { ...s.asides, [nodeId]: s.asides[nodeId].map((l) => ({ ...l, aside: { ...l.aside!, after: null } })) } : s.asides,
    home: s.home?.nodeId === nodeId ? { nodeId, stepId: null } : s.home,
    finished: s.finished.filter((id) => id !== nodeId),
    ...(isShowing && { playing: false, wants: "start" as const, reply: null, picked: null, row: 0, late: false, paused: false, handsOn: false, resumes: false, ended: false }),
  };
}

function putLesson(before: LoopState, sent: Lesson): LoopState {
  const { nodeId } = sent;
  if (before.withdrawn.includes(sent.id)) return before;
  const s = sent.status === "failed" ? before : spare(unsay(before, nodeId), sent);
  const theirs = withSpared(s, sent);
  const ours = s.lessons[nodeId];
  if (theirs.status === "failed") return ours?.id && ours.id !== theirs.id ? s : endLesson(s, nodeId, false);
  // Another lesson altogether. Not under the eyes of someone who is in the middle of this one.
  if (ours?.id && ours.id !== theirs.id && nodeId === s.nodeId && currentStep(s)) return upToDate(s, nodeId);
  const lesson = merge(ours, theirs, s.seen[nodeId] ?? []);
  const settled = isOver(theirs) ? upToDate(s, nodeId) : s;
  if (lesson === ours) return settled;
  const next = setLesson(settled, lesson);
  // Only the rest of a lesson that had broken off.
  const isRest = !!ours && lesson.version <= ours.version;
  if (!ours?.id || (isRest && ours.status !== "failed")) return next;
  // They had come to the end, and now there is more: what went wrong in a game, for example. An answer never runs on into it.
  // At the end of the course he has stopped, and goes on from the last step.
  const there: LoopState = s.ended ? { ...s, playing: true } : s;
  const step = nodeId === s.nodeId ? currentStep(there) : null;
  const atEnd = !!step && ours.steps.includes(step) && !upcoming(there) && !s.wants && s.row < MAX_AUTO && !(isRest && s.paused);
  return reopen(atEnd ? { ...next, playing: true, wants: "auto" } : next, nodeId, ours);
}

/**
 * An answer, or more of one. It begins with its first step: before that nothing changes for the student. Then it takes the
 * place of whatever was still to be said about an earlier question, unless it's the answer to an earlier one itself.
 */
function putAside(s: LoopState, theirs: Lesson, passed = false): LoopState {
  const { nodeId } = theirs;
  const list = s.asides[nodeId] ?? [];
  const ours = list.find((l) => l.id === theirs.id);
  const lesson = merge(ours, theirs, s.seen[nodeId] ?? [], s.picked === null ? null : currentStep(s)?.id ?? null);
  if (lesson === ours) return s;
  const next: LoopState = { ...s, asides: { ...s.asides, [nodeId]: ours ? list.map((l) => (l === ours ? lesson : l)) : [...list, lesson] } };
  if (ours?.steps.length || !lesson.steps.length) return next;
  if (passed) return close(next, [lesson]);
  const begun = close(next, list.filter((l) => l !== ours));
  return nodeId === s.nodeId ? { ...begun, wants: "show", late: false, resumes: false } : begun;
}
const close = (s: LoopState, asides: Lesson[]): LoopState => ({ ...s, closed: [...new Set([...s.closed, ...asides.map((l) => l.id)])] });

/** The step of this slide's own lesson where they are, or where they left it. */
function whereInLesson(s: LoopState, nodeId: string): string | null {
  const isOwn = (id: string | null | undefined): id is string => !!s.lessons[nodeId]?.steps.some((x) => x.id === id);
  const place = s.places[nodeId];
  const at = s.home?.nodeId === nodeId ? s.home.stepId : place?.stepId;
  if (isOwn(at)) return at;
  // They're looking at an answer. Without a record of what they saw before, the answer knows where they asked.
  const after = s.asides[nodeId]?.find((l) => l.id === place?.lessonId)?.aside!.after;
  return s.seen[nodeId]?.findLast(isOwn) ?? (isOwn(after) ? after : null);
}
/** Remembers where the lesson stood, unless they had already left it. */
const leaveHome = (s: LoopState): LoopState =>
  s.home || !s.nodeId || !s.teaching ? s
    : { ...s, home: { nodeId: s.nodeId, stepId: whereInLesson(s, s.nodeId), ...(!currentStep(s) && isAtEnd(s, s.nodeId) && { over: true }) } };

/** Away from the lesson there is always a way back to it, however they got there. */
function keepHome(before: LoopState, s: LoopState, c: LoopContext): LoopState {
  if (s.home || !s.teaching || !s.nodeId) return s;
  // A slide that was made for them, and nobody knows how they got there: the session was opened on it.
  const trunk = pathTo(c.nodes, s.nodeId)[0]?.id ?? s.nodeId;
  if (trunk !== s.nodeId) return { ...s, home: { nodeId: trunk, stepId: whereInLesson(s, trunk) } };
  const step = currentStep(s);
  if (!step || !streamOf(s, s.nodeId, step.id)?.aside) return s;
  return { ...s, home: leaveHome(before.nodeId && before.teaching ? before : s).home };
}

/** They took a question back. Nothing of its answer is left, and they're where they were before it. */
function forget(s: LoopState, eventId: string, c: LoopContext): LoopState {
  const aside = Object.values(s.asides).flat().find((l) => l.aside?.eventId === eventId);
  if (!aside) return s;
  const { nodeId } = aside;
  const seen = (s.seen[nodeId] ?? []).filter((id) => !aside.steps.some((x) => x.id === id));
  const next: LoopState = {
    ...s, asides: { ...s.asides, [nodeId]: s.asides[nodeId].filter((l) => l !== aside) }, closed: s.closed.filter((id) => id !== aside.id),
    seen: { ...s.seen, [nodeId]: seen }, wants: s.wants === "show" && nodeId === s.nodeId ? null : s.wants,
  };
  if (s.places[nodeId]?.lessonId !== aside.id) return next;
  const was = s.home?.nodeId === nodeId ? s.home.stepId : seen.at(-1);
  const step = stepsAt(next, nodeId).find((x) => x.id === was);
  const isHere = nodeId === s.nodeId && !!currentStep(s);
  if (step && isHere) return show(next, step, "resume", c);
  const gone = { ...next, places: omit(next.places, nodeId), ...(isHere && { playing: false, wants: null, reply: null, picked: null }) };
  if (!step) return gone;
  const place: LessonPlace = { nodeId, lessonId: streamOf(next, nodeId, step.id)!.id, stepId: step.id, done: s.places[nodeId].done };
  return emit({ ...gone, places: { ...gone.places, [nodeId]: place } }, [], place);
}

/**
 * No more steps will come for now, so it's asked for again with the next visit. What they've seen stays as it was. `lost`: only
 * the connection broke, so what had come can still be taught.
 */
function endLesson(s: LoopState, nodeId: string, lost: boolean): LoopState {
  const ours = s.lessons[nodeId];
  if (ours && isOver(ours)) return upToDate(s, nodeId);
  const seen = s.seen[nodeId] ?? [];
  const steps = ours?.steps.filter((x) => lost || seen.includes(x.id)) ?? [];
  const lesson: Lesson = { ...(ours ?? { id: "", nodeId, version: 0 }), status: "failed", steps };
  return upToDate({ ...s, lessons: { ...s.lessons, [nodeId]: lesson } }, nodeId);
}

function change(before: LoopState, sent: Lesson, after: string): LoopState {
  const { nodeId } = sent;
  const s = spare(before, sent);
  const lesson = withSpared(s, sent);
  const ours = s.lessons[nodeId];
  if (!canApply(ours, lesson, after, s.seen[nodeId])) {
    // A gap means that an earlier change is missing here. The whole lesson brings both.
    return ours && lesson.id === ours.id && lesson.version > ours.version + 1 ? { ...s, behind: { ...s.behind, [nodeId]: lesson.version } } : s;
  }
  const next = reopen(setLesson((s.behind[nodeId] ?? 0) <= lesson.version ? upToDate(s, nodeId) : s, lesson), nodeId, ours);
  const step = currentStep(s);
  const isNew = lesson.steps.some((x) => !ours?.steps.some((y) => y.id === x.id));
  // Still at the step where they asked, or not started yet: here is their answer. Someone who went on gets it with the next press.
  if (nodeId !== s.nodeId || !s.teaching || !isNew || (step && step.id !== after)) return next;
  return { ...next, wants: "show", late: false, resumes: false };
}

/* ---------- moving ---------- */

/** For the server. It knows nothing of a stream that is only here. */
function emit(s: LoopState, all: TrailEvent[], at: LessonPlace | null): LoopState {
  const events = all.filter((e) => !("lessonId" in e) || !isLocal(e.lessonId));
  const place = at && !isLocal(at.lessonId) ? at : null;
  return events.length || place ? { ...s, outbox: [...s.outbox, { events, place }] } : s;
}

const boardOf = ({ id: lessonId, nodeId }: Lesson, { id: stepId, act, say }: LessonStep, again: boolean): OpenBoard | null =>
  (act?.type === "board" ? { boardId: act.boardId, layout: act.layout, topic: act.topic, nodeId, lessonId, stepId, say, again } : null);
/** The step of the answer to this question that opened a board, if one did. */
export const boardStep = (s: LoopState, nodeId: string, eventId: string): LessonStep | null =>
  s.asides[nodeId]?.find((l) => l.aside?.eventId === eventId)?.steps.findLast((x) => x.act?.type === "board") ?? null;

function show(s: LoopState, step: LessonStep, by: Extract<TrailEvent, { type: "step" }>["by"], c: LoopContext): LoopState {
  const nodeId = s.nodeId!;
  const stream = streamOf(s, nodeId, step.id)!;
  const lessonId = stream.id;
  // A slide they've finished stays finished, whatever he shows there afterwards: a question that comes back, or all of it again.
  const place: LessonPlace = { nodeId, lessonId, stepId: step.id, done: s.places[nodeId]?.done ?? false };
  const been = s.seen[nodeId] ?? [];
  const next: LoopState = {
    ...s,
    places: { ...s.places, [nodeId]: place },
    seen: been.includes(step.id) ? s.seen : { ...s.seen, [nodeId]: [...been, step.id] },
    // The server has none of a stream that is only here, and what he says there explains nothing.
    cameUp: isLocal(lessonId) ? s.cameUp : { ...s.cameUp, [nodeId]: [...(s.cameUp[nodeId] ?? []).filter((x) => isToday(x, c)), { lessonId, stepId: step.id, at: c.now }] },
    playing: true, wants: null, reply: null, picked: null, late: false, ended: false, resumes: false,
    // In the course's own slides, a step of the lesson is the lesson again, wherever that is. Not when he only took them there to show it.
    home: !stream.aside && s.wants !== "go" && c.nodes.find((n) => n.id === nodeId)?.kind === "trunk" ? null : s.home,
    // The answer to their question is something they asked for.
    row: by === "auto" ? s.row + 1 : 0,
    // Someone who comes back to a step wants to look at it, so it stays. In Play he says it again and goes on, unless he was
    // held and the step came by itself: Play opened paused (a new session's first lesson comes after that), or they stopped him.
    paused: s.play ? s.paused && (by === "arrive" || by === "auto") : by === "back" || by === "resume",
    handsOn: false,
    // He says it from the beginning, unless they come back to where he was cut off.
    voiced: by === "resume" ? s.voiced : unsaid(s.voiced, nodeId, step.id),
    // The step that opens a board opens it as it's shown, also when they come back to it.
    board: boardOf(stream, step, been.includes(step.id)) ?? s.board,
  };
  const target = aimOf(step, s.targets[nodeId], s.told[nodeId]).at?.bbox ?? null;
  return unspare(emit(next, [{ type: "step", nodeId, lessonId, stepId: step.id, at: c.now, by, target }], place), nodeId);
}

/** Begins on this slide, as far as there is something. "Back" comes to where they were, also when they had finished. */
function begin(s: LoopState, by: "arrive" | "next" | "back", c: LoopContext): LoopState {
  const at = by === "back" && stepsAt(s, s.nodeId!).find((x) => x.id === s.places[s.nodeId!]?.stepId);
  if (at) return show(s, at, "back", c);
  const first = opening(s);
  return first ? show(s, first.step, first.by ?? by, c) : s;
}

/** Gives the student what they're waiting for, if it has come. */
function settle(s: LoopState, c: LoopContext): LoopState {
  // With teaching off there is nothing but an answer to wait for.
  if (s.wants && !s.teaching && !(s.nodeId && openAside(s, s.nodeId))) return { ...s, wants: null };
  if (!s.wants || !s.nodeId || !isReady(c, s.nodeId) || s.boxed || s.away) return s;
  // What is due comes before anything new, so he looks first whether there is any. That takes a moment, and has a limit.
  if (s.wants === "start" && (s.recall?.phase === "offered" || (s.recall?.phase === "asking" && s.recall.holds))) return s;
  const { nodeId, wants } = s;
  if (wants === "show") {
    const fresh = newAnswer(s, nodeId) ?? stepsAt(s, nodeId).find((x) => !s.seen[nodeId]?.includes(x.id));
    return fresh ? show(s, fresh, "asked", c) : { ...s, wants: null };
  }
  // Their question comes first. They can still go on themselves.
  if (s.asking && wants !== "press") return s;
  const step = currentStep(s);
  if (!step) {
    const begun = begin(s, wants === "press" ? "next" : "arrive", c);
    if (begun !== s) return begun;
  } else {
    const next = upcoming(s);
    if (next && wants === "press") return show(s, next, "next", c);
    // By itself it only goes on in the same stream.
    if (next) return streamOf(s, nodeId, step.id)!.steps.includes(next) ? show(s, next, s.reply === "right" ? "check" : "auto", c) : { ...s, wants: null };
  }
  if (isAwaited(s, c)) return s;
  return wants === "press" ? onward(s, c) : { ...s, wants: null };
}

/** "Not now", or they turned to something else: the questions that came back were offered, and that's it for today. */
function turnDown(s: LoopState, c: LoopContext): LoopState {
  if (s.recall?.phase !== "offered") return s;
  const { lesson } = s.recall;
  const next = close({ ...s, recall: null }, [lesson]);
  return emit(next, [{ type: "left", nodeId: lesson.nodeId, lessonId: lesson.id, stepId: lesson.steps[0].id, at: c.now }], null);
}

/** Leaves this slide for another. `start`: it begins there at once. */
function arrive(before: LoopState, nodeId: string, start: "arrive" | "back" | null, c: LoopContext): LoopState {
  const s = turnDown(before, c);
  const step = currentStep(s);
  const stream = step && streamOf(s, s.nodeId!, step.id);
  let next = s;
  if (step && stream && (upcoming(s) || !isOver(stream))) {
    next = emit(s, [{ type: "left", nodeId: stream.nodeId, lessonId: stream.id, stepId: step.id, at: c.now }], s.places[stream.nodeId]);
  }
  next = { ...next, nodeId, playing: false, wants: null, reply: null, picked: null, asking: false, paused: false, handsOn: false, stayed: false, late: false, resumes: false, ended: false,
    recall: s.recall?.phase === "going" ? s.recall : null };
  // A lesson that failed gets another chance with every visit.
  const there = next.lessons[nodeId];
  if (there?.status === "failed") {
    next = isLocal(there.id) ? unsay(next, nodeId) : there.steps.length ? { ...next, behind: { ...next.behind, [nodeId]: there.version } } : { ...next, lessons: omit(next.lessons, nodeId) };
  }
  if (!start) return next;
  next = { ...next, wants: "start" };
  return start === "back" && isReady(c, nodeId) ? begin(next, "back", c) : settle(next, c);
}

/** Where "next" leads once a slide has nothing more to say. `step`: there, the step after the one they left. */
export function whereNext(s: LoopState, nodes: TreeNode[], from: string): { nodeId: string; step?: LessonStep } | null {
  const sibling = nextId(nodes, from);
  if (sibling) return { nodeId: sibling };
  // The end of a branch: back into the lesson of the slide it grew from.
  const parent = parentId(nodes, from);
  if (!parent) return null;
  const place = s.places[parent];
  const lesson = s.lessons[parent];
  if (place) {
    const steps = stepsAt(s, parent);
    const at = steps.findIndex((x) => x.id === place.stepId);
    // Without a lesson there can still be an answer, and they may have left in the middle of that.
    if (at >= 0 && steps[at + 1]) return { nodeId: parent, step: steps[at + 1] };
    if (lesson && isOver(lesson)) return whereNext(s, nodes, parent);
  }
  return { nodeId: parent };
}

/** This slide has nothing more to say: on to the next one. */
function onward(s: LoopState, c: LoopContext): LoopState {
  const from = s.nodeId!;
  if (!s.teaching) {
    const after = nextId(c.nodes, from);
    return after ? arrive(s, after, null, c) : { ...s, wants: null };
  }
  const next = finish({ ...s, wants: null }, from);
  const to = whereNext(next, c.nodes, from);
  if (!to) return { ...next, playing: false, reply: null, picked: null, home: null, ended: true, resumes: false };
  return to.step ? show(arrive(next, to.nodeId, null, c), to.step, "next", c) : arrive(next, to.nodeId, "arrive", c);
}

/** They're through with this slide: with an answer they had there, and with its lesson, if there is one. */
function finish(before: LoopState, nodeId: string): LoopState {
  const s = leaveAnswer(before, nodeId);
  const place = s.places[nodeId], own = s.lessons[nodeId];
  if (!place || place.done || !own || !isOver(own) || isLocal(own.id)) return s;
  const done = { ...place, done: true };
  return emit({ ...s, places: { ...s.places, [nodeId]: done } }, [], done);
}

/** On with the lesson where they are: from their place, or with what comes next when they were through here. */
const goOn = (s: LoopState, c: LoopContext): LoopState =>
  isAtEnd(s, s.nodeId!) && !newAnswer(s, s.nodeId!) ? onward(s, c) : settle({ ...s, wants: "start" }, c);

/** auto: Play goes on by itself, as if they had pressed "next". */
function goNext(s: LoopState, c: LoopContext, auto = false): LoopState {
  const by = (fallback: "next" | "auto") => (s.reply === "right" ? "check" : auto ? "auto" : fallback);
  if (!s.nodeId) return s;
  if (!isReady(c, s.nodeId)) return onward(s, c);
  if (s.recall?.phase === "offered") return beginRecall(s, c);
  // They've gone on before the server had looked: today's lesson doesn't stop for it any more.
  if (s.recall?.phase === "asking") return goNext({ ...s, recall: null }, c, auto);
  if (s.wants === "show") {
    // The answer to their question is here and only waited for a card to be closed.
    const shown = settle(s, c);
    if (shown.wants !== null || currentStep(shown) !== currentStep(s)) return shown;
  }
  if (!s.playing) {
    if (!s.wants && isAtEnd(s, s.nodeId) && !newAnswer(s, s.nodeId)) return onward(s, c);
    const begun = begin(s, "next", c);
    if (begun !== s) return begun;
    return isComing(s, c) ? { ...s, wants: "press", resumes: false } : onward(s, c);
  }
  const there = leadsTo(s, currentStep(s), c);
  if (there) {
    let next = leaveHome(s);
    if (there.nodeId !== s.nodeId) next = leaveAnswer(arrive(next, there.nodeId, null, c), s.nodeId);
    next = { ...next, wants: "go" };
    return there.step ? show(next, there.step, by("next"), c) : settle(next, c);
  }
  if (goesBack(s)) return goHome(s, c);
  const step = upcoming(s);
  if (step) return show(s, step, by("next"), c);
  // One press is remembered, and not more than one.
  return isComing(s, c) ? { ...s, wants: "press" } : onward(s, c);
}

/** They've turned to something else, so a press from before doesn't carry them off later. */
const forgetPress = (s: LoopState): LoopState => (s.wants === "press" ? { ...s, wants: currentStep(s) ? null : "start" } : s);

function goBack(s: LoopState, c: LoopContext): LoopState {
  const to = stepBefore(s, c);
  if (!to) return forgetPress(s);
  return "nodeId" in to ? arrive(present(s), to.nodeId, s.teaching ? "back" : null, c) : show(present(s), to, "back", c);
}

/**
 * Done with the answer they're on: on that slide they stand where they left the lesson. What it still had to say isn't said
 * any more. An answer they haven't seen yet still comes.
 */
function leaveAnswer(s: LoopState, nodeId: string): LoopState {
  const asides = s.asides[nodeId] ?? [];
  if (!asides.some((l) => l.id === s.places[nodeId]?.lessonId)) return s;
  const next = close(s, asides.filter((l) => hasBegun(s, l)));
  const seen = s.seen[nodeId] ?? [];
  const lesson = s.lessons[nodeId];
  const stepId = whereInLesson(s, nodeId);
  if (!lesson || !stepId) return { ...next, places: omit(next.places, nodeId) };
  // The answers they've had since come before this step now. So "next" goes on with the lesson, and "back" still leads to them.
  const at = seen.includes(stepId) ? seen.indexOf(stepId) : seen.length;
  const after = seen.slice(at + 1);
  const isOwn = (id: string) => lesson.steps.some((x) => x.id === id);
  const order = [...seen.slice(0, at), ...after.filter((id) => !isOwn(id)), stepId, ...after.filter(isOwn)];
  const back: LessonPlace = { nodeId, lessonId: lesson.id, stepId, done: s.places[nodeId].done };
  return emit({ ...next, places: { ...next.places, [nodeId]: back }, seen: { ...next.seen, [nodeId]: order } }, [], back);
}

/** The questions that came back begin: from now on they're the stream he's in, and the lesson waits. */
function beginRecall(s: LoopState, c: LoopContext): LoopState {
  const r = s.recall;
  if (r?.phase !== "offered" || r.lesson.nodeId !== s.nodeId) return s;
  const { lesson } = r;
  const others = (s.asides[s.nodeId] ?? []).filter((l) => l.id !== lesson.id);
  // They begin with the first one, also when the same ones were turned down before.
  const seen = { ...s.seen, [s.nodeId]: (s.seen[s.nodeId] ?? []).filter((id) => !lesson.steps.some((x) => x.id === id)) };
  const next = close({ ...s, seen, recall: { ...r, phase: "going" }, asides: { ...s.asides, [s.nodeId]: [...others, lesson] } }, others);
  return settle({ ...next, closed: next.closed.filter((id) => id !== lesson.id), wants: "show", late: false, resumes: false, ended: false }, c);
}

/**
 * Back to the lesson, at the step where they left it. From an answer about a question that came back, the rest of those
 * questions come first; from those questions themselves it's always the lesson, so that is how they're skipped.
 */
function goHome(s: LoopState, c: LoopContext): LoopState {
  const r = s.recall;
  if (r?.phase === "going" && r.lesson.nodeId === s.nodeId) {
    const step = currentStep(s);
    const stream = step && streamOf(s, s.nodeId, step.id);
    const question = recallNext(s);
    if (stream?.aside && stream.id !== r.lesson.id && question) {
      const next = close(s, (s.asides[s.nodeId] ?? []).filter((l) => l !== r.lesson));
      // The answer comes before this question now, as in leaveAnswer: "next" goes on, and "back" still leads to it.
      const seen = { ...s.seen, [s.nodeId]: [...(s.seen[s.nodeId] ?? []).filter((id) => id !== question.id), question.id] };
      return show({ ...next, seen, closed: next.closed.filter((id) => id !== r.lesson.id) }, question, "resume", c);
    }
    return toLesson(close({ ...s, recall: null }, [r.lesson]), c);
  }
  return toLesson(s, c);
}
function toLesson(s: LoopState, c: LoopContext): LoopState {
  const { home, nodeId: here } = s;
  if (!here || (s.teaching && !home)) return s;
  const idle = { playing: false, wants: null, reply: null, picked: null };
  if (!s.teaching || !home) return { ...leaveAnswer(s, here), ...idle };
  const { nodeId } = home;
  const stepId = whereInLesson(s, nodeId);
  const next = nodeId === here ? leaveAnswer(s, here) : leaveAnswer(leaveAnswer(arrive(s, nodeId, null, c), here), nodeId);
  // They had been through this slide, and nothing new has come since: they aren't told its last sentence once more.
  if (home.over && isAtEnd(next, nodeId)) return onward({ ...next, ...idle, home: null }, c);
  const own = next.lessons[nodeId]?.steps ?? [];
  const step = own.find((x) => x.id === stepId) ?? own[0];
  return step ? show(next, step, "resume", c) : settle({ ...next, ...idle, home: null, wants: "start", late: false }, c);
}

/** In Play, the time after a step is up: on to the next one, through an answer and back to the lesson at its end. */
function playOn(s: LoopState, c: LoopContext): LoopState {
  const clock = playClock(s, c.nodes);
  if (clock?.then === "home") return goHome(s, c);
  const step = currentStep(s)!;
  // A step that goes somewhere goes there after its sentence, also in the middle of an answer.
  if (!streamOf(s, s.nodeId!, step.id)!.aside || leadsTo(s, step, c)) return goNext(s, c, true);
  // An answer never runs on into the lesson. Steps of it still being written come when they're there.
  const next = upcoming(s);
  return next ? show(s, next, s.reply === "right" ? "check" : "auto", c) : { ...s, wants: "auto" };
}

/** Play or Step. Switched on by the student, Play begins at once; remembered from an earlier visit, it waits for them. */
function setPace(s: LoopState, a: Extract<LoopAction, { type: "pace" }>, c: LoopContext): LoopState {
  const next: LoopState = { ...s, play: a.play, gap: a.gap };
  if (!a.play || s.play) return next;
  if (!a.start) return { ...next, paused: true };
  return currentStep(next) ? { ...next, paused: false } : goNext(present(next), c);
}

/* ---------- the reducer ---------- */

/** When the student moves, they're looking, and whatever lay over the slide goes away. */
const present = (s: LoopState): LoopState => (s.boxed || s.away ? { ...s, boxed: false, away: false } : s);

export const loop = (s: LoopState, a: LoopAction, c: LoopContext): LoopState => keepHome(s, act(s, a, c), c);

function act(s: LoopState, a: LoopAction, c: LoopContext): LoopState {
  switch (a.type) {
    case "next":
      return isLeading(s) ? goNext(present(s), c) : s;
    case "back":
      return isLeading(s) ? goBack(s, c) : s;
    case "goto":
      if (!c.nodes.some((n) => n.id === a.nodeId)) return s;
      // In Play he teaches wherever they go.
      if (a.nodeId !== s.nodeId) return arrive(present(leaveHome(s)), a.nodeId, a.teach || s.play ? "arrive" : null, c);
      if (!a.teach) return s;
      if (s.recall?.phase === "offered") return beginRecall(present(s), c);
      if (s.playing) return newAnswer(s, a.nodeId) ? settle({ ...present(s), wants: "show" }, c) : s;
      // "Go on", when they've come back. Opened on purpose, a slide they're through with is told again from its first step.
      if (s.resumes) return goOn({ ...present(s), resumes: false }, c);
      return settle({ ...present(s), wants: "start", resumes: false }, c);
    case "teaching":
      return a.on === s.teaching ? s : switchTeaching(s, a.on, c);
    case "resume":
      return goHome(present(s), c);
    case "asking":
      // A press from before the question doesn't count any more. They can still press while they wait.
      return a.on === s.asking ? s : settle({ ...(a.on ? forgetPress(s) : s), asking: a.on }, c);
    case "forget":
      return settle(forget(s, a.eventId, c), c);
    case "choose": {
      const step = currentStep(s);
      const option = step?.act?.type === "choose" ? step.act.options[a.option] : undefined;
      if (!step || !option || !s.nodeId || s.reply === "right") return s;
      const spot = { nodeId: s.nodeId, lessonId: streamOf(s, s.nodeId, step.id)!.id, stepId: step.id, at: c.now };
      const picked = {
        ...s, reply: option.right ? "right" : "wrong", picked: a.option, chosen: { ...s.chosen, [stepKey(s, s.nodeId, step.id)]: a.option }, paused: false,
        ...noteFirst(s, step, option.right, c), voiced: unsaid(s.voiced, s.nodeId, step.id, a.option), solved: option.right ? [...s.solved, solvedKey(s.nodeId, step.id)] : s.solved,
      } satisfies LoopState;
      return emit(picked, [{ type: "chose", ...spot, option: a.option, right: option.right }], s.places[s.nodeId]);
    }
    case "touched":
      return s.paused && (s.handsOn || !a.onSlide) ? s : { ...s, paused: true, handsOn: s.handsOn || a.onSlide };
    case "tap": {
      const step = currentStep(s);
      if (!step || !s.nodeId || !isAsking(s)) return s;
      const right = checkTap(step, s.targets[s.nodeId], a.n, s.told[s.nodeId]) === true;
      const spot = { nodeId: s.nodeId, lessonId: streamOf(s, s.nodeId, step.id)!.id, stepId: step.id, at: c.now };
      const tapped = {
        ...s, reply: right ? "right" : "wrong", paused: false,
        ...noteFirst(s, step, right, c), voiced: unsaid(s.voiced, s.nodeId, step.id, right ? "right" : "wrong"), solved: right ? [...s.solved, solvedKey(s.nodeId, step.id)] : s.solved,
      } satisfies LoopState;
      return emit(tapped, [{ type: "tapped", ...spot, n: a.n, right }], s.places[s.nodeId]);
    }
    case "play": {
      const finished = a.play.done && !s.finished.includes(a.nodeId) ? [...s.finished, a.nodeId] : s.finished;
      const here = a.nodeId === s.nodeId;
      return emit({ ...s, finished, paused: s.paused || here, handsOn: s.handsOn || here }, [{ type: "played", nodeId: a.nodeId, at: c.now, play: a.play }], s.places[a.nodeId] ?? null);
    }

    case "opened":
      return open(s, a, c);
    case "boxed":
      if (a.on === s.boxed) return s;
      // In Play he goes on talking while the box is open, and stops at the first key they type (touched). Once it's put away
      // without a question, he goes on from where he was, unless they had stopped him before they opened it.
      if (s.play) return a.on ? { ...forgetPress(s), boxed: true, held: s.paused } : settle({ ...s, boxed: false, held: false, paused: s.paused && (s.asking || s.held) }, c);
      return a.on ? { ...forgetPress(s), boxed: true, paused: true } : settle({ ...s, boxed: false }, c);
    case "away":
      return a.on === s.away ? s : settle({ ...s, away: a.on }, c);
    case "time":
      if (stayMs(s, c.nodes) === null || currentStep(s)?.id !== a.stepId) return s;
      return s.play ? playOn(s, c) : settle({ ...s, wants: "auto" }, c);
    case "slides":
      // The next unit is there, so this isn't the end any more. He's back at his last step, and waits for them to go on.
      return settle(s.ended && s.nodeId && whereNext(s, c.nodes, s.nodeId) ? { ...s, ended: false, playing: true, paused: s.play } : s, c);
    case "stayed":
      return a.nodeId === s.nodeId && !s.stayed ? { ...s, stayed: true } : s;
    case "late":
      // With nothing showing he goes on thinking, and begins whenever it comes. From now on "next" leads to the next slide.
      return a.nodeId === s.nodeId && s.wants && standing(s, c) === "thinking" ? { ...s, late: true, wants: currentStep(s) ? null : s.wants } : s;
    case "targets":
      return seeTargets(s, a.nodeId, a.targets);
    case "told": {
      const list = s.told[a.nodeId] ?? [];
      const isNew = (t: FrameTarget) => !list.some((o) => o.n === t.n && o.kind === t.kind && o.text === t.text && isThere(o, t));
      const added = a.targets.filter(isNew);
      return added.length ? { ...s, told: { ...s.told, [a.nodeId]: [...list, ...added] } } : s;
    }

    case "lesson":
      return settle(a.lesson.aside ? putAside(s, a.lesson, a.passed) : putLesson(s, a.lesson), c);
    case "step": {
      const lesson = [...Object.values(s.lessons), ...Object.values(s.asides).flat()].find((l) => l.id === a.lessonId);
      if (!lesson || isOver(lesson) || lesson.steps.some((x) => x.id === a.step.id)) return s;
      const grown = { ...lesson, steps: [...lesson.steps, a.step] };
      return settle(lesson.aside ? putAside(s, grown, a.passed) : { ...s, lessons: { ...s.lessons, [lesson.nodeId]: grown } }, c);
    }
    case "lessonFailed": {
      if (!a.lessonId) {
        const ended = endLesson(s, a.nodeId, false);
        return settle(a.say ? sayInstead(ended, a.nodeId, a.say) : ended, c);
      }
      // What has come of an answer can still be read, and then the lesson goes on.
      const end = (l: Lesson): Lesson => (l.id === a.lessonId && !isOver(l) ? { ...l, status: "failed" } : l);
      return settle({ ...s, asides: { ...s.asides, [a.nodeId]: (s.asides[a.nodeId] ?? []).map(end) } }, c);
    }
    case "again": {
      const lost = Object.values(s.lessons).filter((l) => l.status === "failed" && l.steps.length > 0 && !isLocal(l.id));
      return settle(Object.keys(s.lessons).reduce(unsay, { ...s, behind: { ...s.behind, ...Object.fromEntries(lost.map((l) => [l.nodeId, l.version])) } }), c);
    }
    case "lessonLost":
      return settle(endLesson(s, a.nodeId, true), c);
    case "changed":
      return settle(change(s, a.lesson, a.after), c);
    case "redrawn":
      return settle(redraw(s, a.nodeId, a.was), c);
    case "sent":
      return a.count > 0 ? { ...s, outbox: s.outbox.slice(a.count) } : s;

    case "pace":
      return a.play === s.play && a.gap === s.gap ? s : setPace(s, a, c);
    case "hold":
      if (!s.play) return s;
      if (a.on) return s.paused ? s : { ...forgetPress(s), paused: true };
      // With nothing showing, going on means beginning.
      if (!currentStep(s)) return goNext(present(s), c);
      // With only the slide they asked for left to offer, it means on with the lesson.
      if (isOffering(s, c.nodes)) return goHome({ ...present(s), paused: false }, c);
      return s.paused ? settle({ ...s, paused: false }, c) : s;
    case "voiced":
      return s.voiced[a.key] === a.word ? s : { ...s, voiced: { ...s.voiced, [a.key]: a.word } };
    case "boardClosed":
      return closeBoard(s, c);
    case "openBoard": {
      const stream = streamOf(s, a.nodeId, a.stepId), step = stream?.steps.find((x) => x.id === a.stepId);
      return { ...s, board: (stream && step && boardOf(stream, step, true)) ?? s.board };
    }

    case "look":
      return s.teaching && s.nodeId && !currentStep(s) && !s.recall ? { ...s, recall: { phase: "asking", why: "back", holds: s.resumes } } : s;
    case "askAgain":
      if (!canAskAgain(s)) return s;
      return { ...(s.recall?.phase === "going" ? close(s, [s.recall.lesson]) : s), recall: { phase: "asking", why: "end", holds: false } };
    case "recall": {
      const { stream } = a;
      // It took too long, so he isn't waiting for it any more. It's still in time while he is waiting for them, or for the lesson.
      const isLate = !s.recall && !!stream && (s.resumes || s.wants === "start");
      if (s.recall?.phase !== "asking" && !isLate) return s;
      // The lesson has begun meanwhile, or they're somewhere else: they aren't called back from there.
      if (!stream || stream.lesson.nodeId !== s.nodeId || (stream.why === "back" && currentStep(s))) return settle({ ...s, recall: null }, c);
      const offered: LoopState = { ...s, recall: { ...stream, phase: "offered" } };
      return stream.why === "end" ? beginRecall(offered, c) : { ...offered, resumes: true, ended: false, wants: null, late: false };
    }
    case "skipRecall": {
      if (s.recall?.phase !== "offered") return s;
      // They pressed something, so in Play he may talk now.
      return goOn({ ...turnDown(present(s), c), resumes: false, paused: false }, c);
    }
    case "heard":
      return s.untold.includes(a.nodeId) ? { ...s, untold: s.untold.filter((id) => id !== a.nodeId) } : s;
  }
}

/** Their first answer to this question today. One that was wrong, in the slide's own lesson, is news for the next lesson. */
function noteFirst(s: LoopState, step: LessonStep, right: boolean, c: LoopContext): Pick<LoopState, "firsts" | "untold"> {
  const nodeId = s.nodeId!, key = solvedKey(nodeId, step.id);
  if (s.firsts[key] && isToday(s.firsts[key], c)) return { firsts: s.firsts, untold: s.untold };
  const stream = streamOf(s, nodeId, step.id)!;
  const isNews = !right && !stream.aside;
  return {
    firsts: { ...s.firsts, [key]: { right, helped: hadHelp(s.cameUp[nodeId] ?? [], { lessonId: stream.id, stepId: step.id }, c.now), at: c.now } },
    untold: isNews ? [...new Set([...s.untold, nodeId])] : s.untold,
  };
}

/**
 * The board goes back to the slide. Its step's sentence was said on the board, so it isn't said again. An answer that opened a
 * board is over with it: the lesson goes on at the sentence it was on.
 */
function closeBoard(s: LoopState, c: LoopContext): LoopState {
  const open = s.board;
  if (!open) return s;
  const closed: LoopState = { ...s, board: null, voiced: { ...s.voiced, [lineKey({ nodeId: open.nodeId, stepId: open.stepId, part: "say" })]: "done" } };
  const isHere = s.nodeId === open.nodeId && currentStep(s)?.id === open.stepId;
  if (isHere && streamOf(s, open.nodeId, open.stepId)?.aside) return goHome(present(closed), c);
  return closed;
}

/** Switched off in the middle of an answer, he still finishes that. Switched on, the lesson starts where they are. */
function switchTeaching(s: LoopState, on: boolean, c: LoopContext): LoopState {
  const next: LoopState = { ...s, teaching: on, resumes: false, ended: false, recall: s.recall?.phase === "going" ? s.recall : null };
  if (currentStep(s) && currentStep(next)) return forgetPress(next);
  const idle: LoopState = { ...next, playing: false, wants: !on && s.wants === "show" ? "show" : null, reply: null, picked: null, late: false };
  const { nodeId } = s;
  if (!on || !nodeId) return settle(idle, c);
  const place = s.places[nodeId];
  if (place && s.asides[nodeId]?.some((l) => l.id === place.lessonId)) return goHome({ ...idle, home: { nodeId, stepId: whereInLesson({ ...s, home: null }, nodeId) } }, c);
  return settle({ ...idle, wants: "start" }, c);
}

/** A session is opened: for the first time, or again. */
function open(s: LoopState, a: Extract<LoopAction, { type: "opened" }>, c: LoopContext): LoopState {
  const outbox = [...(a.memory?.outbox ?? []), ...s.outbox];
  // What the server doesn't have yet is newer than what it has.
  const places: LoopState["places"] = Object.fromEntries(a.places.map((p) => [p.nodeId, p]));
  for (const { place } of outbox) if (place) places[place.nodeId] = place;
  let next: LoopState = {
    ...initialLoop, teaching: a.teaching, places, seen: { ...a.memory?.seen }, spared: { ...a.memory?.spared }, outbox, boxed: s.boxed, away: s.away, targets: s.targets, told: { ...a.memory?.told, ...s.told },
    play: s.play, gap: s.gap, paused: s.play, cameUp: { ...a.memory?.cameUp }, firsts: Object.fromEntries(Object.entries(a.memory?.firsts ?? {}).filter(([, x]) => isToday(x, c))), chosen: { ...a.memory?.chosen },
  };
  const asides: LoopState["asides"] = {};
  for (const l of a.lessons) if (l.aside) (asides[l.nodeId] ??= []).push(l);
  next = { ...next, asides, closed: Object.values(asides).flatMap((list) => {
    const closed = a.memory?.closed, going = a.memory?.recall?.phase === "going" ? a.memory.recall.lesson.id : null;
    // Without a record of what is over, only the one they were reading goes on. Questions that came back and never began
    // aren't an answer to anything: he offers them, or nobody hears of them.
    const open = list.findLast((l) => l.steps.length && (closed ? !closed.includes(l.id) && (!isRecall(l) || l.id === going) : places[l.nodeId]?.lessonId === l.id));
    return list.filter((l) => l !== open).map((l) => l.id);
  }) };
  for (const lesson of a.lessons) if (lesson.status !== "failed" && !lesson.aside) next = setLesson(next, withSpared(next, lesson));
  for (const { nodeId, lessonId, stepId } of Object.values(places)) {
    const answer = asides[nodeId]?.find((l) => l.id === lessonId);
    if (!answer || next.seen[nodeId]?.includes(stepId)) continue;
    // Without a record of what they've seen, it's everything before their place: the lesson up to where they asked, and the answer.
    const upTo = (l: Lesson | undefined, id?: string | null) => l?.steps.slice(0, l.steps.findIndex((x) => x.id === id) + 1).map((x) => x.id) ?? [];
    next = { ...next, seen: { ...next.seen, [nodeId]: [...upTo(next.lessons[nodeId], answer.aside!.after), ...upTo(answer, stepId)] } };
  }
  const home = a.memory?.home;
  if (home && c.nodes.some((n) => n.id === home.nodeId)) next = { ...next, home };
  // Questions that came back and are still open on this slide go on.
  const was = a.memory?.recall;
  const goesOn = was?.phase === "going" && was.lesson.nodeId === a.nodeId && !!asides[was.lesson.nodeId]?.some((l) => l.id === was.lesson.id && !next.closed.includes(l.id));
  if (a.teaching && a.nodeId && a.fresh) return arrive(next, a.nodeId, "arrive", c);
  if (a.teaching && a.nodeId && a.begins && !next.places[a.nodeId] && !next.seen[a.nodeId]?.length) {
    // Set before the lesson is asked for, so that it doesn't begin first.
    const s: LoopState = a.begins.due ? { ...next, recall: { phase: "asking", why: "back", holds: true } } : next;
    return settle({ ...arrive(s, a.nodeId, null, c), recall: s.recall, wants: a.begins.pressed && !a.begins.due ? "press" : "start" }, c);
  }
  if (goesOn) next = { ...next, recall: was };
  next = { ...next, nodeId: a.nodeId };
  // There is nothing to go on with: he says that they're through, as he did when they were.
  if (a.nodeId && a.teaching && !goesOn && isAtEnd(next, a.nodeId) && !whereNext(next, c.nodes, a.nodeId)) return { ...next, ended: true };
  // With teaching off he only offers to go on with an answer.
  const rest = a.nodeId ? openAside(next, a.nodeId)?.steps.at(-1) : undefined;
  return { ...next, resumes: !!a.nodeId && (a.teaching || (!!rest && !next.seen[a.nodeId]?.includes(rest.id))) };
}

function seeTargets(s: LoopState, nodeId: string, targets: FrameTarget[]): LoopState {
  const next = { ...s, targets: { ...s.targets, [nodeId]: targets } };
  // The step was already showing when the slide said what is on it. Now we know where the cursor went.
  const last = s.outbox.at(-1);
  const event = last?.events.at(-1);
  const step = currentStep(next);
  if (!last || !step || event?.type !== "step" || event.nodeId !== nodeId || event.stepId !== step.id || event.target) return next;
  const target = aimOf(step, targets, s.told[nodeId]).at?.bbox ?? null;
  return target ? { ...next, outbox: [...s.outbox.slice(0, -1), { ...last, events: [...last.events.slice(0, -1), { ...event, target }] }] } : next;
}

/* ---------- what the store has to do ---------- */

/** Slides whose lesson is worth asking for now, the most urgent first. */
export function lessonsToAsk(s: LoopState, c: LoopContext): string[] {
  if (!s.teaching || !s.nodeId) return [];
  const needs = (id: string) => isReady(c, id) && (!s.lessons[id] || !isOver(s.lessons[id]) || id in s.behind);
  const ids: string[] = needs(s.nodeId) && (s.playing || s.wants || s.stayed || s.recall?.phase === "offered") ? [s.nodeId] : [];
  const here = s.lessons[s.nodeId];
  const ahead = s.stayed && here && isOver(here) ? whereNext(s, c.nodes, s.nodeId)?.nodeId : null;
  return ahead && (needs(ahead) || mustHear(s, ahead)) ? [...ids, ahead] : ids;
}

/** The next slide's lesson is written, nobody has begun it, and it doesn't know yet what went wrong here (lib/recall/opening.ts). */
function mustHear(s: LoopState, ahead: string): boolean {
  const there = s.lessons[ahead];
  return s.untold.includes(s.nodeId!) && !!there && isOver(there) && there.steps.length > 0 && !isLocal(there.id) && !s.seen[ahead]?.length;
}
