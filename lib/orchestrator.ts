// Answers one question: steps beside the slide's lesson, and slides built on the side. Plain server code: it starts the calls,
// saves what they make, and reports progress. Nothing here depends on the client still listening.
import { copy } from "./copy";
import { and, asc, eq, isNotNull, ne } from "drizzle-orm";
import { playable, type Doing } from "./agents/acts";
import { boardsOn, opensBoard } from "./board/store";
import { CHECK_MS, openAside } from "./agents/aside";
import { inOrder, inTime, makeGate, type AgentContext } from "./agents/context";
import { answerWithHelp, helpAfter, helpAside } from "./agents/help";
import { writeSteps, type Ahead } from "./agents/lesson";
import { lastRound, soFar } from "./agents/lesson-store";
import { lookLater } from "./agents/second-look";
import { buildSlide, plainSlide, repairSlide, type BuiltSlide, type SlideJob } from "./agents/slide-builder";
import { aboutSlide, changeAhead } from "./agents/teacher";
import { givenTitle, slideBy, wantedBy } from "./buttons";
import { helpFor } from "./danger";
import { answers, db, events, first as firstRow, lessons, nodes, slides, type Tx } from "./db";
import { isLeased, sleep, withLease } from "./db/shared";
import { FORMAT_INFO, isGame } from "./formats";
import { newId } from "./ids";
import { fromDocument, putIn } from "./passages/part";
import { readPicture } from "./picture";
import { getPrefs, ownerOfSession, remember, unremember } from "./prefs";
import { answerLine, liveUser, oneLine, slideLine, type AskedFor, type Pictured } from "./prompts/build";
import { withNotes } from "./teaching/notes";
import { teachingOf } from "./teaching/prepared";
import {
  addBranch, affinityKey, appendPath, getAnswer, getNode, getSession, HttpError, readyNode, systemFor, takeFromPath, treeNode,
  updateNode, whileAsked,
  type NodeRow, type SessionRow,
} from "./sessions";
import { awayFrom, modelAway } from "./service";
import {
  FORMATS, type AskEvent, type AskStreamEvent, type BBox, type Format, type Handoff, type Plan, type PlannedSlide, type RepairRequest, type Shape,
  type Target, type TreeNode,
} from "./types";
import { textBlocks } from "./validate";

const MAX_PARALLEL = 4;
const SLIDE_WORDS = 90;
/** An answer with more steps keeps its last one, as a lesson does. */
const MAX_STEPS = 8;
const MAX_SLIDES = 3;
/**
 * A slide that is built waits so long for the comparison of the answer that ordered it (./agents/aside.ts). That began while the
 * slide was being built, so mostly it's over by then. What it finds later goes to whoever looks at the finished slide.
 */
const SURE_MS = 4_000;
/** By then a comparison has come through or never will, also one whose question was waited for. */
const NEVER_MS = 2 * CHECK_MS;

/* ---------- what the student pointed at ---------- */

const area = ([x0, y0, x1, y1]: BBox) => Math.max(0, x1 - x0) * Math.max(0, y1 - y0);

const shared = (a: BBox, b: BBox) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
const holds = (outer: BBox, inner: BBox) => area(outer) > area(inner) && shared(outer, inner) >= 0.9 * area(inner);

/**
 * The shapes the student pointed at: those the box covers by at least a third. A shape that holds another one of them,
 * such as a drawing around its labels, has to be covered for the most part, or it's only what surrounds them.
 * If the box covers nothing that far, it lies inside something, and then the innermost shape counts.
 */
export function shapesUnder(shapes: Shape[], box: BBox): Shape[] {
  const e = 0.002; // a tap can be a box without a size
  const b: BBox = [Math.min(box[0], box[2]) - e, Math.min(box[1], box[3]) - e, Math.max(box[0], box[2]) + e, Math.max(box[1], box[3]) + e];
  const covered = (s: Shape) => shared(b, s.bbox) / (area(s.bbox) || Infinity);
  const pointedAt = shapes.filter((s) => covered(s) >= 1 / 3);
  const hit = pointedAt.length ? pointedAt : shapes.filter((s) => shared(b, s.bbox) / area(b) >= 1 / 3);
  return hit.filter((s) => covered(s) >= 2 / 3 || !hit.some((other) => holds(s.bbox, other.bbox)));
}

const MAX_SELECTION = 2000;

/** `text` is saved and shown to the student. `forPrompt` also says what a spot without words holds. */
async function readSelection(node: NodeRow, ask: AskEvent): Promise<{ text: string; forPrompt: string }> {
  const clip = (t: string) => t.trim().slice(0, MAX_SELECTION);
  const { kind, bbox, text } = ask.selection;
  // Around a drawing the words say little about what was meant: an arrow's box covers everything it passes. The picture does.
  if (kind === "drawing") return { text: clip(text), forPrompt: clip(text) || "(no words there)" };
  if (kind === "region" && bbox && node.slideId) {
    const slide = await firstRow(db.select({ shapes: slides.shapes }).from(slides).where(eq(slides.id, node.slideId)).limit(1));
    const hit = shapesUnder(slide?.shapes ?? [], bbox);
    const words = clip(hit.map((s) => s.text.trim()).filter(Boolean).join("\n")) || clip(text);
    if (words) return { text: words, forPrompt: words };
    const kinds = [...new Set(hit.map((s) => s.kind))].join(", ");
    return { text: "", forPrompt: kinds ? `(a part without words: ${kinds})` : "(an empty part of the slide)" };
  }
  // A generated slide isn't in the course pack, so its words go along. Its HTML never does.
  if (kind === "slide" && !node.slideId) return { text: "", forPrompt: clip(textBlocks(node.html).join("\n")) };
  return { text: clip(text), forPrompt: clip(text) };
}

const picturedAs = ({ selection }: AskEvent, picture: string | null): Pictured =>
  picture ? (selection.kind === "drawing" ? "drawing" : "region") : null;

const studentAsked = ({ question, preset, format }: AskedFor) =>
  question ?? (preset ? `(typed nothing, pressed the "${preset}" button)` : format ? `(typed nothing, chose the format "${format}")` : "(typed nothing)");
const askedFor = ({ question, preset, format }: AskEvent): AskedFor => ({ question, preset, ...(format && { format }) });

/** "Show it another way": what they were given before, in a sentence for the brief. */
async function seenBefore(sessionId: string, id: string | undefined): Promise<string | null> {
  const node = id && await firstRow(db.select().from(nodes).where(and(eq(nodes.id, id), eq(nodes.sessionId, sessionId))).limit(1));
  if (node) return `Slide ${node.label}, "${oneLine(node.title, 100)}": ${oneLine(node.summary, 220)}`;
  const answer = id && await firstRow(db.select().from(answers).where(and(eq(answers.id, id), eq(answers.sessionId, sessionId))).limit(1));
  return answer ? `a written answer, "${oneLine(answer.text, 260)}"` : null;
}

/* ---------- one question ---------- */

export interface AskRun {
  eventId: string;
  /** Settles when everything that came of it is finished and saved. Never rejects. away: nothing came of it, because the model couldn't be reached. */
  finished: Promise<{ away: boolean }>;
}

// What stops a question's calls on this server, across route bundles and hot reloads. A question running on another server
// can't be stopped from here; what it still makes isn't saved (whileAsked in lib/sessions.ts).
const running = ((globalThis as unknown as { __learneaseAsks?: Map<string, AbortController> }).__learneaseAsks ??= new Map());

/**
 * As if it had never been asked: its calls stop, and what came of it goes. A finished slide stays, because it may be open already.
 * One transaction that holds the question's row first: a save of the question's that is under way finishes before, and one
 * that comes after finds it gone.
 */
async function forget(sessionId: string, eventId: string) {
  const event = await firstRow(db.select().from(events).where(and(eq(events.id, eventId), eq(events.sessionId, sessionId))).limit(1));
  if (!event) return;
  running.get(eventId)?.abort();
  await db.transaction(async (tx) => {
    const [held] = await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for("update");
    if (!held) return;
    const answer = await firstRow(tx.select().from(answers).where(eq(answers.eventId, eventId)).limit(1));
    if (answer) await takeFromPath(sessionId, pathLine(await getNode(event.nodeId, tx), event.ask, answer.text), tx);
    await tx.delete(answers).where(eq(answers.eventId, eventId));
    const steps = (await firstRow(tx.select().from(lessons).where(and(eq(lessons.eventId, eventId), isNotNull(lessons.aside))).limit(1)))?.steps ?? [];
    const owner = await ownerOfSession(sessionId, tx);
    for (const { act } of steps) if (act?.type === "remember") await unremember(act.text, owner, tx, act.asked);
    await tx.delete(lessons).where(and(eq(lessons.eventId, eventId), isNotNull(lessons.aside)));
    await tx.delete(nodes).where(and(eq(nodes.eventId, eventId), ne(nodes.status, "ready")));
    await tx.delete(events).where(eq(events.id, eventId));
  });
}

const pathLine = (node: Pick<NodeRow, "label">, ask: AskEvent, text: string) =>
  answerLine({ label: node.label, selection: ask.selection.text, text, ...askedFor(ask) });

/**
 * Throws an HttpError before anything starts; afterwards problems are reported through `emit`. Somebody who writes that they're
 * in danger reads where help is when he can't answer them himself (./agents/help.ts), and then nothing of it is kept.
 */
export async function startAsk(sessionId: string, ask: AskEvent, emit: (e: AskStreamEvent) => void): Promise<AskRun> {
  const node = await readyNode((await getSession(sessionId)).id, ask.nodeId);
  if (ask.replaces) await forget(sessionId, ask.replaces);
  const safeEmit = (e: AskStreamEvent) => {
    try { emit(e); } catch { /* the client is gone; the work goes on */ }
  };
  const help = helpFor(ask.question ?? "");
  if (help && await modelAway()) return { ...answerWithHelp(node.id, help, safeEmit), finished: Promise.resolve({ away: true }) };

  const session = await getSession(sessionId); // read after that, because it may have changed the session path
  const eventId = newId("e");
  const selection = await readSelection(node, ask);
  const { targets = [], ...rest } = ask; // what's on the slide can be listed again, so it isn't saved
  const saved: AskEvent = { ...rest, selection: { ...ask.selection, text: selection.text } };
  await db.insert(events).values({ id: eventId, sessionId, nodeId: node.id, ask: saved, createdAt: Date.now() });

  const stop = new AbortController();
  running.set(eventId, stop);
  let begun = false, helped = false;
  const giveHelp = () => {
    if (!help || begun || helped) return;
    helped = true;
    stop.abort();
    safeEmit(helpAside(eventId, node.id, help));
  };
  const send = (e: AskStreamEvent) => {
    if (help && e.type === "error") giveHelp();
    else begun ||= e.type !== "accepted";
    if (!helped) safeEmit(e);
  };
  const late = help && setTimeout(giveHelp, helpAfter.ms);
  const finished = answer({ session, node, ask: saved, selectionText: selection.forPrompt, targets, eventId, signal: stop.signal, emit: send })
    .catch((e) => {
      if (stop.signal.aborted) return false;
      console.error(`event ${eventId} failed:`, e);
      send({ type: "error", message: copy.error.question });
      return false;
    })
    .then(async (away) => {
      if (late) clearTimeout(late);
      running.delete(eventId);
      if (helped) await forget(sessionId, eventId).catch((e) => console.error(`event ${eventId} couldn't be taken back:`, (e as Error).message));
      safeEmit({ type: "done", eventId });
      return { away: away || helped };
    });
  return { eventId, finished };
}

interface Question {
  session: SessionRow;
  node: NodeRow;
  ask: AskEvent;
  /** What they pointed at, for the prompt. */
  selectionText: string;
  targets: Target[];
  eventId: string;
  /** Aborted when the question is taken back. From then on nothing is saved or sent. */
  signal: AbortSignal;
  emit: (e: AskStreamEvent) => void;
}

/** Whether nothing came of it because the model couldn't be reached. */
async function answer({ session, node, ask, selectionText, targets, eventId, signal, emit }: Question): Promise<boolean> {
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const first: Record<"firstActionMs" | "firstAnswerMs" | "firstVisibleMs", number | null> = { firstActionMs: null, firstAnswerMs: null, firstVisibleMs: null };
  const slideReadyMs: number[] = [];
  let repairs = 0, fallbacks = 0, slideAway = false;

  emit({ type: "accepted", eventId });
  // Begun before anything else is read, so that nobody waits for it.
  const own = fromDocument(session.courseId, { question: ask.question, pointed: ask.selection.text, slide: node });
  const noted = teachingOf(node.slideId).then((t) => t?.notes ?? null, (e) => { console.error("an answer goes out without the slide's notes:", e); return null; });
  const gate = makeGate(MAX_PARALLEL);
  const picture = await readPicture(ask.selection.picture);
  const pictureMs = ask.selection.picture ? since() : null;
  if (signal.aborted) return false;
  const ctx: AgentContext = {
    call: { system: await systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion, eventId, picture, signal, document: own.then((o) => o.places) },
    gate,
  };
  const asked = askedFor(ask);
  const pictured = picturedAs(ask, picture);
  const where = await soFar(session.id, node.id, ask.lesson);
  const { off } = await getPrefs(session.ownerId); // the session's owner is who asks: nobody else can open it
  const isOn = (f: Format) => !off.includes(f);

  /* the slides built on the side */

  const planned: PlannedSlide[] = [];
  const jobs: Promise<void>[] = [];
  const build = async (slide: PlannedSlide, branch: TreeNode, siblingTitles: string[]) => {
    try {
      const title = givenTitle(slide.title, node.title);
      const job: SlideJob = {
        title, fallbackTitle: slide.title, template: slide.template, plainText: title && slide.brief, parentLabel: node.label, label: branch.label,
      };
      const handoff = {
        role: "slide_builder" as const, parent: `Slide ${node.label}`, selectionText, justSaid: where.current?.say, studentQuestion: studentAsked(asked), pictured,
        ...(title && { title }), template: slide.template, brief: slide.brief, siblingTitles, maxWords: SLIDE_WORDS,
      };
      const begun = buildSlide(ctx, job, handoff);
      begun.catch(() => {}); // whoever waits for it hears of it
      // He may have had it wrong when he ordered it. When that is known before the slide is there, the right one is begun at once.
      const sure = inTime(aside.sure(branch.id), NEVER_MS);
      sure.then((so) => so && whileAsked(eventId, (tx) => tx.update(nodes).set({ brief: so.words }).where(eq(nodes.id, branch.id)))) // for a retry
        .catch((e) => console.error(`the brief of slide ${branch.label} couldn't be put right:`, e));
      const so = await Promise.race([sure, begun.then(() => inTime(sure, SURE_MS))]);
      // The title came with the brief, so the builder writes another one.
      const right: SlideJob | null = so && { ...job, title: null, fallbackTitle: node.title, plainText: so.words };
      const built = right ? await buildSlide(ctx, right, { ...handoff, title: undefined, brief: `${slide.brief}\n\n${so!.forBuilder}` }) : await begun;
      if (signal.aborted) return;
      slideReadyMs.push(since());
      first.firstVisibleMs ??= since();
      repairs += built.repairs;
      fallbacks += Number(built.fallback);
      const saved = await whileAsked(eventId, (tx) => saveSlide(session.id, branch, built, asked, tx));
      if (!saved) return;
      emit({ type: "slide.ready", node: saved });
      lookLater(ctx, right ?? job, built, sure.then((late) => late?.words ?? slide.brief));
    } catch (e) {
      slideAway ||= !!awayFrom(e);
      const failed = !signal.aborted && await whileAsked(eventId, (tx) => failSlide(branch, e, tx));
      if (failed) emit({ type: "slide.failed", node: failed });
    }
  };
  const make: Doing["make"] = async ({ format, title, brief }) => {
    const { template } = FORMAT_INFO[format];
    if (!template || planned.length >= MAX_SLIDES) return null;
    const branch = await whileAsked(eventId, (tx) => addBranch({ sessionId: session.id, parent: node, title, brief, template, eventId }, tx));
    if (!branch) return null;
    emit({ type: "slide.started", node: branch });
    const slide: PlannedSlide = { key: branch.id, title, template, brief, dependsOn: null };
    jobs.push(build(slide, branch, planned.map((p) => p.title)));
    planned.push(slide);
    // What a retry goes by, when a plain slide has taken the place of this one.
    const plan: Plan = { statusLine: "", actions: [{ type: "slides", slides: planned }] };
    await db.update(events).set({ plan }).where(eq(events.id, eventId));
    return branch.id;
  };
  const go: Doing["go"] = async (label) => {
    const there = await firstRow(db.select().from(nodes).where(and(eq(nodes.sessionId, session.id), eq(nodes.label, label), eq(nodes.status, "ready"))).limit(1));
    return there && there.id !== node.id ? there.id : null;
  };

  /* the steps */

  const aside = await openAside(session.id, eventId, ask, where.after, emit, targets, ctx.call.document);
  const seen = await seenBefore(session.id, ask.insteadOf);
  const direct = slideBy(asked, node.title, isOn);
  let ahead: Ahead = { said: [], rest: [], complete: true };
  if (direct) {
    const nodeId = await make({ format: direct.format, title: direct.title, brief: wantedBy({ ...asked, ...(asked.format && { format: direct.format }) }, seen)! });
    await aside.add({ say: direct.say, move: "none", at: null, to: null, face: "pleased", pace: "press", check: null, anchors: [], act: { type: "make", nodeId: nodeId! } });
    first.firstActionMs = first.firstAnswerMs = first.firstVisibleMs = since();
  } else {
    const playing = isGame(node.template) && !(await lastRound(session.id, node.id));
    const board = opensBoard(session.id, node.id);
    const user = putIn(withNotes(liveUser({
      ...(await aboutSlide(node)), ask, selectionText, wants: wantedBy(asked, seen), pictured, targets, playing, soFar: where, off,
      formats: FORMATS.filter((f) => isOn(f) && FORMAT_INFO[f].template), boards: await boardsOn(session.id, node.id),
    }), await noted), await own);
    // Each step is carried out and saved before the next: a step may start a slide or a board that a later one points at.
    const steps = inOrder();
    ahead = await gate(() => writeSteps(ctx.call, { role: "live", label: node.label, max: MAX_STEPS, rules: { targets, playing }, user }, (step) => steps.add(async () => {
      if (signal.aborted) return;
      // What he remembers is saved with the step that says so, so taking the question back takes both or neither.
      const remembered: [text: string, asked: boolean][] = [];
      const done = await playable(step, { isOn, make, go, remember: async (...line) => { remembered.push(line); }, board });
      await aside.add(done, async (tx) => { for (const [text, asked] of remembered) await remember(text, session.ownerId, tx, asked); });
      first.firstAnswerMs ??= since();
      first.firstVisibleMs ??= since();
      if (step.act) first.firstActionMs ??= since();
    })));
    await steps.done();
    if (signal.aborted) return false;
  }
  const text = await aside.end(ahead.complete);
  if (aside.gone) return false;
  if (text === null) emit({ type: "error", message: copy.error.question });
  // A slide has a line of its own, and someone who said nothing hasn't asked anything yet.
  else if (ahead.complete && ask.source !== "drop" && aside.steps.some((s) => s.act?.type !== "make")) await whileAsked(eventId, (tx) => appendPath(session.id, pathLine(node, ask, text), tx));
  const changed = text !== null && await changeAhead(session.id, eventId, where, ahead, isOn);
  if (changed) emit({ type: "lesson.changed", ...changed });

  await Promise.all(jobs);
  if (signal.aborted) return false;
  await db.update(events).set({
    timings: {
      pictureMs, pictured: !!picture, routerMs: 0, statusMs: null, ...first, slideReadyMs, endToEndMs: since(), parallelism: gate.peak, repairs, fallbacks,
      planSource: "direct",
    },
  }).where(eq(events.id, eventId));
  // At a button, all he says himself is that a slide is coming.
  return (text === null || !!direct) && !slideReadyMs.length && (!!ahead.away || slideAway);
}

async function saveSlide(sessionId: string, branch: Pick<TreeNode, "id" | "label">, built: BuiltSlide, asked: AskedFor, ex: Tx | typeof db = db): Promise<TreeNode> {
  await appendPath(sessionId, slideLine({ label: branch.label, title: built.title, summary: built.summary, ...asked }), ex);
  return updateNode(branch.id, { ...built, status: "ready", error: null }, ex);
}

async function failSlide(branch: Pick<TreeNode, "id" | "label">, e: unknown, ex: Tx | typeof db = db): Promise<TreeNode> {
  console.error(`slide ${branch.label} failed:`, (e as Error).message);
  return updateNode(branch.id, { status: "failed", error: String((e as Error).message ?? e).slice(0, 300) }, ex);
}

/* ---------- repair, retry, and making an answer into a slide ---------- */

// One job per slide at a time, across servers: the job holds a lease on the slide (lib/db/shared.ts). A second request
// for the same slide on this server joins the first; on another server it waits until the lease is let go, and then gets
// the slide as the first one left it.
const inFlight = ((globalThis as unknown as { __learneaseJobs?: Map<string, Promise<TreeNode>> }).__learneaseJobs ??= new Map());
const slideLease = (nodeId: string) => `slide:${nodeId}`;
function once(nodeId: string, run: () => Promise<TreeNode>): Promise<TreeNode> {
  const job = inFlight.get(nodeId) ?? (async () => (await withLease(slideLease(nodeId), run))?.value ?? whenFree(nodeId))()
    .finally(() => inFlight.delete(nodeId));
  inFlight.set(nodeId, job);
  return job;
}
async function whenFree(nodeId: string): Promise<TreeNode> {
  while (await isLeased(slideLease(nodeId))) await sleep(500);
  return treeNode(nodeId);
}

async function contextFor(session: SessionRow, eventId: string | null, picture: string | null = null): Promise<AgentContext> {
  return {
    call: {
      system: await systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion, eventId: eventId ?? undefined, picture,
    },
    gate: makeGate(MAX_PARALLEL),
  };
}

/** Everything the builder was told the first time, put together again from what was saved. */
async function rebuildInputs(node: NodeRow): Promise<{ job: SlideJob; handoff: Handoff; asked: AskedFor; ask?: AskEvent }> {
  const parent = await getNode(node.parentId!);
  const event = node.eventId ? await firstRow(db.select().from(events).where(eq(events.id, node.eventId)).limit(1)) : undefined;
  const asked: AskedFor = event ? askedFor(event.ask) : { question: null, preset: null };
  const planned = event?.plan?.actions.flatMap((a) => (a.type === "slides" ? a.slides : [])) ?? [];
  // In older sessions a planned slide had a key of its own, and only its title leads back to it.
  const plan = planned.find((p) => p.key === node.id) ?? planned.find((p) => p.title === node.title);
  const siblings = node.eventId
    ? (await db.select().from(nodes).where(and(eq(nodes.eventId, node.eventId), eq(nodes.parentId, parent.id))).orderBy(asc(nodes.order))).filter((n) => n.id !== node.id)
    : [];
  const saved = await firstRow(db.select({ text: answers.text }).from(answers).where(eq(answers.promotedNodeId, node.id)).limit(1));
  // A plain slide has a template of its own, and a retry should make what was asked for.
  const template = !node.fallback ? node.template : saved ? null : plan?.template ?? node.template;
  // Without a template this slide came from an answer. Then, and while it only has a placeholder, the model writes the title.
  const title = template ? givenTitle(node.title, parent.title) : null;
  return {
    asked, ask: event?.ask,
    job: { title, fallbackTitle: node.title, template, plainText: (!template && saved?.text) || (title && node.brief), parentLabel: parent.label, label: node.label },
    handoff: {
      role: "slide_builder", parent: `Slide ${parent.label}`, brief: node.brief, maxWords: SLIDE_WORDS,
      selectionText: event ? (await readSelection(parent, event.ask)).forPrompt : "", studentQuestion: event ? studentAsked(asked) : "",
      ...(title && { title }), ...(template && { template }),
      siblingTitles: siblings.map((s) => s.title),
    },
  };
}

async function rebuild(node: NodeRow): Promise<TreeNode> {
  const session = await getSession(node.sessionId);
  const { job, handoff, asked, ask } = await rebuildInputs(node);
  const picture = await readPicture(ask?.selection.picture);
  await updateNode(node.id, { status: "pending", error: null, repairs: 0, fallback: false, template: job.template });
  try {
    const ctx = await contextFor(session, node.eventId, picture);
    const built = await buildSlide(ctx, job, { ...handoff, pictured: ask && picturedAs(ask, picture) });
    const saved = await saveSlide(session.id, node, built, asked);
    lookLater(ctx, job, built, handoff.brief);
    return saved;
  } catch (e) {
    return failSlide(node, e);
  }
}

export function repairNode(nodeId: string, { reason, issues }: RepairRequest): Promise<TreeNode> {
  return once(nodeId, async () => {
    const node = await getNode(nodeId);
    if (node.kind !== "branch") throw new HttpError(400, "Only generated slides can be repaired.");
    if (node.status === "pending") throw new HttpError(409, "This slide is still being made.");
    if (reason === "retry") return node.status === "ready" && !node.fallback ? treeNode(nodeId) : rebuild(node);

    // The browser's render check. A slide gets one repair in all; after it, only errors still count.
    if (node.status !== "ready" || node.fallback || !issues.length) return treeNode(nodeId);
    const job: SlideJob = { ...(await rebuildInputs(node)).job, title: node.title, summary: node.summary };
    if (node.repairs > 0 && !issues.some((i) => i.kind === "error")) return treeNode(nodeId);
    try {
      const built = node.repairs > 0
        ? plainSlide(job, node.html)
        : await repairSlide(await contextFor(await getSession(node.sessionId), node.eventId), job, node.html, issues);
      return await updateNode(nodeId, { ...built });
    } catch (e) {
      return failSlide(node, e);
    }
  });
}

/**
 * Asking again gives the same slide back. The answer's row is held while its slide is added, so a second request (a double
 * click, on this server or another) finds the slide the first one added.
 */
export async function promoteAnswer(answerId: string): Promise<TreeNode> {
  const answer = await getAnswer(answerId);
  if (answer.status !== "ready") throw new HttpError(409, "This answer isn't finished, so it can't become a slide.");
  const made = await db.transaction(async (tx) => {
    const [row] = await tx.select({ promoted: answers.promotedNodeId }).from(answers).where(eq(answers.id, answerId)).for("update");
    if (row?.promoted) return { id: row.promoted, fresh: false };
    const parent = await getNode(answer.nodeId, tx);
    const node = await addBranch({
      sessionId: answer.sessionId, parent, title: answer.question ?? parent.title, template: null, eventId: answer.eventId,
      brief: `Turn this answer, which the student saved, into one slide. Keep its point and its facts, and show them in the form that suits them best.\n\n${answer.text}`,
    }, tx);
    await tx.update(answers).set({ promotedNodeId: node.id }).where(eq(answers.id, answerId));
    return { id: node.id, fresh: true };
  });
  if (made.fresh) return once(made.id, async () => rebuild(await getNode(made.id)));
  const node = await getNode(made.id);
  return inFlight.get(node.id) ?? (node.status === "ready" ? treeNode(node.id) : once(node.id, () => rebuild(node)));
}
