// Answers one question: steps beside the slide's lesson, and slides built on the side. Plain server code: it starts the calls,
// saves what they make, and reports progress. Nothing here depends on the client still listening.
import { copy } from "./copy";
import { and, eq, isNotNull, ne } from "drizzle-orm";
import { playable, type Doing } from "./agents/acts";
import { boardsOn, opensBoard } from "./board/store";
import { openAside } from "./agents/aside";
import { makeGate, type AgentContext } from "./agents/context";
import { writeSteps, type Ahead } from "./agents/lesson";
import { lastRound, soFar } from "./agents/lesson-store";
import { buildSlide, plainSlide, repairSlide, type BuiltSlide, type SlideJob } from "./agents/slide-builder";
import { aboutSlide, changeAhead } from "./agents/teacher";
import { givenTitle, slideBy, wantedBy } from "./buttons";
import { answers, db, events, lessons, nodes, slides } from "./db";
import { FORMAT_INFO, isGame } from "./formats";
import { newId } from "./ids";
import { readPicture } from "./picture";
import { getPrefs, ownerOfSessionSync, rememberSync, unrememberSync } from "./prefs";
import { answerLine, liveUser, oneLine, slideLine, type AskedFor, type Pictured } from "./prompts/build";
import {
  addBranch, affinityKey, appendPath, getAnswer, getNode, getSession, HttpError, readyNode, systemFor, takeFromPath, treeNode, updateNode,
  type NodeRow, type SessionRow,
} from "./sessions";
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
function readSelection(node: NodeRow, ask: AskEvent): { text: string; forPrompt: string } {
  const clip = (t: string) => t.trim().slice(0, MAX_SELECTION);
  const { kind, bbox, text } = ask.selection;
  // Around a drawing the words say little about what was meant: an arrow's box covers everything it passes. The picture does.
  if (kind === "drawing") return { text: clip(text), forPrompt: clip(text) || "(no words there)" };
  if (kind === "region" && bbox && node.slideId) {
    const slide = db.select({ shapes: slides.shapes }).from(slides).where(eq(slides.id, node.slideId)).get();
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
function seenBefore(sessionId: string, id: string | undefined): string | null {
  const node = id && db.select().from(nodes).where(and(eq(nodes.id, id), eq(nodes.sessionId, sessionId))).get();
  if (node) return `Slide ${node.label}, "${oneLine(node.title, 100)}": ${oneLine(node.summary, 220)}`;
  const answer = id && db.select().from(answers).where(and(eq(answers.id, id), eq(answers.sessionId, sessionId))).get();
  return answer ? `a written answer, "${oneLine(answer.text, 260)}"` : null;
}

/* ---------- one question ---------- */

export interface AskRun {
  eventId: string;
  /** Settles when everything that came of it is finished and saved. Never rejects. */
  finished: Promise<void>;
}

// What stops a question's calls, across route bundles and hot reloads.
const running = ((globalThis as unknown as { __learneaseAsks?: Map<string, AbortController> }).__learneaseAsks ??= new Map());

/** As if it had never been asked: its calls stop, and what came of it goes. A finished slide stays, because it may be open already. */
function forget(sessionId: string, eventId: string) {
  const event = db.select().from(events).where(and(eq(events.id, eventId), eq(events.sessionId, sessionId))).get();
  if (!event) return;
  running.get(eventId)?.abort();
  db.transaction((tx) => {
    const answer = tx.select().from(answers).where(eq(answers.eventId, eventId)).get();
    if (answer) takeFromPath(sessionId, pathLine(getNode(event.nodeId), event.ask, answer.text));
    tx.delete(answers).where(eq(answers.eventId, eventId)).run();
    const steps = tx.select().from(lessons).where(and(eq(lessons.eventId, eventId), isNotNull(lessons.aside))).get()?.steps ?? [];
    for (const { act } of steps) if (act?.type === "remember") unrememberSync(act.text, ownerOfSessionSync(sessionId));
    tx.delete(lessons).where(and(eq(lessons.eventId, eventId), isNotNull(lessons.aside))).run();
    tx.delete(nodes).where(and(eq(nodes.eventId, eventId), ne(nodes.status, "ready"))).run();
    tx.delete(events).where(eq(events.id, eventId)).run();
  });
}

const pathLine = (node: Pick<NodeRow, "label">, ask: AskEvent, text: string) =>
  answerLine({ label: node.label, selection: ask.selection.text, text, ...askedFor(ask) });

/** Throws an HttpError before anything starts; afterwards problems are reported through `emit`. */
export function startAsk(sessionId: string, ask: AskEvent, emit: (e: AskStreamEvent) => void): AskRun {
  const node = readyNode(getSession(sessionId).id, ask.nodeId);
  if (ask.replaces) forget(sessionId, ask.replaces);
  const session = getSession(sessionId); // read after that, because it may have changed the session path
  const eventId = newId("e");
  const selection = readSelection(node, ask);
  const { targets = [], ...rest } = ask; // what's on the slide can be listed again, so it isn't saved
  const saved: AskEvent = { ...rest, selection: { ...ask.selection, text: selection.text } };
  db.insert(events).values({ id: eventId, sessionId, nodeId: node.id, ask: saved, createdAt: Date.now() }).run();

  const safeEmit = (e: AskStreamEvent) => {
    try { emit(e); } catch { /* the client is gone; the work goes on */ }
  };
  const stop = new AbortController();
  running.set(eventId, stop);
  const finished = answer({ session, node, ask: saved, selectionText: selection.forPrompt, targets, eventId, signal: stop.signal, emit: safeEmit })
    .catch((e) => {
      if (stop.signal.aborted) return;
      console.error(`event ${eventId} failed:`, e);
      safeEmit({ type: "error", message: copy.error.question });
    })
    .then(() => {
      running.delete(eventId);
      safeEmit({ type: "done", eventId });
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

async function answer({ session, node, ask, selectionText, targets, eventId, signal, emit }: Question) {
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const first: Record<"firstActionMs" | "firstAnswerMs" | "firstVisibleMs", number | null> = { firstActionMs: null, firstAnswerMs: null, firstVisibleMs: null };
  const slideReadyMs: number[] = [];
  let repairs = 0, fallbacks = 0;

  emit({ type: "accepted", eventId });
  const gate = makeGate(MAX_PARALLEL);
  const picture = await readPicture(ask.selection.picture);
  const pictureMs = ask.selection.picture ? since() : null;
  if (signal.aborted) return;
  const ctx: AgentContext = {
    call: { system: systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion, eventId, picture, signal },
    gate,
  };
  const asked = askedFor(ask);
  const pictured = picturedAs(ask, picture);
  const where = soFar(session.id, node.id, ask.lesson);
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
      const built = await buildSlide(ctx, job, {
        role: "slide_builder", parent: `Slide ${node.label}`, selectionText, justSaid: where.current?.say, studentQuestion: studentAsked(asked), pictured,
        ...(title && { title }), template: slide.template, brief: slide.brief, siblingTitles, maxWords: SLIDE_WORDS,
      });
      if (signal.aborted) return;
      slideReadyMs.push(since());
      first.firstVisibleMs ??= since();
      repairs += built.repairs;
      fallbacks += Number(built.fallback);
      emit({ type: "slide.ready", node: saveSlide(session.id, branch, built, asked) });
    } catch (e) {
      if (!signal.aborted) emit({ type: "slide.failed", node: failSlide(branch, e) });
    }
  };
  const make: Doing["make"] = ({ format, title, brief }) => {
    const { template } = FORMAT_INFO[format];
    if (!template || planned.length >= MAX_SLIDES) return null;
    const branch = addBranch({ sessionId: session.id, parent: node, title, brief, template, eventId });
    emit({ type: "slide.started", node: branch });
    const slide: PlannedSlide = { key: branch.id, title, template, brief, dependsOn: null };
    jobs.push(build(slide, branch, planned.map((p) => p.title)));
    planned.push(slide);
    // What a retry goes by, when a plain slide has taken the place of this one.
    const plan: Plan = { statusLine: "", actions: [{ type: "slides", slides: planned }] };
    db.update(events).set({ plan }).where(eq(events.id, eventId)).run();
    return branch.id;
  };
  const go: Doing["go"] = (label) => {
    const there = db.select().from(nodes).where(and(eq(nodes.sessionId, session.id), eq(nodes.label, label), eq(nodes.status, "ready"))).get();
    return there && there.id !== node.id ? there.id : null;
  };

  /* the steps */

  const aside = openAside(session.id, eventId, ask, where.after, emit);
  const seen = seenBefore(session.id, ask.insteadOf);
  const direct = slideBy(asked, node.title, isOn);
  let ahead: Ahead = { said: [], rest: [], complete: true };
  if (direct) {
    const nodeId = make({ format: direct.format, title: direct.title, brief: wantedBy({ ...asked, ...(asked.format && { format: direct.format }) }, seen)! });
    aside.add({ say: direct.say, move: "none", at: null, to: null, face: "pleased", pace: "press", check: null, anchors: [], act: { type: "make", nodeId: nodeId! } });
    first.firstActionMs = first.firstAnswerMs = first.firstVisibleMs = since();
  } else {
    const playing = isGame(node.template) && !lastRound(session.id, node.id);
    const board = opensBoard(session.id, node.id);
    ahead = await gate(() => writeSteps(ctx.call, {
      role: "live", label: node.label, max: MAX_STEPS, rules: { targets, playing },
      user: liveUser({
        ...aboutSlide(node), ask, selectionText, wants: wantedBy(asked, seen), pictured, targets, playing, soFar: where, off,
        formats: FORMATS.filter((f) => isOn(f) && FORMAT_INFO[f].template), boards: boardsOn(session.id, node.id),
      }),
    }, (step) => {
      if (signal.aborted) return;
      aside.add(playable(step, { isOn, make, go, remember: (text) => rememberSync(text, session.ownerId), board }));
      first.firstAnswerMs ??= since();
      first.firstVisibleMs ??= since();
      if (step.act) first.firstActionMs ??= since();
    }));
    if (signal.aborted) return;
  }
  const text = aside.end(ahead.complete);
  if (text === null) emit({ type: "error", message: copy.error.question });
  // A slide has a line of its own, and someone who said nothing hasn't asked anything yet.
  else if (ahead.complete && ask.source !== "drop" && aside.steps.some((s) => s.act?.type !== "make")) appendPath(session.id, pathLine(node, ask, text));
  const changed = text !== null && changeAhead(session.id, eventId, where, ahead, isOn);
  if (changed) emit({ type: "lesson.changed", ...changed });

  await Promise.all(jobs);
  if (signal.aborted) return;
  db.update(events).set({
    timings: {
      pictureMs, pictured: !!picture, routerMs: 0, statusMs: null, ...first, slideReadyMs, endToEndMs: since(), parallelism: gate.peak, repairs, fallbacks,
      planSource: "direct",
    },
  }).where(eq(events.id, eventId)).run();
}

function saveSlide(sessionId: string, branch: Pick<TreeNode, "id" | "label">, built: BuiltSlide, asked: AskedFor): TreeNode {
  appendPath(sessionId, slideLine({ label: branch.label, title: built.title, summary: built.summary, ...asked }));
  return updateNode(branch.id, { ...built, status: "ready", error: null });
}

function failSlide(branch: Pick<TreeNode, "id" | "label">, e: unknown): TreeNode {
  console.error(`slide ${branch.label} failed:`, (e as Error).message);
  return updateNode(branch.id, { status: "failed", error: String((e as Error).message ?? e).slice(0, 300) });
}

/* ---------- repair, retry, and making an answer into a slide ---------- */

// One job per slide at a time: a second request for the same slide waits for the first.
const inFlight = ((globalThis as unknown as { __learneaseJobs?: Map<string, Promise<TreeNode>> }).__learneaseJobs ??= new Map());
function once(nodeId: string, run: () => Promise<TreeNode>): Promise<TreeNode> {
  const job = inFlight.get(nodeId) ?? run().finally(() => inFlight.delete(nodeId));
  inFlight.set(nodeId, job);
  return job;
}

function contextFor(session: SessionRow, eventId: string | null, picture: string | null = null): AgentContext {
  return {
    call: {
      system: systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion, eventId: eventId ?? undefined, picture,
    },
    gate: makeGate(MAX_PARALLEL),
  };
}

/** Everything the builder was told the first time, put together again from what was saved. */
function rebuildInputs(node: NodeRow): { job: SlideJob; handoff: Handoff; asked: AskedFor; ask?: AskEvent } {
  const parent = getNode(node.parentId!);
  const event = node.eventId ? db.select().from(events).where(eq(events.id, node.eventId)).get() : undefined;
  const asked: AskedFor = event ? askedFor(event.ask) : { question: null, preset: null };
  const planned = event?.plan?.actions.flatMap((a) => (a.type === "slides" ? a.slides : [])) ?? [];
  // In older sessions a planned slide had a key of its own, and only its title leads back to it.
  const plan = planned.find((p) => p.key === node.id) ?? planned.find((p) => p.title === node.title);
  const siblings = node.eventId
    ? db.select().from(nodes).where(and(eq(nodes.eventId, node.eventId), eq(nodes.parentId, parent.id))).all().filter((n) => n.id !== node.id)
    : [];
  const saved = db.select({ text: answers.text }).from(answers).where(eq(answers.promotedNodeId, node.id)).get();
  // A plain slide has a template of its own, and a retry should make what was asked for.
  const template = !node.fallback ? node.template : saved ? null : plan?.template ?? node.template;
  // Without a template this slide came from an answer. Then, and while it only has a placeholder, the model writes the title.
  const title = template ? givenTitle(node.title, parent.title) : null;
  return {
    asked, ask: event?.ask,
    job: { title, fallbackTitle: node.title, template, plainText: (!template && saved?.text) || (title && node.brief), parentLabel: parent.label, label: node.label },
    handoff: {
      role: "slide_builder", parent: `Slide ${parent.label}`, brief: node.brief, maxWords: SLIDE_WORDS,
      selectionText: event ? readSelection(parent, event.ask).forPrompt : "", studentQuestion: event ? studentAsked(asked) : "",
      ...(title && { title }), ...(template && { template }),
      siblingTitles: siblings.map((s) => s.title),
    },
  };
}

async function rebuild(node: NodeRow): Promise<TreeNode> {
  const session = getSession(node.sessionId);
  const { job, handoff, asked, ask } = rebuildInputs(node);
  const picture = await readPicture(ask?.selection.picture);
  updateNode(node.id, { status: "pending", error: null, repairs: 0, fallback: false, template: job.template });
  try {
    return saveSlide(session.id, node, await buildSlide(contextFor(session, node.eventId, picture), job, { ...handoff, pictured: ask && picturedAs(ask, picture) }), asked);
  } catch (e) {
    return failSlide(node, e);
  }
}

export function repairNode(nodeId: string, { reason, issues }: RepairRequest): Promise<TreeNode> {
  return once(nodeId, async () => {
    const node = getNode(nodeId);
    if (node.kind !== "branch") throw new HttpError(400, "Only generated slides can be repaired.");
    if (node.status === "pending") throw new HttpError(409, "This slide is still being made.");
    if (reason === "retry") return node.status === "ready" && !node.fallback ? treeNode(nodeId) : rebuild(node);

    // The browser's render check. A slide gets one repair in all; after it, only errors still count.
    if (node.status !== "ready" || node.fallback || !issues.length) return treeNode(nodeId);
    const job: SlideJob = { ...rebuildInputs(node).job, title: node.title, summary: node.summary };
    if (node.repairs > 0 && !issues.some((i) => i.kind === "error")) return treeNode(nodeId);
    try {
      const built = node.repairs > 0
        ? plainSlide(job, node.html)
        : await repairSlide(contextFor(getSession(node.sessionId), node.eventId), job, node.html, issues);
      return updateNode(nodeId, { ...built });
    } catch (e) {
      return failSlide(node, e);
    }
  });
}

/** Asking again gives the same slide back. */
export async function promoteAnswer(answerId: string): Promise<TreeNode> {
  const answer = getAnswer(answerId);
  if (answer.status !== "ready") throw new HttpError(409, "This answer isn't finished, so it can't become a slide.");
  if (answer.promotedNodeId) {
    const node = getNode(answer.promotedNodeId);
    return inFlight.get(node.id) ?? (node.status === "ready" ? treeNode(node.id) : once(node.id, () => rebuild(node)));
  }
  const parent = getNode(answer.nodeId);
  const node = addBranch(
    {
      sessionId: answer.sessionId, parent, title: answer.question ?? parent.title, template: null, eventId: answer.eventId,
      brief: `Turn this answer, which the student saved, into one slide. Keep its point and its facts, and show them in the form that suits them best.\n\n${answer.text}`,
    },
    (row) => db.update(answers).set({ promotedNodeId: row.id }).where(eq(answers.id, answerId)).run(),
  );
  return once(node.id, () => rebuild(getNode(node.id)));
}
