// Lessons: who writes them, when, and how they change. Code keeps the order of things here, and the model only writes steps.
import { and, eq } from "drizzle-orm";
import { db, events, first, nodes } from "../db";
import { isLeased, sleep, withLease } from "../db/shared";
import { isGame } from "../formats";
import { newId } from "../ids";
import { getPrefs, ownerOfSession } from "../prefs";
import { lessonUser, reviewUser, type LessonSlide } from "../prompts/build";
import { affinityKey, getSession, readyNode, systemFor, type NodeRow, type SessionRow } from "../sessions";
import type { Lesson, LessonRequest, LessonStep, LessonStreamEvent, Target } from "../types";
import { playable, type Doing } from "./acts";
import { inOrder, type AgentContext } from "./context";
import { writeSteps, type Ahead, type NewStep } from "./lesson";
import { changedBy, currentLesson, lastRound, saveLesson, seenSteps, stepIds, type SoFar } from "./lesson-store";

const MAX_STEPS = 8;
/** On a quiz or game: what it's about and what to do. */
const MAX_GAME_STEPS = 2;
/** What is said about a game that was played. */
const MAX_ADDED = 4;

type Tell = (e: LessonStreamEvent) => void;
interface Writer {
  /** null until there is something to show. */
  lesson: Lesson | null;
  listeners: Set<Tell>;
  /** Never rejects. */
  done: Promise<void>;
}
// One writer for each slide, across route bundles and hot reloads. Across servers, a writer holds a lease on the slide's
// lesson (lib/db/shared.ts): a request on another server waits for it to be let go and gets the lesson as it was left.
const writers = ((globalThis as unknown as { __learneaseWriters?: Map<string, Writer> }).__learneaseWriters ??= new Map());

export interface LessonRun {
  /** Settles when the lesson is finished and saved. Never rejects. */
  finished: Promise<void>;
}

const quietly = (tell: Tell): Tell => (e) => {
  try { tell(e); } catch { /* the client is gone; the work goes on */ }
};

/** Throws an HttpError before anything starts. */
export async function teach(sessionId: string, request: LessonRequest, emit: Tell): Promise<LessonRun> {
  const session = await getSession(sessionId);
  const node = await readyNode(sessionId, request.nodeId);
  const tell = quietly(emit);
  return { finished: request.reason === "played" ? afterPlay(session, node, request.targets, tell) : open(session, node, request.targets, tell) };
}

function join(writer: Writer, tell: Tell): Promise<void> {
  if (writer.lesson) tell({ type: "lesson.started", lesson: writer.lesson });
  writer.listeners.add(tell);
  return writer.done;
}

async function open(session: SessionRow, node: NodeRow, targets: Target[], tell: Tell): Promise<void> {
  const running = writers.get(node.id);
  if (running) return join(running, tell);
  const have = await currentLesson(node.id);
  if (have?.status === "ready") {
    tell({ type: "lesson.ready", lesson: have });
    return;
  }
  const playing = isGame(node.template);
  const about = await aboutSlide(node);
  // Another request may have started writing it while this one read: then it is that one's.
  if (writers.has(node.id)) return open(session, node, targets, tell);
  return write(session, node, tell, {
    role: "lesson", user: lessonUser({ ...about, targets, playing }), rules: { targets, playing }, max: playing ? MAX_GAME_STEPS : MAX_STEPS,
  }, { id: newId("l"), nodeId: node.id, version: 1, status: "writing", steps: [] }, null, async () => (await currentLesson(node.id))?.status === "ready");
}

/** Goes through what went wrong. Asking twice about the same round gives the same lesson back. */
async function afterPlay(session: SessionRow, node: NodeRow, targets: Target[], tell: Tell): Promise<void> {
  for (let running; (running = writers.get(node.id)); ) {
    if (running.lesson?.version !== 1) return join(running, tell); // someone else asked first
    await running.done;
  }
  const have = await currentLesson(node.id);
  const round = await lastRound(session.id, node.id);
  const cause = round && `played:${round.id}`;
  if (have?.status === "ready" && (!round || await changedBy(have.id, cause!))) return tell({ type: "lesson.ready", lesson: have });
  if (!round) return tell({ type: "lesson.failed", nodeId: node.id });

  // The steps they never got to say how to play, and that's over.
  const seen = have ? await seenSteps(session.id, have) : new Set<string>();
  const steps = have?.steps.slice(0, have.steps.findLastIndex((s) => seen.has(s.id)) + 1) ?? [];
  const about = await aboutSlide(node);
  // Another request may have started a writer while this one read: go by that one, as above.
  if (writers.has(node.id)) return afterPlay(session, node, targets, tell);
  return write(session, node, tell, {
    role: "lesson_change", user: reviewUser({ ...about, targets, html: node.html, plays: round.plays }), rules: { targets, playing: false }, max: MAX_ADDED,
  }, { id: have?.id ?? newId("l"), nodeId: node.id, version: (have?.version ?? 0) + 1, status: "writing", steps }, cause,
  async () => !!have && await changedBy(have.id, cause!));
}

/**
 * Adds steps to `lesson` while the model writes them. A new lesson is announced at once, a changed one with its first new step.
 * `done`: whether another server has written it meanwhile, asked once this one holds the slide's lesson.
 */
function write(
  session: SessionRow, node: NodeRow, tell: Tell, call: Omit<Parameters<typeof writeSteps>[1], "label">, start: Lesson, cause: string | null,
  done: () => Promise<boolean>,
): Promise<void> {
  const writer: Writer = { lesson: null, listeners: new Set([tell]), done: Promise.resolve() };
  // A copy: whoever joins while this is being told has it already, in the lesson they got.
  const all: Tell = (e) => [...writer.listeners].forEach((l) => l(e));
  const isNew = start.version === 1;
  const set = async (lesson: Lesson) => {
    const first = !writer.lesson;
    writer.lesson = lesson;
    await saveLesson(session.id, lesson, cause);
    if (first) all({ type: "lesson.started", lesson: start });
  };
  const ready = async () => {
    const lesson = await currentLesson(node.id);
    all(lesson?.status === "ready" ? { type: "lesson.ready", lesson } : { type: "lesson.failed", nodeId: node.id });
  };
  // Registered at once, before anything is read, so a second request for this slide joins this writer.
  writer.done = (async () => {
    const key = `lesson:${node.id}`;
    const wrote = await withLease(key, async () => {
      if (await done()) return ready();
      await writeAll();
    });
    if (wrote) return;
    // Another server is writing it: wait for that, then tell what it wrote.
    while (await isLeased(key)) await sleep(400);
    await ready();
  })()
    .catch((e) => {
      console.error(`lesson on slide ${node.label} failed:`, e);
      all({ type: "lesson.failed", nodeId: node.id });
    })
    .finally(() => writers.delete(node.id));
  writers.set(node.id, writer);
  return writer.done;

  async function writeAll() {
    const nextId = await stepIds(start.id);
    const { off } = await getPrefs(session.ownerId); // a lesson can ask and offer, but only a question starts a slide or leads to another one
    if (isNew) await set(start);
    // The steps are saved and told one at a time, in the order they came.
    const steps = inOrder();
    const onStep = (written: NewStep) => steps.add(async () => {
      const step: LessonStep = { id: nextId(), detour: false, ...(await playable(written, { isOn: (f) => !off.includes(f) })) };
      await set({ ...(writer.lesson ?? start), steps: [...(writer.lesson ?? start).steps, step] });
      all({ type: "lesson.step", lessonId: start.id, step });
    });
    await writeSteps(await callFor(session), { ...call, label: node.label }, onStep);
    await steps.done();
    // Steps from a call that broke off stay: the student may be looking at them.
    const lesson = writer.lesson;
    if (lesson && lesson.steps.length > start.steps.length) {
      await set({ ...lesson, status: "ready" });
      all({ type: "lesson.ready", lesson: writer.lesson! });
    } else {
      if (isNew) await saveLesson(session.id, { ...start, status: "failed" }, cause);
      all({ type: "lesson.failed", nodeId: node.id });
    }
  }
}

const callFor = async (session: SessionRow): Promise<AgentContext["call"]> => ({
  system: await systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion,
});

/* ---------- what the writer is told about a slide ---------- */

/** Where "next" leads after the last step: see "Moving around" in docs/TEACHING.md. */
async function whatComesNext(node: NodeRow): Promise<string | null> {
  const here = await db.select().from(nodes).where(and(eq(nodes.sessionId, node.sessionId), eq(nodes.status, "ready")));
  const next = here.filter((n) => n.kind === node.kind && n.parentId === node.parentId && n.order > node.order).sort((a, b) => a.order - b.order)[0];
  if (next) return `Slide ${next.label}: ${next.title}`;
  const from = here.find((n) => n.id === node.parentId);
  return from ? `back to Slide ${from.label}: ${from.title}, where the lesson goes on` : null;
}

export async function aboutSlide(node: NodeRow): Promise<LessonSlide> {
  const ask = node.eventId ? (await first(db.select({ ask: events.ask }).from(events).where(eq(events.id, node.eventId)).limit(1)))?.ask : undefined;
  return {
    label: node.label, title: node.title, next: await whatComesNext(node),
    madeFor: ask ? { question: ask.question, preset: ask.preset, format: ask.format } : null,
    lang: node.html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null, wishes: (await getPrefs(await ownerOfSession(node.sessionId))).wishes ?? null,
  };
}

/* ---------- a question changes the lesson ---------- */

/**
 * Takes out the steps still to come that an answer has made needless, or puts new ones in place of all of them. `asked`: where
 * the question found them. null when nothing changes, or when the lesson wasn't there as a whole yet.
 */
export async function changeAhead(
  sessionId: string, eventId: string, asked: SoFar, { said, rest }: Ahead, isOn: Doing["isOn"],
): Promise<{ lesson: Lesson; after: string } | null> {
  const { after, ahead } = asked;
  const now = asked.lesson && await currentLesson(asked.lesson.nodeId);
  if (!after || !ahead.length || now?.status !== "ready" || asked.lesson?.status !== "ready" || now.id !== asked.lesson.id) return null;
  // The last step leads on to the next slide, so only a new ending can take its place.
  const over = rest.length ? ahead : ahead.filter((s) => said.includes(s.id) && s.id !== now.steps.at(-1)!.id);
  // The student may have moved on since the call began. Whatever they've seen by now stays.
  const seen = (await seenSteps(sessionId, now)).add(after);
  const gone = new Set(over.filter((s) => !seen.has(s.id)).map((s) => s.id));
  if (!gone.size && !rest.length) return null;
  const nextId = await stepIds(now.id);
  const added: LessonStep[] = [];
  for (const s of rest) added.push({ id: nextId(), detour: false, ...(await playable(s, { isOn })) });
  const lesson: Lesson = { ...now, version: now.version + 1, steps: [...now.steps.filter((s) => !gone.has(s.id)), ...added] };
  await saveLesson(sessionId, lesson, eventId);
  return { lesson, after };
}
