// A job thread (docs/design/board.md, "Jobs"): one call writes one widget he asked for, while he goes on talking. Its system
// prompt is the board turn's at the moment it starts, byte for byte, so it comes from the cache; what it is to write goes
// in its own message. Whatever two requests must agree on (who works on a job, how many jobs a board writes at once) is in
// the database, so it holds when requests land on different servers.
//
// The work itself is a Workflow run (./board-job-flow.ts, lib/jobs/run.ts): the page's request takes the job, starts the run
// and then follows the job's row until it is done. The run's steps are the calls of the thread (writeRound, the second one
// only when the first didn't pass the check) and, for a widget with a picture to make, finishRound. Each step works from
// the row and writes what it made back to it, so a step that is tried again after a crash does the same thing again, and a
// run outlives the request, the page and the server that started it.
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { FatalError, RetryableError } from "workflow";
import { z } from "zod";
import { appendLog, jobDoneLine, jobFailedLine, notMadeLine, readLog, repairFailedLine } from "../board/log";
import { failWidget, getBoard, isActive, jobLeases, jobOn, progressOf, putWidget, thingOn, type JobRow } from "../board/store";
import { widgetSpecSchema, type JobProgress, type JobStreamEvent, type WidgetKind, type WidgetSpec } from "../board/types";
import { boardJobs, db } from "../db";
import { dropLease, isLeased, locked, takeLease } from "../db/shared";
import { callModel } from "../model";
import { isRunning, launch } from "../jobs/run";
import { oneLine } from "../prompts/build";
import { boardSystem, jobBroken, jobChange, jobCheck, jobFirst, jobRepair, jobUser, type JobMessage } from "../prompts/board";
import { failed } from "../service";
import { affinityKey, getSession, HttpError, systemFor, type SessionRow } from "../sessions";
import { assetListMd, checkWidget, LAB_3D_MD } from "../widgets";
import { listAssets } from "../assets/store";
import { marksAsked, shapeOnly, timing } from "./board";
import { boardJobRun, pictureRun } from "./board-job-flow";
import { inOrder } from "./context";
import { JsonStream } from "./json-stream";
import { runImageJob } from "../images/job";
import { needsImage } from "../images/schema";

// COPY: what the page is told when a job can't be found, has nothing to repair, or broke down.
export const NO_JOB = "There is no such widget on this board.";
export const NOT_A_JOB = "This widget was put up as it is, so it can't be rewritten from here.";
export const NOTHING_TO_REPAIR = "This widget isn't there yet, so there's nothing to fix.";
export const JOB_FAILED = "Something went wrong while this widget was being made. Ask for it again.";
/** His log, when a job's run stopped without a widget (it broke down, or it was cut off and never came back). */
const STOPPED = "it stopped before it was done";

/** At most this many jobs write at once on one board, so his own turns always have room. */
export const MAX_WRITING = 3;
/**
 * How often a run waiting for a place, and a page following a job, look again; how often a step tells the others it is still
 * there; how long one step waits for a place before the run takes another turn; how long one request follows a job (a
 * function on Vercel may run 300 s: the page asks again when the stream ends without the widget); and how often a job whose
 * run stopped touching it is asked after in the World. Tests shorten these.
 */
export const jobTiming = { pollMs: 200, beatMs: 2_000, placeMs: 100_000, followMs: 270_000, checkMs: 5_000 };
/** A round's call stops by then: with the wait for a place before it, inside the 300 s a step's function may run. A lab takes about 45 s. */
const ROUND_MS = 150_000;

/**
 * What the page asks: {brief} writes or changes a job's widget, {error} repairs it after its frame reported the error, and {}
 * makes what is there: a job's widget from his latest brief (a page that came back after a reload), or a widget he wrote
 * himself, finished as finishWidget says.
 */
export type JobAsk = { brief?: string; error?: string };
/** What a run carries out: a brief to write, or the error to repair. */
export type RunAsk = { brief: string; error?: undefined } | { error: string; brief?: undefined };
/** One run's hold on a job: the job, and the runner the row names while the run is on it. */
export interface JobRef { boardId: string; id: string; runner: string }

/**
 * What the job writes: a widget of its kind, in the shape the board turn's widget item had. A repair first names the cause it
 * found in what it wrote, then writes the widget: without it, most rewrites came back with the same script and the same error
 * (scripts/board-repair.ts).
 */
export const jobSchema = (kind: WidgetKind, repair = false) => {
  const widget = widgetSpecSchema.extend({ kind: z.enum([kind]) });
  // Its marks are asked for as in a board turn (marksAsked): optional, they were left out.
  return marksAsked(shapeOnly(z.toJSONSchema(repair ? z.object({ cause: z.string(), widget }) : widget))) as Record<string, unknown>;
};

/** Who decides 2D or 3D: he does, in the brief. Seen Dec 20: given the 3D kit, a job made "a 2D arm drawn in the plane" 3D. */
const STAGE_RULE = "Make this lab 3D only if the brief asks for 3D. Every other lab is the 2D lab of the widget kit, and the 3D kit below is not for it.";
/**
 * A lab's job is told how to make it 3D, and which models, textures and sounds this student can use (ours and their own):
 * the brief decides whether it is 3D (docs/design/lab3d.md). It goes in the job's own first message, after the shared,
 * cached system prompt, because the asset list is each person's own.
 */
async function withStage(first: string, kind: WidgetKind, session: SessionRow): Promise<string> {
  if (kind !== "lab") return first;
  return `${first}\n\n${STAGE_RULE}\n\n${LAB_3D_MD}\n\n${assetListMd(await listAssets(session.ownerId ?? null))}`;
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const newRunner = customAlphabet("0123456789abcdefghijkmnpqrstuvwxyz", 16);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Emit = (e: JobStreamEvent) => void;
/** The page went away: following the job is over, the run goes on. */
class PageGone extends Error {}

/**
 * The one way the page gets a widget made after its item has landed. Checks what can be checked before anything is sent,
 * and throws an HttpError: the widget must be on the board, a brief or a repair needs a job's widget, and a repair a widget
 * to repair. The function it gives back starts the work, follows it with JobStreamEvents and never rejects. The work is
 * finished and saved also when the page has gone.
 */
export async function startJob(boardId: string, jobId: string, ask: JobAsk): Promise<(emit: Emit) => Promise<void>> {
  await getBoard(boardId);
  const thing = await thingOn(boardId, jobId);
  if (thing?.item.type !== "widget") throw new HttpError(404, NO_JOB);
  const job = thing.job && await jobOn(boardId, jobId);
  if (!job && (ask.brief !== undefined || ask.error !== undefined)) throw new HttpError(409, NOT_A_JOB);
  if (job && ask.error !== undefined && job.written === null) throw new HttpError(409, NOTHING_TO_REPAIR);
  const run: RunAsk = ask.error !== undefined ? { error: ask.error } : { brief: ask.brief ?? job?.brief ?? "" };
  return async (emit) => {
    const send: Emit = (e) => {
      try { emit(e); } catch { throw new PageGone(); }
    };
    try {
      if (job) await askJob(boardId, jobId, run, send);
      else await makeOwn(boardId, jobId, send);
    } catch (e) {
      if (e instanceof PageGone) return;
      console.error(`board ${boardId} job ${jobId} failed:`, e);
      try {
        emit({ type: "error", message: JOB_FAILED });
        emit({ type: "done", id: jobId });
      } catch { /* the page is gone */ }
    }
  };
}

/**
 * The labels of what a kind is made of, as its parts close: a lab's controls, a quiz's questions, the fronts of cards, the events
 * of a timeline. For the student, so nothing they are to work out is in one: a gap stays a gap, and an open place has only its
 * number. A picture has no parts.
 */
type Written = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const open = (v: unknown) => !!v && typeof v === "object" && Object.keys(v).length > 0;
export const PARTS: Partial<Record<WidgetKind, { list: string; label: (part: Written) => string | null }>> = {
  lab: { list: "data.controls", label: (c) => text(c.label) },
  quiz: { list: "data.questions", label: (q) => text(q.question) },
  flashcards: { list: "data.cards", label: (c) => text(c.front)?.replace(/\{\{.+?\}\}/g, "___") ?? null },
  steps: { list: "data.lines", label: (l) => (Array.isArray(l.wrong) && l.wrong.some((w: Written) => w?.do) ? null : text(l.do)) },
  graph: { list: "data.curves", label: (c) => text(c.label) ?? text(c.f) },
  timeline: { list: "data.events", label: (e) => text(e.name) },
  concepts: { list: "data.ideas", label: (x) => (open(x.not) ? null : text(x.name)) },
};

/**
 * What a checked spec becomes before it goes on the board: the one step between "it passed checkWidget" and "the page gets
 * it", for a job's widget and for one he wrote himself. A picture with no asset yet is made or found here (lib/images: a
 * generated one takes 15 to 20 s, a web one a second or two), and `drawing` reports that it's under way; every other widget
 * is the spec itself. A throw is a widget that couldn't be made, with the words he is told.
 */
export async function finishWidget(id: string, spec: WidgetSpec, ctx: { sessionId: string; boardId: string }, drawing: () => void): Promise<WidgetSpec> {
  if (!needsImage(spec)) return spec;
  let why = "The picture couldn't be made.";
  const made = await finishing.image(id, spec, ctx, (e) => {
    if (e.type === "progress") drawing();
    if (e.type === "failed") why = e.error;
  });
  if (!made) throw new Error(why);
  return made;
}
/** Called through here, so a test can stand in for a kind that takes time or fails, and for the image service. */
export const finishing = { widget: finishWidget, image: runImageJob };

/**
 * A widget he wrote himself has no thread: making it is finishing it, which only a picture needs. A picture is made in a run
 * of its own (pictureRun in ./board-job-flow.ts), which holds a lease on the widget while it works, so a page that asks again
 * meanwhile follows that run instead of starting another (and lib/images makes the same picture once anyway). Any other
 * widget is finished here, at once.
 */
async function makeOwn(boardId: string, id: string, emit: Emit) {
  const board = await getBoard(boardId);
  const thing = await thingOn(boardId, id);
  if (thing?.item.type !== "widget") return;
  const spec = thing.item.widget;
  if (needsImage(spec)) {
    emit({ type: "progress", id, job: { state: "writing", stage: "drawing", attempts: 1 }, title: spec.title });
    const holder = newRunner();
    if (await takeLease(pictureKey(boardId, id), PICTURE_LEASE_MS, holder)) {
      try {
        await launch(pictureRun, [boardId, id, holder]);
      } catch (e) {
        console.error(`board ${boardId} picture ${id}: its run couldn't be started`, e);
        await dropLease(pictureKey(boardId, id), holder);
        return end(emit, id, { type: "failed", id, error: JOB_FAILED });
      }
    }
    return followPicture(boardId, id, emit);
  }
  let widget: WidgetSpec;
  try {
    widget = await finishing.widget(id, spec, { sessionId: board.sessionId, boardId }, () =>
      emit({ type: "progress", id, job: { state: "writing", stage: "drawing", attempts: 1 }, title: spec.title }));
  } catch (e) {
    if (e instanceof PageGone) throw e;
    const why = oneLine((e as Error).message || String(e), 200);
    await failWidget(boardId, id, why);
    await appendLog(boardId, notMadeLine(id, why));
    return end(emit, id, { type: "failed", id, error: why });
  }
  if (widget !== spec && !(await putWidget(boardId, id, widget))) {
    emit({ type: "failed", id, error: `${id} is no longer on the board` });
  } else emit({ type: "widget", id, widget });
  emit({ type: "done", id });
}

/** The lease a picture's run holds on its widget, renewed while it works: a run that died lets go within PICTURE_LEASE_MS. */
const pictureKey = (boardId: string, id: string) => `picture:${boardId}/${id}`;
const PICTURE_LEASE_MS = 60_000;

/**
 * Follows a picture's widget until it has its picture or failed. Nobody holding the lease while it has neither: its run is
 * over without a result (it died between steps and never came back), and the widget fails as one that couldn't be made.
 */
async function followPicture(boardId: string, id: string, emit: Emit, until = Date.now() + jobTiming.followMs) {
  for (;;) {
    const working = await isLeased(pictureKey(boardId, id));
    const thing = await thingOn(boardId, id);
    if (thing?.item.type !== "widget") return end(emit, id, { type: "failed", id, error: goneLine(id) });
    if (thing.status === "failed") return end(emit, id, { type: "failed", id, error: thing.error ?? JOB_FAILED });
    if (!needsImage(thing.item.widget)) return end(emit, id, { type: "widget", id, widget: thing.item.widget });
    if (!working) {
      console.error(`board ${boardId} picture ${id}: its run is over, and the picture wasn't made`);
      await failWidget(boardId, id, JOB_FAILED);
      await appendLog(boardId, notMadeLine(id, STOPPED));
      return end(emit, id, { type: "failed", id, error: JOB_FAILED });
    }
    if (Date.now() > until) return;
    await sleep(jobTiming.pollMs);
  }
}

/**
 * The step of a picture's run: the picture is made (or found on the web) and put on the board, or the widget fails with
 * the line he is told. Tried again after a crash it picks up the picture's task where it was (lib/images/resolve.ts).
 */
export async function makePicture(boardId: string, id: string, holder: string): Promise<void> {
  const key = pictureKey(boardId, id);
  const renew = setInterval(() => takeLease(key, PICTURE_LEASE_MS, holder).catch((e: unknown) => console.error(`[lease] ${key}:`, e)), PICTURE_LEASE_MS / 4);
  renew.unref?.();
  try {
    await takeLease(key, PICTURE_LEASE_MS, holder);
    const thing = await thingOn(boardId, id);
    if (thing?.item.type !== "widget" || !needsImage(thing.item.widget)) return;
    const { sessionId } = await getBoard(boardId);
    let widget: WidgetSpec;
    try {
      widget = await finishing.widget(id, thing.item.widget, { sessionId, boardId }, () => {});
    } catch (e) {
      const why = oneLine((e as Error).message || String(e), 200);
      await failWidget(boardId, id, why);
      await appendLog(boardId, notMadeLine(id, why));
      return;
    }
    await putWidget(boardId, id, widget);
  } finally {
    clearInterval(renew);
    await dropLease(key, holder);
  }
}

/** A picture's run broke down for good: the widget says so, and so does his log. */
export async function failPicture(boardId: string, id: string, holder: string, reason: string): Promise<void> {
  console.error(`board ${boardId} picture ${id}: its run stopped: ${reason}`);
  const thing = await thingOn(boardId, id);
  if (thing?.item.type === "widget" && thing.status !== "failed" && needsImage(thing.item.widget)) {
    await failWidget(boardId, id, JOB_FAILED);
    await appendLog(boardId, notMadeLine(id, STOPPED));
  }
  await dropLease(pictureKey(boardId, id), holder);
}

/* ---------- the page's request: take the job, start its run, follow it ---------- */

const at = (boardId: string, id: string) => and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, id));
const mine = (r: JobRef) => and(at(r.boardId, r.id), eq(boardJobs.runner, r.runner));
/** The job is no longer on the board, or no longer a job's: what a run would write has nowhere to go. */
const goneLine = (id: string) => `${id} is no longer on the board`;

function end(emit: Emit, id: string, e: JobStreamEvent) {
  emit(e);
  emit({ type: "done", id });
}

/**
 * Takes the job for a new run and starts it, or follows the run that is on it now when that one writes what is asked (the
 * same brief, or a repair of what it is writing). A run on another brief is waited for first, as before: what it writes is
 * the thread the new brief goes on from.
 */
async function askJob(boardId: string, id: string, ask: RunAsk, emit: Emit) {
  const ref: JobRef = { boardId, id, runner: newRunner() };
  let from = 0;
  const until = Date.now() + jobTiming.followMs;
  for (;;) {
    let job = await jobOn(boardId, id);
    if (!job || !(await thingOn(boardId, id))?.job) return end(emit, id, { type: "failed", id, error: goneLine(id) });
    if (isActive(job)) {
      if (ask.error !== undefined || ask.brief === job.written) return follow(boardId, id, emit, until);
      emit({ type: "progress", id, job: progressOf(job) });
      while (job && isActive(job)) {
        if (Date.now() > until) return;
        await sleep(jobTiming.pollMs);
        job = await jobOn(boardId, id);
      }
      if (!job) return end(emit, id, { type: "failed", id, error: goneLine(id) });
      continue;
    }
    // Nothing new to write: the widget it has came from this very brief.
    if (ask.brief !== undefined && job.state === "ready" && job.written === ask.brief && await answerFrom(boardId, id, job, emit)) return;
    if (ask.error !== undefined && job.repairs >= 1) {
      await giveUp({ boardId, id, runner: null }, ask, ask.error, null);
      return end(emit, id, { type: "failed", id, error: ask.error });
    }
    const now = Date.now();
    const took = await db.update(boardJobs).set({
      runner: ref.runner, runId: null, state: "waiting", stage: null, attempts: 0, parts: null, queuedAt: now, updatedAt: now,
      // A brief makes a new widget, which may be repaired once again.
      ...(ask.brief !== undefined ? { written: ask.brief, repairs: 0 } : { repairs: job.repairs + 1 }),
    }).where(and(at(boardId, id), sql`NOT (${boardJobs.runner} IS NOT NULL AND ((${boardJobs.state} = 'writing' AND ${boardJobs.updatedAt} > ${now - jobLeases.writingMs}) OR (${boardJobs.state} = 'waiting' AND ${boardJobs.updatedAt} > ${now - jobLeases.waitingMs})))`)).returning({ id: boardJobs.id });
    if (took.length === 1) {
      from = job.thread.length;
      break;
    }
  }
  try {
    const runId = await launch(boardJobRun, [boardId, id, ref.runner, ask, from]);
    await db.update(boardJobs).set({ runId }).where(mine(ref));
  } catch (e) {
    console.error(`board ${boardId} job ${id}: its run couldn't be started`, e);
    await giveUp(ref, ask, JOB_FAILED, null, false);
    return end(emit, id, { type: "failed", id, error: JOB_FAILED });
  }
  return follow(boardId, id, emit, until);
}

/**
 * Follows the job's row and tells the page: its progress as it changes, then the widget or why there is none. A run that has
 * stopped touching the job is asked after in the World; one that is over without a result leaves the job failed, which is
 * where a job whose run died ends up (also when nobody follows it: the next request for it finds it not active and starts
 * a new run). Ends without `done` after `until`: the page then asks again with {} and follows on from there.
 */
async function follow(boardId: string, id: string, emit: Emit, until: number) {
  let shown = "";
  let checked = 0;
  for (;;) {
    const job = await jobOn(boardId, id);
    if (!job) return end(emit, id, { type: "failed", id, error: goneLine(id) });
    if ((job.state === "ready" || job.state === "failed") && await answerFrom(boardId, id, job, emit)) return;
    if (job.state === "ready") return end(emit, id, { type: "failed", id, error: goneLine(id) });
    const now = Date.now();
    if (!job.runner) {
      // Let go without a result: the run is over, or a new brief came after it stopped. The page asks for the new one.
      if (!(await thingOn(boardId, id))) return end(emit, id, { type: "failed", id, error: goneLine(id) });
      return end(emit, id, { type: "failed", id, error: job.error ?? JOB_FAILED });
    }
    if (!isActive(job, now) && now - checked > jobTiming.checkMs) {
      checked = now;
      const runner = job.runner;
      // No run id yet: it is being started, or its start broke off in the middle. Give it the time a start takes.
      const alive = job.runId ? await isRunning(job.runId) : now - job.updatedAt < 4 * jobLeases.waitingMs;
      if (!alive) {
        console.error(`board ${boardId} job ${id}: its run ${job.runId ?? "(not started)"} is over, and the job wasn't finished`);
        await giveUp({ boardId, id, runner }, null, JOB_FAILED, null);
        continue;
      }
    }
    const parts = job.parts ?? {};
    const progress: JobStreamEvent = {
      type: "progress", id, job: progressOf(job),
      ...(parts.title !== undefined && { title: parts.title }), ...(parts.controls?.length && { controls: parts.controls }),
    };
    const key = JSON.stringify(progress);
    if (key !== shown) {
      shown = key;
      emit(progress);
    }
    if (Date.now() > until) return;
    await sleep(jobTiming.pollMs);
  }
}

/** Answers with what the job has now, when it's finished. false: it isn't, or its widget is no longer on the board. */
async function answerFrom(boardId: string, id: string, job: JobRow, emit: Emit): Promise<boolean> {
  if (job.state === "ready") {
    const thing = await thingOn(boardId, id);
    if (thing?.item.type !== "widget" || !Object.keys(thing.item.widget.data).length) return false;
    end(emit, id, { type: "widget", id, widget: thing.item.widget });
    return true;
  }
  if (job.state === "failed") {
    end(emit, id, { type: "failed", id, error: job.error ?? JOB_FAILED });
    return true;
  }
  return false;
}

/**
 * It can't give the widget that works: the job and the thing say so, and so does the log. `ref.runner` null: the job is
 * changed whoever holds it (a repair asked for twice, which never starts a run). `ask` null: the run stopped, the job doesn't
 * know why. `log` false: nothing for him to hear (a run that couldn't even be started).
 */
async function giveUp(ref: Omit<JobRef, "runner"> & { runner: string | null }, ask: RunAsk | null, error: string, rewrite: string | null, log = true): Promise<boolean> {
  const where = ref.runner ? mine(ref as JobRef) : at(ref.boardId, ref.id);
  const changed = await db.update(boardJobs).set({ state: "failed", stage: null, error, runner: null, queuedAt: null, updatedAt: Date.now() })
    .where(where).returning({ id: boardJobs.id });
  if (!changed.length) return false;
  const repair = ask?.error !== undefined;
  await failWidget(ref.boardId, ref.id, repair ? `${ask!.error} (and again after a rewrite)` : error);
  if (log) await appendLog(ref.boardId, repair ? repairFailedLine(ref.id, ask!.error!, rewrite) : jobFailedLine(ref.id, ask ? error : STOPPED));
  return true;
}

/* ---------- the run's steps (./board-job-flow.ts) ---------- */

/** What a round tells the run to do next: wait for a place again, the second call, make the picture, or nothing more. */
export type RoundNext = { next: "place" } | { next: "again"; from: number } | { next: "finish" } | { next: "end" };
const ENDED: RoundNext = { next: "end" };

/** Changes the job only while this run is still the one working on it. */
const set = async (r: JobRef, values: Partial<JobRow>) =>
  (await db.update(boardJobs).set({ ...values, updatedAt: Date.now() }).where(mine(r)).returning({ id: boardJobs.id })).length === 1;
/** The same, from a callback that can't wait: the heartbeat, and the stages as the spec is written. */
const touch = (r: JobRef, values: Partial<JobRow>) => {
  set(r, values).catch((e: unknown) => console.error(`board ${r.boardId} job ${r.id}: not saved`, e));
};

/** Runs a step's work telling the others, every beatMs, that this run is still on the job. */
async function beating<T>(r: JobRef, work: () => Promise<T>): Promise<T> {
  const beat = setInterval(() => touch(r, {}), jobTiming.beatMs);
  beat.unref?.();
  try {
    return await work();
  } finally {
    clearInterval(beat);
  }
}

/** The board's session, or a FatalError: a job whose board or session is gone can't be written, however often it's tried. */
async function sessionOf(boardId: string): Promise<SessionRow> {
  try {
    return await getSession((await getBoard(boardId)).sessionId);
  } catch (e) {
    if (e instanceof HttpError) throw new FatalError(e.message);
    throw e;
  }
}

/**
 * One call of the thread, with its checks: attempt 1 adds the run's message (the brief, a change or the repair) to the thread
 * as it was when the run took the job (`from` messages), attempt 2 goes on from the `from` messages the first left. Before
 * the first call it waits for a place among the board's jobs. A widget that passes goes on the board here unless it has a
 * picture to make, which finishRound does; the second failure gives up.
 */
export async function writeRound(r: JobRef, ask: RunAsk, attempt: 1 | 2, from: number): Promise<RoundNext> {
  return beating(r, async () => {
    let job = await jobOn(r.boardId, r.id);
    if (!job || job.runner !== r.runner || !(await thingOn(r.boardId, r.id))?.job) return gone(r);
    if (job.state === "waiting") {
      const placed = await waitForPlace(r, job.queuedAt ?? job.updatedAt);
      if (placed !== "placed") return placed === "later" ? { next: "place" } : gone(r);
      job = await jobOn(r.boardId, r.id);
      if (!job) return gone(r);
    }
    const session = await sessionOf(r.boardId);
    const system = await systemOf(r, job, session);
    const repair = ask.error !== undefined;
    let thread: JobMessage[];
    if (attempt === 1) {
      const before = job.thread.slice(0, from);
      const order = { id: r.id, kind: job.kind, title: job.title, brief: ask.brief ?? job.brief, place: job.place };
      const message = repair ? jobRepair(r.id, ask.error!) : before.length ? jobChange(r.id, order.brief) : await withStage(jobFirst(order), job.kind, session);
      thread = [...before, { role: "user", content: message }];
      await set(r, { thread });
    } else thread = job.thread.slice(0, from);
    const calls = job.calls + 1;
    if (!(await set(r, { attempts: attempt, calls, stage: null, parts: null }))) return gone(r);
    const out = await callJob(r, job.kind, system, thread, session, `${r.boardId}/${r.id}#${calls}`, repair);
    if ("spec" in out) {
      thread.push({ role: "assistant", content: out.text });
      if (!(await set(r, { thread }))) return gone(r);
      if (needsImage(out.spec)) return { next: "finish" };
      await done(r, ask, out.spec);
      return ENDED;
    }
    const why = out.issues.join("; ");
    if (out.text !== null) thread.push({ role: "assistant", content: out.text }, { role: "user", content: jobCheck(out.issues) });
    else if (out.broken) thread.push({ role: "user", content: jobBroken(out.broken) });
    if (!(await set(r, { thread, error: oneLine(why, 300) }))) return gone(r);
    if (attempt === 2) {
      await giveUp(r, ask, `it couldn't write the widget in two tries: ${why}`, why);
      return ENDED;
    }
    return { next: "again", from: thread.length };
  });
}

/** A widget that passed and has a picture to make: the spec is the thread's last reply, the picture is made, it goes up. */
export async function finishRound(r: JobRef, ask: RunAsk): Promise<void> {
  await beating(r, async () => {
    const job = await jobOn(r.boardId, r.id);
    if (!job || job.runner !== r.runner) return;
    const value = JSON.parse(job.thread.at(-1)?.content ?? "null") as unknown;
    const checked = checkWidget(ask.error !== undefined ? (value as { widget?: unknown } | null)?.widget : value);
    if (!checked.ok) throw new FatalError(`the reply that passed doesn't pass now: ${checked.issues.join("; ")}`);
    await done(r, ask, checked.spec);
  });
}

/** The run broke down (a step failed for good): the job says so, if this run still holds it. */
export async function failRun(r: JobRef, reason: string): Promise<void> {
  console.error(`board ${r.boardId} job ${r.id}: its run stopped: ${reason}`);
  await giveUp(r, null, JOB_FAILED, null);
}

/** This run no longer holds the job: it lets go of it, if it still does. */
async function gone(r: JobRef): Promise<RoundNext> {
  await db.update(boardJobs).set({ runner: null, queuedAt: null }).where(mine(r));
  return ENDED;
}

/**
 * Waits for a place among the board's jobs: fewer than MAX_WRITING other jobs of this board are writing, and no job that
 * started waiting before this one is still waiting. Runs that stopped touching their job don't count. The board's claims
 * take turns (one statement isn't enough in Postgres, where two at once each count the others as they were before), so two
 * runs can't both take the third place. "later": no place for placeMs, the run takes another turn.
 */
async function waitForPlace(r: JobRef, queuedAt: number): Promise<"placed" | "later" | "gone"> {
  const until = Date.now() + jobTiming.placeMs;
  for (;;) {
    const now = Date.now();
    const o = sql.raw('"o"');
    const writing = sql`(SELECT count(*) FROM ${boardJobs} AS ${o} WHERE ${o}."board_id" = ${r.boardId} AND ${o}."id" != ${r.id}
      AND ${o}."state" = 'writing' AND ${o}."runner" IS NOT NULL AND ${o}."updated_at" > ${now - jobLeases.writingMs})`;
    const ahead = sql`EXISTS (SELECT 1 FROM ${boardJobs} AS ${o} WHERE ${o}."board_id" = ${r.boardId} AND ${o}."id" != ${r.id}
      AND ${o}."state" = 'waiting' AND ${o}."runner" IS NOT NULL AND ${o}."updated_at" > ${now - jobLeases.waitingMs}
      AND (${o}."queued_at" < ${queuedAt} OR (${o}."queued_at" = ${queuedAt} AND ${o}."id" < ${r.id})))`;
    const took = await locked(`jobs:${r.boardId}`, (tx) => tx.update(boardJobs).set({ state: "writing", updatedAt: now })
      .where(and(mine(r), sql`${writing} < ${MAX_WRITING}`, sql`NOT ${ahead}`)).returning({ id: boardJobs.id }));
    if (took.length === 1) return "placed";
    // The heartbeat keeps its place in the queue; this only notices that the job was taken off or replaced meanwhile.
    if ((await jobOn(r.boardId, r.id))?.runner !== r.runner) return "gone";
    if (Date.now() > until) return "later";
    await sleep(jobTiming.pollMs);
  }
}

/**
 * The board turn's system prompt when the job started. A later call (a repair, a change) rebuilds it from what it was made
 * of, which only ever grew at the end; if the session path was changed in its middle since, it starts again from the
 * board's prompt now, which costs the cache and nothing else.
 */
async function systemOf(r: JobRef, job: JobRow, session: SessionRow): Promise<string> {
  if (job.logLength !== null && job.pathLength !== null && job.packVersion !== null) {
    const rebuilt = boardSystem(
      await systemFor({ ...session, packVersion: job.packVersion, p2: session.p2.slice(0, job.pathLength) }),
      (await readLog(r.boardId)).slice(0, job.logLength),
    );
    if (hash(rebuilt) === job.systemHash) return rebuilt;
  }
  const log = await readLog(r.boardId);
  const system = boardSystem(await systemFor(session), log);
  await set(r, { packVersion: session.packVersion, pathLength: session.p2.length, logLength: log.length, systemHash: hash(system) });
  return system;
}

/** The model is down or busy (after callModel's own one retry): the step is tried again in a moment. */
const busy = (e: unknown) => {
  const status = (e as { status?: number }).status;
  return status === 429 || (status !== undefined && status >= 500);
};

/**
 * One call, with its progress saved as the spec is written (the page follows the row): its title, then its controls (or
 * questions, or cards), then "drawing".
 */
async function callJob(r: JobRef, kind: WidgetKind, system: string, thread: JobMessage[], session: SessionRow, nodeKey: string, repair: boolean):
  Promise<{ spec: WidgetSpec; text: string } | { issues: string[]; text: string | null; broken?: string }> {
  const at = repair ? "widget." : "";
  let stage: JobProgress["stage"] = null;
  let title: string | undefined;
  const controls: string[] = [];
  // The stages are saved in the order they came, from the stream's callbacks.
  const stages = inOrder();
  const show = (next: Exclude<JobProgress["stage"], null>) => {
    stage = next;
    const saved = { stage, parts: { ...(title !== undefined && { title }), ...(controls.length && { controls: [...controls] }) } };
    stages.add(() => set(r, saved));
  };
  const part = PARTS[kind];
  const stream = new JsonStream({
    [`${at}title`]: (v: unknown) => {
      if (typeof v !== "string" || title !== undefined) return;
      title = oneLine(v, 80);
      show("title");
    },
    ...(part && {
      [`${at}${part.list}`]: (v: unknown) => {
        const label = part.label(typeof v === "string" ? { f: v } : (v ?? {}) as Written);
        controls.push(label ? oneLine(label, 60) : String(controls.length + 1));
        if (stage !== "drawing") show("controls");
      },
    }),
  }, () => {});
  // A lab's script comes after its controls and takes the longest: "drawing" is when it starts.
  let text = "", scanned = 0;
  const hung = new AbortController();
  const watch = setTimeout(() => hung.abort(), timing.firstWordMs);
  try {
    const { record } = await callModel({
      role: "board", system, user: jobUser(thread), schema: jobSchema(kind, repair), affinityKey: affinityKey(session),
      packVersion: session.packVersion, nodeKey, isCareful: true, signal: AbortSignal.any([hung.signal, AbortSignal.timeout(ROUND_MS)]),
      onBegin: () => clearTimeout(watch),
      onDelta: (t) => {
        clearTimeout(watch);
        text += t;
        stream.push(t);
        if (kind === "lab" && stage !== "drawing" && /"script"\s*:/.test(text.slice(Math.max(0, scanned - 12)))) show("drawing");
        scanned = text.length;
      },
    });
    if (record.status === "truncated") return { issues: ["it broke off: it was too long"], text: null, broken: "it was too long" };
  } catch (e) {
    if (!text && busy(e)) throw new RetryableError(`the model answered ${(e as { status?: number }).status}`, { retryAfter: "5s" });
    const why = hung.signal.aborted ? `no first word after ${timing.firstWordMs} ms` : (e as Error).message;
    if (hung.signal.aborted) await failed("model", { text: why }, { cause: e }); // only this knows that no answer came
    console.error(`board ${r.boardId} job ${r.id}:`, why);
    return { issues: [why], text: null };
  } finally {
    clearTimeout(watch);
    await stages.done();
  }
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (e) {
    return { issues: [`it isn't whole JSON (${(e as Error).message})`], text: null, broken: "it isn't whole JSON" };
  }
  if (repair) {
    const cause = (value as { cause?: unknown } | null)?.cause;
    if (typeof cause !== "string" || !cause.trim()) return { issues: ["cause: say what in what you wrote made it fail"], text: json };
    value = (value as { widget?: unknown }).widget;
  }
  const checked = checkWidget(value);
  if (!checked.ok) return { issues: checked.issues.map((i) => `${at}${i}`), text: json };
  if (checked.spec.kind !== kind) return { issues: [`kind: it must be a ${kind}`], text: json };
  return { spec: checked.spec, text: json };
}

/**
 * The checked spec is finished (finishWidget), and it goes on the board in the same transaction that says the job is ready,
 * so a page that sees "ready" finds the new widget. One line into the log says what it has (not for a repair: he hears of
 * those only when they fail). The thread keeps the spec as it was written, for a change to go on from.
 */
async function done(r: JobRef, ask: RunAsk, spec: WidgetSpec): Promise<void> {
  let widget: WidgetSpec;
  try {
    const { sessionId } = await getBoard(r.boardId);
    widget = await finishing.widget(r.id, spec, { sessionId, boardId: r.boardId }, () => touch(r, { stage: "drawing" }));
  } catch (e) {
    const why = oneLine((e as Error).message || String(e), 200);
    await giveUp(r, ask, `it couldn't be made: ${why}`, why);
    return;
  }
  const put = await db.transaction(async (tx) => {
    const [held] = await tx.select({ id: boardJobs.id }).from(boardJobs).where(mine(r)).for("update");
    if (!held) return "lost";
    if (!(await putWidget(r.boardId, r.id, widget, tx))) {
      await tx.update(boardJobs).set({ state: "failed", stage: null, error: goneLine(r.id), runner: null, queuedAt: null, updatedAt: Date.now() }).where(mine(r));
      return "gone";
    }
    await tx.update(boardJobs).set({ state: "ready", stage: null, error: null, runner: null, queuedAt: null, updatedAt: Date.now() }).where(mine(r));
    return "put";
  });
  if (put === "put" && ask.brief !== undefined) await appendLog(r.boardId, jobDoneLine(r.id, widget));
}
