// Lessons: who writes them, when, and how they change. Code keeps the order of things here, and the model only writes steps.
import { and, eq } from "drizzle-orm";
import { db, events, nodes } from "../db";
import { isGame } from "../formats";
import { newId } from "../ids";
import { changeUser, lessonUser, reviewUser, type LessonSlide, type Pictured } from "../prompts/build";
import { affinityKey, getSession, readyNode, systemFor, type NodeRow, type SessionRow } from "../sessions";
import type { AskEvent, Lesson, LessonRequest, LessonStep, LessonStreamEvent, Target } from "../types";
import type { AgentContext } from "./context";
import { writeSteps, type NewStep } from "./lesson";
import { changedBy, currentLesson, lastRound, saveLesson, seenSteps, stepIds } from "./lesson-store";

const MAX_STEPS = 8;
/** On a quiz or game: what it's about and what to do. */
const MAX_GAME_STEPS = 2;
/** What a question adds, and what is said about a game that was played. */
const MAX_ADDED = 4;

type Tell = (e: LessonStreamEvent) => void;
interface Writer {
  /** null until there is something to show. */
  lesson: Lesson | null;
  listeners: Set<Tell>;
  /** Never rejects. */
  done: Promise<void>;
}
// One writer for each slide, across route bundles and hot reloads.
const writers = ((globalThis as unknown as { __learneaseWriters?: Map<string, Writer> }).__learneaseWriters ??= new Map());

export interface LessonRun {
  /** Settles when the lesson is finished and saved. Never rejects. */
  finished: Promise<void>;
}

const quietly = (tell: Tell): Tell => (e) => {
  try { tell(e); } catch { /* the client is gone; the work goes on */ }
};

/** Throws an HttpError before anything starts. */
export function teach(sessionId: string, request: LessonRequest, emit: Tell): LessonRun {
  const session = getSession(sessionId);
  const node = readyNode(sessionId, request.nodeId);
  const tell = quietly(emit);
  return { finished: request.reason === "played" ? afterPlay(session, node, request.targets, tell) : open(session, node, request.targets, tell) };
}

function join(writer: Writer, tell: Tell): Promise<void> {
  if (writer.lesson) tell({ type: "lesson.started", lesson: writer.lesson });
  writer.listeners.add(tell);
  return writer.done;
}

function open(session: SessionRow, node: NodeRow, targets: Target[], tell: Tell): Promise<void> {
  const running = writers.get(node.id);
  if (running) return join(running, tell);
  const have = currentLesson(node.id);
  if (have?.status === "ready") {
    tell({ type: "lesson.ready", lesson: have });
    return Promise.resolve();
  }
  const playing = isGame(node.template);
  return write(session, node, tell, {
    role: "lesson", user: lessonUser({ ...aboutSlide(node), targets, playing }), rules: { targets, playing }, max: playing ? MAX_GAME_STEPS : MAX_STEPS,
  }, { id: newId("l"), nodeId: node.id, version: 1, status: "writing", steps: [] });
}

/** Goes through what went wrong. Asking twice about the same round gives the same lesson back. */
async function afterPlay(session: SessionRow, node: NodeRow, targets: Target[], tell: Tell): Promise<void> {
  for (let running; (running = writers.get(node.id)); ) {
    if (running.lesson?.version !== 1) return join(running, tell); // someone else asked first
    await running.done;
  }
  const have = currentLesson(node.id);
  const round = lastRound(session.id, node.id);
  const cause = round && `played:${round.id}`;
  if (have?.status === "ready" && (!round || changedBy(have.id, cause!))) return tell({ type: "lesson.ready", lesson: have });
  if (!round) return tell({ type: "lesson.failed", nodeId: node.id });

  // The steps they never got to say how to play, and that's over.
  const seen = have ? seenSteps(session.id, have) : new Set<string>();
  const steps = have?.steps.slice(0, have.steps.findLastIndex((s) => seen.has(s.id)) + 1) ?? [];
  return write(session, node, tell, {
    role: "lesson_change", user: reviewUser({ ...aboutSlide(node), targets, html: node.html, plays: round.plays }), rules: { targets, playing: false }, max: MAX_ADDED,
  }, { id: have?.id ?? newId("l"), nodeId: node.id, version: (have?.version ?? 0) + 1, status: "writing", steps }, cause);
}

/** Adds steps to `lesson` while the model writes them. A new lesson is announced at once, a changed one with its first new step. */
function write(
  session: SessionRow, node: NodeRow, tell: Tell, call: Omit<Parameters<typeof writeSteps>[1], "label">, start: Lesson, cause: string | null = null,
): Promise<void> {
  const writer: Writer = { lesson: null, listeners: new Set([tell]), done: Promise.resolve() };
  // A copy: whoever joins while this is being told has it already, in the lesson they got.
  const all: Tell = (e) => [...writer.listeners].forEach((l) => l(e));
  const isNew = start.version === 1;
  const nextId = stepIds(start.id);
  const set = (lesson: Lesson) => {
    const first = !writer.lesson;
    writer.lesson = lesson;
    saveLesson(session.id, lesson, cause);
    if (first) all({ type: "lesson.started", lesson: start });
  };
  if (isNew) set(start);
  const onStep = (written: NewStep) => {
    const step: LessonStep = { id: nextId(), detour: false, ...written };
    set({ ...(writer.lesson ?? start), steps: [...(writer.lesson ?? start).steps, step] });
    all({ type: "lesson.step", lessonId: start.id, step });
  };
  writer.done = writeSteps(callFor(session), { ...call, label: node.label }, onStep)
    .then(() => {
      // Steps from a call that broke off stay: the student may be looking at them.
      const lesson = writer.lesson;
      if (lesson && lesson.steps.length > start.steps.length) {
        set({ ...lesson, status: "ready" });
        all({ type: "lesson.ready", lesson: writer.lesson! });
      } else {
        if (isNew) saveLesson(session.id, { ...start, status: "failed" }, cause);
        all({ type: "lesson.failed", nodeId: node.id });
      }
    })
    .catch((e) => {
      console.error(`lesson on slide ${node.label} failed:`, e);
      all({ type: "lesson.failed", nodeId: node.id });
    })
    .finally(() => writers.delete(node.id));
  writers.set(node.id, writer);
  return writer.done;
}

const callFor = (session: SessionRow): AgentContext["call"] => ({
  system: systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion,
});

/* ---------- what the writer is told about a slide ---------- */

/** Where "next" leads after the last step: see "Moving around" in docs/TEACHING.md. */
function whatComesNext(node: NodeRow): string | null {
  const here = db.select().from(nodes).where(and(eq(nodes.sessionId, node.sessionId), eq(nodes.status, "ready"))).all();
  const next = here.filter((n) => n.kind === node.kind && n.parentId === node.parentId && n.order > node.order).sort((a, b) => a.order - b.order)[0];
  if (next) return `Slide ${next.label}: ${next.title}`;
  const from = here.find((n) => n.id === node.parentId);
  return from ? `back to Slide ${from.label}: ${from.title}, where the lesson goes on` : null;
}

function aboutSlide(node: NodeRow): LessonSlide {
  const ask = node.eventId ? db.select({ ask: events.ask }).from(events).where(eq(events.id, node.eventId)).get()?.ask : undefined;
  return {
    label: node.label, title: node.title, next: whatComesNext(node),
    madeFor: ask ? { question: ask.question, preset: ask.preset, format: ask.format } : null,
    lang: node.html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null,
  };
}

/* ---------- a question changes the lesson ---------- */

/** The lesson a question was asked in, and the step they were on. null when the teaching was off or hadn't started there. */
export function askedDuring(ask: AskEvent): { lesson: Lesson; step: LessonStep } | null {
  const lesson = ask.lesson ? currentLesson(ask.nodeId) : null;
  const step = lesson?.id === ask.lesson?.lessonId && lesson?.steps.find((s) => s.id === ask.lesson!.stepId);
  return lesson && step ? { lesson, step } : null;
}

export interface ShowRequest {
  session: SessionRow;
  node: NodeRow;
  ask: AskEvent;
  targets: Target[];
  eventId: string;
  brief: string;
  selectionText: string;
  studentQuestion: string;
  pictured: Pictured;
  ctx: AgentContext;
}

/**
 * Adds steps after the one the student is on. Steps still to come that these make needless go, and sometimes new ones take
 * the place of all of them. null when nothing usable came back: then the lesson stays as it was.
 */
export async function showOnSlide(r: ShowRequest): Promise<{ lesson: Lesson; after: string; added: LessonStep[] } | null> {
  await writers.get(r.node.id)?.done;
  const asked = askedDuring(r.ask);
  if (!asked) return null;
  const seen = () => seenSteps(r.session.id, asked.lesson).add(asked.step.id);
  const at = asked.lesson.steps.indexOf(asked.step);
  const ahead = asked.lesson.steps.slice(at + 1).filter((s) => !seen().has(s.id));

  const added: NewStep[] = [];
  const playing = isGame(r.node.template) && !lastRound(r.session.id, r.node.id);
  const { said, rest } = await r.ctx.gate(() => writeSteps(r.ctx.call, {
    role: "lesson_change", label: r.node.label, max: MAX_ADDED, rules: { targets: r.targets, playing },
    user: changeUser({
      ...aboutSlide(r.node), targets: r.targets, playing, brief: r.brief, selectionText: r.selectionText, studentQuestion: r.studentQuestion,
      pictured: r.pictured, before: asked.lesson.steps.slice(0, at), current: asked.step, ahead,
    }),
  }, (step) => added.push(step)));
  // "Bring them back" sometimes comes out as a copy of the step they come back to.
  const copied = (s: NewStep) => [...ahead, ...rest].some((next) => next.say === s.say);
  const fresh = added.filter((s) => !copied(s));
  if (!fresh.length) return null;

  // From here on nothing waits, so two questions about the same slide can't overwrite each other. The lesson may have moved
  // on since the call began: whatever the student has seen by now, or the model wasn't shown, stays.
  const now = currentLesson(r.node.id)!;
  const nextId = stepIds(now.id);
  const make = (detour: boolean) => (s: NewStep): LessonStep => ({ id: nextId(), detour, ...s });
  const i = now.steps.findIndex((s) => s.id === asked.step.id);
  // The last step leads on to the next slide, so only a new ending can take its place.
  const over = rest.length ? ahead : ahead.filter((s) => said.includes(s.id) && s !== asked.lesson.steps.at(-1));
  const gone = new Set(over.filter((s) => !seen().has(s.id)).map((s) => s.id));
  const detour = fresh.map(make(true));
  const lesson: Lesson = {
    ...now, version: now.version + 1, status: "ready",
    steps: [...now.steps.slice(0, i + 1), ...detour, ...now.steps.slice(i + 1).filter((s) => !gone.has(s.id)), ...rest.map(make(false))],
  };
  saveLesson(r.session.id, lesson, r.eventId);
  return { lesson, after: asked.step.id, added: detour };
}
