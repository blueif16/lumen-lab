// What the teaching loop needs from the world: lessons from the server, places for the cursor from the slides, the clocks,
// and a server that hears about every move. The rules are all in lib/lesson/loop.ts. This only does what they ask for.
import type { FrameHandle } from "@/components/frame/SlideFrame";
import {
  LATE_MS, lessonsToAsk, memoryOf, standing, STAYED_MS, stayMs, currentStep,
  type LoopAction, type LoopContext, type LoopMemory, type LoopState,
} from "../lesson/loop";
import type { RecallRequest, RecallStream, RecallWhy } from "../recall/types";
import type { FrameTarget, LessonStreamEvent, TrailRequest } from "../types";
import { LessonError, streamLesson } from "./ask-stream";

/** A slide that's being loaded gets this long to turn up before its lesson is asked for without knowing what's on it. */
const FRAME_MS = 4000;
/** Moves that follow each other closely go to the server together. */
const TRAIL_MS = 300;
const MAX_EVENTS = 100; // of one TrailRequest
/** The lesson doesn't wait longer than this to hear whether questions from earlier are due. */
const RECALL_MS = 1500;

/* ---------- kept in the browser ---------- */

/** shown: questions that were answered on the slide itself. The server's list doesn't say so. */
export type Memory = LoopMemory & { shown?: string[] };
const memoryKey = (sessionId: string) => `learnease:loop:${sessionId}`;
export function readMemory(sessionId: string): Memory | null {
  try {
    const value = JSON.parse(localStorage.getItem(memoryKey(sessionId)) ?? "null") as Memory | null;
    return value && typeof value.seen === "object" && Array.isArray(value.outbox) ? value : null;
  } catch {
    return null;
  }
}
function saveMemory(sessionId: string, memory: Memory) {
  try { localStorage.setItem(memoryKey(sessionId), JSON.stringify(memory)); } catch { /* private mode: only a reload without the server loses a move */ }
}

/* ---------- the trail ---------- */

/** As many moves from the front as fit in one request. It has room for one place, so it ends where the next slide begins. */
export function packTrail(outbox: TrailRequest[]): { count: number; body: TrailRequest } {
  const body: TrailRequest = { events: [], place: null };
  let count = 0;
  for (const { events, place } of outbox) {
    if (count && (body.events.length + events.length > MAX_EVENTS || (place && body.place && place.nodeId !== body.place.nodeId))) break;
    body.events.push(...events);
    body.place = place ?? body.place;
    count++;
  }
  return { count, body };
}

/* ---------- */

interface World {
  sessionId: string;
  get(): { loop: LoopState; context: LoopContext; shown: string[]; /** The companion is telling or asking something else. */ talking: boolean };
  act(action: LoopAction): void;
  /** One of the browser's connections, or null when there is none left for this slide's lesson. */
  connect(abort: AbortController, nodeId: string): (() => void) | null;
}

/** One timer that starts over when its reason changes, and not when anything else does. */
function createClock() {
  let key: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (why: string | null, ms = 0, then?: () => void) => {
    if (why === key) return;
    clearTimeout(timer);
    key = why;
    if (why !== null && then) timer = setTimeout(then, ms);
  };
}

export function createTeaching({ sessionId, get, act, connect }: World) {
  let stopped = true;
  const path = `/api/sessions/${encodeURIComponent(sessionId)}`;

  /* what's on the slides */

  /** Each with the slide as it was drawn there. One that has been changed gets another frame, and the old one knows nothing of that. */
  const frames = new Map<string, { frame: FrameHandle; html: string | undefined }>();
  const htmlOf = (nodeId: string) => get().context.nodes.find((n) => n.id === nodeId)?.html;
  const drawn = (nodeId: string): FrameHandle | null => {
    const there = frames.get(nodeId);
    return there && there.html === htmlOf(nodeId) ? there.frame : null;
  };
  const waiting = new Map<string, Set<() => void>>();
  const listing = new Map<string, Promise<FrameTarget[] | null>>();

  function frameOf(nodeId: string): Promise<FrameHandle | null> {
    const there = drawn(nodeId);
    if (there) return Promise.resolve(there);
    return new Promise((done) => {
      const all = waiting.get(nodeId) ?? new Set();
      waiting.set(nodeId, all);
      const finish = () => {
        clearTimeout(timer);
        all.delete(finish);
        done(drawn(nodeId));
      };
      const timer = setTimeout(finish, FRAME_MS);
      all.add(finish);
    });
  }

  /** null: the slide doesn't say. */
  function listTargets(nodeId: string): Promise<FrameTarget[] | null> {
    const running = listing.get(nodeId);
    if (running) return running;
    const work = (async () => {
      let frame = await frameOf(nodeId);
      let targets = frame && await frame.targets();
      // It was loaded again in the meantime, so the new one is the one to ask.
      while (frame && drawn(nodeId) !== frame) {
        frame = await frameOf(nodeId);
        targets = frame && await frame.targets();
      }
      if (!stopped && (targets || nodeId === get().loop.nodeId)) act({ type: "targets", nodeId, targets: targets ?? [] });
      return targets;
    })().finally(() => listing.delete(nodeId));
    listing.set(nodeId, work);
    return work;
  }

  function attach(nodeId: string, frame: FrameHandle | null) {
    if (!frame) {
      frames.delete(nodeId);
      return;
    }
    frames.set(nodeId, { frame, html: htmlOf(nodeId) });
    for (const done of waiting.get(nodeId) ?? []) done();
    postponed.delete(nodeId);
    const { loop } = get();
    if (nodeId === loop.nodeId || nodeId in loop.targets) void listTargets(nodeId);
    update();
  }

  /* lessons */

  /** Those on their way, and the slide as it was when each was asked for. */
  const lessons = new Map<string, { abort: AbortController; html: string | undefined }>();
  /** Quizzes and games that are over, and whose lesson hasn't heard about it yet. */
  const played = new Set<string>();
  const told = new Set<string>();

  const onLesson = (nodeId: string) => (e: LessonStreamEvent) => {
    if (stopped) return;
    if (e.type === "lesson.step") act({ type: "step", lessonId: e.lessonId, step: e.step });
    else if (e.type === "lesson.failed") act({ type: "lessonFailed", nodeId });
    else if (e.lesson.nodeId === nodeId) act({ type: "lesson", lesson: e.lesson });
  };

  async function fetchLesson(nodeId: string, reason: "open" | "played", abort: AbortController): Promise<"done" | "later"> {
    const found = get().loop.targets[nodeId] ?? await listTargets(nodeId);
    // A lesson that is written ahead can wait until it can point at things. Someone who is waiting for it can't.
    if (!found && nodeId !== get().loop.nodeId) return "later";
    if (found) act({ type: "told", nodeId, targets: found });
    const targets = (found ?? []).map(({ n, kind, text, bbox }) => ({ n, kind, text, bbox }));
    for (let second = false; !abort.signal.aborted; second = true) {
      const disconnect = connect(abort, nodeId);
      if (!disconnect) return "later";
      try {
        await streamLesson(sessionId, { nodeId, targets, reason }, { onEvent: onLesson(nodeId), signal: abort.signal });
        return "done";
      } catch (e) {
        if (abort.signal.aborted) return "later";
        if (second || (e instanceof LessonError && e.final)) {
          if (!stopped) act({ type: "lessonLost", nodeId });
          return "done";
        }
      } finally {
        disconnect();
      }
      await new Promise((next) => setTimeout(next, 700));
    }
    return "later";
  }

  /** Slides that couldn't be asked about just now. Something has to change before it's worth another try. */
  const postponed = new Set<string>();

  function startLesson(nodeId: string, reason: "open" | "played") {
    const abort = new AbortController(), mine = { abort, html: htmlOf(nodeId) };
    lessons.set(nodeId, mine);
    // Whatever went wrong until now is on the server, and the lesson that comes back has heard it (lib/recall/opening.ts).
    const news = nodeId === get().loop.nodeId ? [] : get().loop.untold;
    void fetchLesson(nodeId, reason, abort).then((how) => {
      if (lessons.get(nodeId) !== mine) return; // the page was left, and maybe opened again, or the slide was corrected
      lessons.delete(nodeId);
      if (how === "later") {
        postponed.add(nodeId);
        if (reason === "played") played.add(nodeId);
      } else {
        postponed.clear();
        for (const id of news) if (!stopped) act({ type: "heard", nodeId: id });
      }
      if (!stopped) update();
    });
  }

  function askForLessons() {
    const { loop, context } = get();
    // The slide has been corrected since, so what is on its way is about the false one.
    for (const [id, { abort, html }] of lessons) if (html !== htmlOf(id)) {
      abort.abort();
      lessons.delete(id);
    }
    // The lesson ahead takes up what they got wrong here, so the server has to have that first. It takes a moment.
    const untold = loop.outbox.some((x) => x.events.some((e) => (e.type === "chose" || e.type === "tapped") && !e.right));
    for (const id of lessonsToAsk(loop, context)) if (!lessons.has(id) && !postponed.has(id) && !(untold && id !== loop.nodeId)) startLesson(id, "open");
    for (const id of loop.finished) if (!told.has(id)) {
      told.add(id);
      if (loop.teaching) played.add(id);
    }
    // What went wrong is in the moves, so the server has to have those first.
    const unsent = (id: string) => loop.outbox.some((x) => x.events.some((e) => e.type === "played" && e.nodeId === id));
    for (const id of [...played]) if (!unsent(id) && !lessons.has(id) && !postponed.has(id)) {
      played.delete(id);
      startLesson(id, "played");
    }
  }

  /* questions that come back */

  let looking: { why: RecallWhy; abort: AbortController } | null = null;
  /**
   * Asks once for each time the loop wants to know. The lesson waits RECALL_MS for it and no longer. An answer that comes later
   * is still good while nothing has begun.
   */
  function lookForDue() {
    const { recall, nodeId } = get().loop;
    if (recall?.phase !== "asking" || !nodeId || looking?.why === recall.why) return;
    looking?.abort.abort();
    const mine = looking = { why: recall.why, abort: new AbortController() };
    const body: RecallRequest = { nodeId, why: mine.why, midnight: new Date().setHours(0, 0, 0, 0) };
    // They asked for the ones at the end themselves, so nothing else is waiting.
    const timer = mine.why === "back" ? setTimeout(() => { if (!stopped) act({ type: "recall", stream: null }); }, RECALL_MS) : undefined;
    void fetch(`${path}/recall`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: mine.abort.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as { stream?: RecallStream | null }).stream ?? null : null)).catch(() => null)
      .then((stream) => {
        clearTimeout(timer);
        if (looking !== mine) return;
        looking = null;
        if (!stopped) act({ type: "recall", stream });
      });
  }

  /* the server hears about every move */

  let sending: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  function sendTrail() {
    if (sending || stopped || !get().loop.outbox.length) return;
    sending = setTimeout(async () => {
      const { count, body } = packTrail(get().loop.outbox);
      const status = await fetch(`${path}/trail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true })
        .then((res) => res.status, () => 0);
      sending = null;
      // One it can't read won't get better by sending it again, and the moves after it still have to get there.
      const refused = status >= 400 && status < 500 && status !== 408 && status !== 429;
      if (refused) console.warn(`The server didn't take ${count} moves (${status})`);
      const done = refused || (status >= 200 && status < 300);
      failures = done ? 0 : failures + 1;
      if (done) act({ type: "sent", count });
      else sendTrail();
    }, failures ? Math.min(1000 * 2 ** (failures - 1), 30_000) : TRAIL_MS);
  }

  /* after every change */

  const auto = createClock();
  const late = createClock();
  const stayed = createClock();
  let here: string | null = null;
  let hasLooked = false;
  let saved: unknown[] = [];

  function update() {
    if (!hasLooked && !stopped && get().loop.nodeId) {
      // Once for every time the course is opened. The loop knows whether there's room for it.
      hasLooked = true;
      act({ type: "look" });
    }
    const { loop, context, shown, talking } = get();
    const { nodeId } = loop;
    // Nothing is open yet, and what the last visit left in the browser is still to be read.
    if (stopped || !nodeId) return;
    const step = currentStep(loop);

    const worthKeeping = [loop.seen, loop.outbox, loop.home, loop.closed, loop.recall, loop.spared, loop.cameUp, loop.firsts, loop.chosen, shown];
    if (worthKeeping.some((x, i) => x !== saved[i])) {
      saved = worthKeeping;
      saveMemory(sessionId, { ...memoryOf(loop), shown });
    }
    const moved = nodeId !== here;
    here = nodeId;
    if (moved) postponed.clear();
    // Also for a slide that was listed before: it may have changed while it was hidden and kept quiet. And also without teaching:
    // an answer points at things too.
    if ((moved || !(nodeId in loop.targets)) && !listing.has(nodeId)) void listTargets(nodeId);

    // Reading time starts once the cursor can be where it belongs. In Play his news doesn't hold him up: it stays in the bubble.
    const stay = (talking && !loop.play) || !(nodeId in loop.targets) ? null : stayMs(loop, context.nodes);
    auto(stay === null ? null : `${nodeId} ${step?.id} ${loop.reply} ${stay}`, stay ?? 0, () => act({ type: "time", stepId: step!.id }));
    // A question takes the time it takes. Only someone who has pressed "next" meanwhile isn't kept waiting.
    const isWaiting = !loop.away && (!loop.asking || loop.wants === "press") && standing(loop, context) === "thinking";
    late(isWaiting ? `${nodeId} ${step?.id}` : null, LATE_MS, () => act({ type: "late", nodeId }));
    stayed(loop.teaching && !loop.away && !loop.stayed ? nodeId : null, STAYED_MS, () => act({ type: "stayed", nodeId }));

    lookForDue();
    askForLessons();
    sendTrail();
  }

  const page = globalThis.document as Document | undefined; // there is none in the tests of the store
  const onVisible = () => act({ type: "away", on: !!page?.hidden });

  return {
    attach, update,
    frame: (nodeId: string) => frames.get(nodeId)?.frame ?? null,
    start() {
      stopped = false;
      page?.addEventListener("visibilitychange", onVisible);
      onVisible();
      update();
    },
    stop() {
      stopped = true;
      page?.removeEventListener("visibilitychange", onVisible);
      for (const clock of [auto, late, stayed]) clock(null);
      if (sending) clearTimeout(sending);
      sending = null;
      looking?.abort.abort();
      looking = null;
      for (const { abort } of lessons.values()) abort.abort();
      lessons.clear();
      postponed.clear();
      here = null;
    },
    /** A connection has become free. */
    retry() {
      postponed.clear();
      update();
    },
  };
}
