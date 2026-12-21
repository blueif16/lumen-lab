// A job thread (docs/design/board.md, "Jobs"): one call writes one widget he asked for, while he goes on talking. Its system
// prompt is the board turn's at the moment it starts, byte for byte, so it comes from the cache; what it is to write goes
// in its own message. Every job is its own request, and whatever two requests must agree on (who works on a job, how many
// jobs a board writes at once) is in the database, so it holds when requests land on different servers.
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { z } from "zod";
import { appendLog, jobDoneLine, jobFailedLine, notMadeLine, readLog, repairFailedLine } from "../board/log";
import { failWidget, getBoard, isActive, jobLeases, jobOn, progressOf, putWidget, thingOn, type JobRow } from "../board/store";
import { widgetSpecSchema, type JobProgress, type JobStreamEvent, type WidgetKind, type WidgetSpec } from "../board/types";
import { boardJobs, db } from "../db";
import { locked } from "../db/shared";
import { callModel } from "../fireworks";
import { oneLine } from "../prompts/build";
import { boardSystem, jobBroken, jobChange, jobCheck, jobFirst, jobRepair, jobUser, type JobMessage } from "../prompts/board";
import { affinityKey, getSession, HttpError, systemFor, type SessionRow } from "../sessions";
import { assetListMd, checkWidget, LAB_3D_MD } from "../widgets";
import { listAssets } from "../assets/store";
import { marksAsked, shapeOnly, timing } from "./board";
import { inOrder } from "./context";
import { JsonStream } from "./json-stream";
import { runImageJob } from "../images/job";
import { needsImage } from "../images/schema";

// COPY: what the page is told when a job can't be found, has nothing to repair, or broke down.
export const NO_JOB = "There is no such widget on this board.";
export const NOT_A_JOB = "This widget was put up as it is, so it can't be rewritten from here.";
export const NOTHING_TO_REPAIR = "This widget isn't there yet, so there's nothing to fix.";
export const JOB_FAILED = "Something went wrong while this widget was being made. Ask for it again.";

/** At most this many jobs write at once on one board, so his own turns always have room. */
export const MAX_WRITING = 3;
/** How often a waiting run looks again, and how often a run tells the others it is still there. Tests shorten these. */
export const jobTiming = { pollMs: 200, beatMs: 2_000 };

/**
 * What the page asks: {brief} writes or changes a job's widget, {error} repairs it after its frame reported the error, and {}
 * makes what is there: a job's widget from his latest brief (a page that came back after a reload), or a widget he wrote
 * himself, finished as finishWidget says.
 */
export type JobAsk = { brief?: string; error?: string };
type RunAsk = { brief: string; error?: undefined } | { error: string; brief?: undefined };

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

/**
 * The one way the page gets a widget made after its item has landed. Checks what can be checked before anything is sent,
 * and throws an HttpError: the widget must be on the board, a brief or a repair needs a job's widget, and a repair a widget
 * to repair. The function it gives back does the work, emits JobStreamEvents and never rejects. The work is finished and
 * saved also when the page has gone.
 */
export async function startJob(boardId: string, jobId: string, ask: JobAsk): Promise<(emit: (e: JobStreamEvent) => void) => Promise<void>> {
  await getBoard(boardId);
  const thing = await thingOn(boardId, jobId);
  if (thing?.item.type !== "widget") throw new HttpError(404, NO_JOB);
  const job = thing.job && await jobOn(boardId, jobId);
  if (!job && (ask.brief !== undefined || ask.error !== undefined)) throw new HttpError(409, NOT_A_JOB);
  if (job && ask.error !== undefined && job.written === null) throw new HttpError(409, NOTHING_TO_REPAIR);
  const run: RunAsk = ask.error !== undefined ? { error: ask.error } : { brief: ask.brief ?? job?.brief ?? "" };
  return async (emit) => {
    const safeEmit = (e: JobStreamEvent) => {
      try { emit(e); } catch { /* the page is gone; the work goes on */ }
    };
    try {
      if (job) await new Run(boardId, jobId, run, safeEmit).go();
      else await makeOwn(boardId, jobId, safeEmit);
    } catch (e) {
      console.error(`board ${boardId} job ${jobId} failed:`, e);
      safeEmit({ type: "error", message: JOB_FAILED });
      safeEmit({ type: "done", id: jobId });
    }
  };
}

/**
 * The labels of what a kind is made of, as its parts close: a lab's controls, a quiz's questions, the fronts of cards. A kind
 * that isn't here shows its title and then nothing until it's done.
 */
const PARTS: Partial<Record<WidgetKind, { list: string; label: string }>> = {
  lab: { list: "data.controls", label: "label" },
  quiz: { list: "data.questions", label: "question" },
  flashcards: { list: "data.cards", label: "front" },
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
 * A widget he wrote himself has no thread: making it is finishing it, which only a picture needs. It keeps no state of its
 * own: a page that asks again while a picture is being made gets the same one (lib/images makes it once).
 */
async function makeOwn(boardId: string, id: string, emit: (e: JobStreamEvent) => void) {
  const board = await getBoard(boardId);
  const thing = await thingOn(boardId, id);
  if (thing?.item.type !== "widget") return;
  const spec = thing.item.widget;
  let widget: WidgetSpec;
  try {
    widget = await finishing.widget(id, spec, { sessionId: board.sessionId, boardId }, () =>
      emit({ type: "progress", id, job: { state: "writing", stage: "drawing", attempts: 1 }, title: spec.title }));
  } catch (e) {
    const why = oneLine((e as Error).message || String(e), 200);
    await failWidget(boardId, id, why);
    await appendLog(boardId, notMadeLine(id, why));
    emit({ type: "failed", id, error: why });
    emit({ type: "done", id });
    return;
  }
  if (widget !== spec && !(await putWidget(boardId, id, widget))) {
    emit({ type: "failed", id, error: `${id} is no longer on the board` });
  } else emit({ type: "widget", id, widget });
  emit({ type: "done", id });
}

/** One request's work on a job. */
class Run {
  private readonly me = newRunner();
  private queuedAt = 0;
  private readonly at;
  private readonly mine;
  private beat: NodeJS.Timeout | undefined;

  constructor(private boardId: string, private id: string, private ask: RunAsk, private emit: (e: JobStreamEvent) => void) {
    this.at = and(eq(boardJobs.boardId, boardId), eq(boardJobs.id, id));
    this.mine = and(this.at, eq(boardJobs.runner, this.me));
  }

  private row = () => jobOn(this.boardId, this.id);
  /** Changes the job only while this run is still the one working on it. */
  private set = async (values: Partial<JobRow>) =>
    (await db.update(boardJobs).set({ ...values, updatedAt: Date.now() }).where(this.mine).returning({ id: boardJobs.id })).length === 1;
  /** The same, from a callback that can't wait: the heartbeat, and the stages as the spec is written. */
  private touch = (values: Partial<JobRow>) => {
    this.set(values).catch((e: unknown) => console.error(`board ${this.boardId} job ${this.id}: not saved`, e));
  };
  private progress(job: JobProgress, more: { title?: string; controls?: string[] } = {}) {
    this.emit({ type: "progress", id: this.id, job, ...more });
  }
  private end(e: JobStreamEvent) {
    this.emit(e);
    this.emit({ type: "done", id: this.id });
  }

  async go() {
    try {
      const job = await this.take();
      if (!job) return;
      await this.write(job);
    } finally {
      clearInterval(this.beat);
      // Whatever happened, a run that is over leaves the job to the next.
      await db.update(boardJobs).set({ runner: null, queuedAt: null }).where(this.mine);
    }
  }

  /** The job for this run alone, once it has a place among the board's jobs. null: there was nothing (more) to write. */
  private async take(): Promise<JobRow | null> {
    for (;;) {
      let job: JobRow | null | undefined = await this.row();
      if (!job || !(await thingOn(this.boardId, this.id))?.job) return this.gone();
      if (isActive(job)) {
        // Another request is on it. The same brief, or a repair of what it is writing, is answered by what it writes.
        const same = this.ask.error !== undefined || this.ask.brief === job.written;
        this.progress(progressOf(job));
        job = await this.until((j) => !isActive(j));
        if (!job) return this.gone();
        if (same && await this.answerFrom(job)) return null;
        continue;
      }
      // Nothing new to write: the widget it has came from this very brief.
      if (this.ask.brief !== undefined && job.state === "ready" && job.written === this.ask.brief && await this.answerFrom(job)) return null;
      if (this.ask.error !== undefined && job.repairs >= 1) return this.giveUp(this.ask.error, null);
      const now = (this.queuedAt = Date.now());
      const took = await db.update(boardJobs).set({
        runner: this.me, state: "waiting", stage: null, attempts: 0, queuedAt: now, updatedAt: now,
        // A brief makes a new widget, which may be repaired once again.
        ...(this.ask.brief !== undefined ? { written: this.ask.brief, repairs: 0 } : { repairs: job.repairs + 1 }),
      }).where(and(this.at, sql`NOT (${boardJobs.runner} IS NOT NULL AND ((${boardJobs.state} = 'writing' AND ${boardJobs.updatedAt} > ${now - jobLeases.writingMs}) OR (${boardJobs.state} = 'waiting' AND ${boardJobs.updatedAt} > ${now - jobLeases.waitingMs})))`)).returning({ id: boardJobs.id });
      if (took.length === 1) break;
    }
    this.beat = setInterval(() => this.touch({}), jobTiming.beatMs);
    this.beat.unref?.();
    let told = false;
    while (!(await this.claim())) {
      if (!told) this.progress({ state: "waiting", stage: null, attempts: 0 });
      told = true;
      await sleep(jobTiming.pollMs);
      // The heartbeat keeps its place in the queue; this only notices that the job was taken off or replaced meanwhile.
      if ((await this.row())?.runner !== this.me) return this.gone();
    }
    return (await this.row()) ?? this.gone();
  }

  /**
   * Fewer than MAX_WRITING other jobs of this board are writing, and no job that started waiting before this one is still
   * waiting. Runs that stopped touching their job don't count. The board's claims take turns (one statement isn't enough in
   * Postgres, where two at once each count the others as they were before), so two runs can't both take the third place.
   */
  private async claim(): Promise<boolean> {
    const now = Date.now();
    const o = sql.raw('"o"');
    const writing = sql`(SELECT count(*) FROM ${boardJobs} AS ${o} WHERE ${o}."board_id" = ${this.boardId} AND ${o}."id" != ${this.id}
      AND ${o}."state" = 'writing' AND ${o}."runner" IS NOT NULL AND ${o}."updated_at" > ${now - jobLeases.writingMs})`;
    const ahead = sql`EXISTS (SELECT 1 FROM ${boardJobs} AS ${o} WHERE ${o}."board_id" = ${this.boardId} AND ${o}."id" != ${this.id}
      AND ${o}."state" = 'waiting' AND ${o}."runner" IS NOT NULL AND ${o}."updated_at" > ${now - jobLeases.waitingMs}
      AND (${o}."queued_at" < ${this.queuedAt} OR (${o}."queued_at" = ${this.queuedAt} AND ${o}."id" < ${this.id})))`;
    const took = await locked(`jobs:${this.boardId}`, (tx) => tx.update(boardJobs).set({ state: "writing", updatedAt: now })
      .where(and(this.mine, sql`${writing} < ${MAX_WRITING}`, sql`NOT ${ahead}`)).returning({ id: boardJobs.id }));
    return took.length === 1;
  }

  /** Waits until `done` holds for the job, or it's gone (null). */
  private async until(done: (job: JobRow) => boolean): Promise<JobRow | null> {
    for (;;) {
      const job = await this.row();
      if (!job) return null;
      if (done(job)) return job;
      await sleep(jobTiming.pollMs);
    }
  }

  /** Answers with what the job has now, when it's finished. false: it isn't. */
  private async answerFrom(job: JobRow): Promise<boolean> {
    const thing = await thingOn(this.boardId, this.id);
    if (job.state === "ready" && thing?.item.type === "widget" && Object.keys(thing.item.widget.data).length) {
      this.end({ type: "widget", id: this.id, widget: thing.item.widget });
      return true;
    }
    if (job.state === "failed") {
      this.end({ type: "failed", id: this.id, error: job.error ?? JOB_FAILED });
      return true;
    }
    return false;
  }

  /** The thing was taken off, or replaced by something that isn't this job's: what it would write has nowhere to go. */
  private gone(): null {
    this.end({ type: "failed", id: this.id, error: `${this.id} is no longer on the board` });
    return null;
  }

  /** It can't give the widget that works: the thing says so, and so does the log. */
  private async giveUp(error: string, rewrite: string | null): Promise<null> {
    const line = this.ask.error !== undefined ? repairFailedLine(this.id, this.ask.error, rewrite) : jobFailedLine(this.id, error);
    await db.update(boardJobs).set({ state: "failed", stage: null, error, updatedAt: Date.now() }).where(this.at);
    await failWidget(this.boardId, this.id, this.ask.error !== undefined ? `${this.ask.error} (and again after a rewrite)` : error);
    await appendLog(this.boardId, line);
    this.end({ type: "failed", id: this.id, error });
    return null;
  }

  /** The thread's next message, the calls (one retry with what the check found), and the result. */
  private async write(job: JobRow) {
    const board = await getBoard(this.boardId);
    const session = await getSession(board.sessionId);
    const system = await this.system(job, session);
    const order = { id: this.id, kind: job.kind, title: job.title, brief: this.ask.brief ?? job.brief, place: job.place };
    const message = this.ask.error !== undefined ? jobRepair(this.id, this.ask.error)
      : job.thread.length ? jobChange(this.id, order.brief) : await withStage(jobFirst(order), job.kind, session);
    const thread: JobMessage[] = [...job.thread, { role: "user", content: message }];
    await this.set({ thread });

    let calls = job.calls;
    let why = "";
    for (let attempt = 1; attempt <= 2; attempt++) {
      calls++;
      if (!(await this.set({ attempts: attempt, calls, stage: null }))) return this.gone();
      this.progress({ state: "writing", stage: null, attempts: attempt });
      const out = await this.call(job.kind, system, thread, session, `${this.boardId}/${this.id}#${calls}`, attempt, this.ask.error !== undefined);
      if ("spec" in out) {
        thread.push({ role: "assistant", content: out.text });
        return this.done(out.spec, thread, session.id, attempt);
      }
      why = out.issues.join("; ");
      if (out.text !== null) thread.push({ role: "assistant", content: out.text }, { role: "user", content: jobCheck(out.issues) });
      else if (out.broken) thread.push({ role: "user", content: jobBroken(out.broken) });
      await this.set({ thread, error: oneLine(why, 300) });
    }
    return this.giveUp(`it couldn't write the widget in two tries: ${why}`, why);
  }

  /**
   * The board turn's system prompt when the job started. A later call (a repair, a change) rebuilds it from what it was made
   * of, which only ever grew at the end; if the session path was changed in its middle since, it starts again from the
   * board's prompt now, which costs the cache and nothing else.
   */
  private async system(job: JobRow, session: SessionRow): Promise<string> {
    if (job.logLength !== null && job.pathLength !== null && job.packVersion !== null) {
      const rebuilt = boardSystem(
        await systemFor({ ...session, packVersion: job.packVersion, p2: session.p2.slice(0, job.pathLength) }),
        (await readLog(this.boardId)).slice(0, job.logLength),
      );
      if (hash(rebuilt) === job.systemHash) return rebuilt;
    }
    const log = await readLog(this.boardId);
    const system = boardSystem(await systemFor(session), log);
    await this.set({ packVersion: session.packVersion, pathLength: session.p2.length, logLength: log.length, systemHash: hash(system) });
    return system;
  }

  /** One call, with its progress as the spec is written: its title, then its controls (or questions, or cards), then "drawing". */
  private async call(kind: WidgetKind, system: string, thread: JobMessage[], session: SessionRow, nodeKey: string, attempt: number, repair: boolean):
    Promise<{ spec: WidgetSpec; text: string } | { issues: string[]; text: string | null; broken?: string }> {
    const at = repair ? "widget." : "";
    let stage: JobProgress["stage"] = null;
    let title: string | undefined;
    const controls: string[] = [];
    // The stages are saved in the order they came, from the stream's callbacks.
    const stages = inOrder();
    const show = (next: Exclude<JobProgress["stage"], null>) => {
      stage = next;
      const saved = { stage };
      stages.add(() => this.set(saved));
      this.progress({ state: "writing", stage, attempts: attempt }, { ...(title !== undefined && { title }), ...(controls.length && { controls: [...controls] }) });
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
          const label = (v as Record<string, unknown>)?.[part.label];
          controls.push(typeof label === "string" ? oneLine(label, 60) : String(controls.length + 1));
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
        packVersion: session.packVersion, nodeKey, signal: hung.signal,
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
      const why = hung.signal.aborted ? `no first word after ${timing.firstWordMs} ms` : (e as Error).message;
      console.error(`board ${this.boardId} job ${this.id}:`, why);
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
   * The checked spec is finished (finishWidget), goes on the board, and one line into the log says what it has (not for a
   * repair: he hears of those only when they fail). The thread keeps the spec as it was written, for a change to go on from.
   */
  private async done(spec: WidgetSpec, thread: JobMessage[], sessionId: string, attempt: number): Promise<null> {
    await this.set({ thread });
    let widget: WidgetSpec;
    try {
      widget = await finishing.widget(this.id, spec, { sessionId, boardId: this.boardId }, () => {
        this.touch({ stage: "drawing" });
        this.progress({ state: "writing", stage: "drawing", attempts: attempt });
      });
    } catch (e) {
      const why = oneLine((e as Error).message || String(e), 200);
      return this.giveUp(`it couldn't be made: ${why}`, why);
    }
    if (!(await this.set({ state: "ready", stage: null, error: null }))) return this.gone();
    if (!(await putWidget(this.boardId, this.id, widget))) return this.gone();
    if (this.ask.brief !== undefined) await appendLog(this.boardId, jobDoneLine(this.id, widget));
    this.end({ type: "widget", id: this.id, widget });
    return null;
  }
}
