// Turns one question into a plan and runs it. Plain server code: it starts agents, saves what they make,
// and reports progress. Nothing here depends on the client still listening.
import { copy } from "./copy";
import { and, eq } from "drizzle-orm";
import { makeGate, type AgentContext } from "./agents/context";
import { writeAnswer } from "./agents/answer";
import { buildSlide, plainSlide, repairSlide, type BuiltSlide, type SlideJob } from "./agents/slide-builder";
import { askedDuring, showOnSlide } from "./agents/teacher";
import { answers, db, events, nodes, slides } from "./db";
import { newId } from "./ids";
import { readPicture } from "./picture";
import { getPrefs } from "./prefs";
import { answerLine, oneLine, shownLine, slideLine, type AskedFor, type Pictured } from "./prompts/build";
import { needsRouter } from "./interactions";
import { givenTitle, planDirect, runRouter, type AnswerAction, type RouterHooks, type ShowAction } from "./router";
import {
  addBranch, affinityKey, appendPath, getAnswer, getNode, getSession, HttpError, readyNode, systemFor, toAnswer, treeNode, updateNode,
  type NodeRow, type SessionRow,
} from "./sessions";
import {
  FORMATS, type AskEvent, type AskStreamEvent, type BBox, type Format, type Handoff, type PlannedSlide, type RepairRequest, type Shape,
  type Target, type TreeNode,
} from "./types";
import { textBlocks } from "./validate";

const MAX_PARALLEL = 4;
const SLIDE_WORDS = 90;
/** An answer in place of something that was to be shown on the slide and didn't come. */
const INSTEAD_WORDS = 90;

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
  question ?? (preset ? `(typed nothing, pressed the "${preset}" button)` : `(typed nothing, chose the format "${format}")`);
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
  /** Settles when everything in the plan is finished and saved. Never rejects. */
  finished: Promise<void>;
}

/** Throws an HttpError before anything starts; afterwards problems are reported through `emit`. */
export function startAsk(sessionId: string, ask: AskEvent, emit: (e: AskStreamEvent) => void): AskRun {
  const session = getSession(sessionId);
  const node = readyNode(sessionId, ask.nodeId);
  const eventId = newId("e");
  const selection = readSelection(node, ask);
  const { targets = [], ...rest } = ask; // what's on the slide can be listed again, so it isn't saved
  const saved: AskEvent = { ...rest, selection: { ...ask.selection, text: selection.text } };
  db.insert(events).values({ id: eventId, sessionId, nodeId: node.id, ask: saved, createdAt: Date.now() }).run();

  const safeEmit = (e: AskStreamEvent) => {
    try { emit(e); } catch { /* the client is gone; the work goes on */ }
  };
  const finished = runPlan(session, node, saved, selection.forPrompt, targets, eventId, safeEmit)
    .catch((e) => {
      console.error(`event ${eventId} failed:`, e);
      safeEmit({ type: "error", message: copy.error.question });
    })
    .then(() => safeEmit({ type: "done", eventId }));
  return { eventId, finished };
}

async function runPlan(
  session: SessionRow, node: NodeRow, ask: AskEvent, selectionText: string, targets: Target[], eventId: string, emit: (e: AskStreamEvent) => void,
) {
  const t0 = performance.now();
  const since = () => Math.round(performance.now() - t0);
  const first: Record<"statusMs" | "firstActionMs" | "firstAnswerMs" | "firstVisibleMs", number | null> =
    { statusMs: null, firstActionMs: null, firstAnswerMs: null, firstVisibleMs: null };
  const slideReadyMs: number[] = [];
  let repairs = 0, fallbacks = 0;

  emit({ type: "accepted", eventId });
  const gate = makeGate(MAX_PARALLEL);
  const picture = await readPicture(ask.selection.picture);
  const pictureMs = ask.selection.picture ? since() : null;
  const ctx: AgentContext = {
    call: { system: systemFor(session), affinityKey: affinityKey(session), packVersion: session.packVersion, eventId, picture },
    gate,
  };
  const asked = askedFor(ask);
  const pictured = picturedAs(ask, picture);
  const during = askedDuring(ask);
  const justSaid = during?.step.say;
  const base = { parent: `Slide ${node.label}`, selectionText, justSaid, studentQuestion: studentAsked(asked), pictured };

  const { off } = getPrefs();
  // Showing it on the slide means more steps in its lesson, so there has to be one, and things to point at.
  const formats = FORMATS.filter((f: Format) => !off.includes(f) && (f !== "show" || (during && targets.length)));

  let answered = false;
  const runAnswer = async (action: AnswerAction) => {
    answered = true;
    const row = db.insert(answers).values({
      id: newId("a"), sessionId: session.id, nodeId: node.id, eventId, source: ask.source, question: ask.question, preset: ask.preset,
      selection: ask.selection, status: "streaming", createdAt: Date.now(),
    }).returning().get();
    emit({ type: "answer.started", answer: toAnswer(row) });
    const { text, complete } = await writeAnswer(ctx, { ...base, role: "answer", brief: action.brief, maxWords: action.maxWords }, (t) => {
      first.firstAnswerMs ??= since();
      first.firstVisibleMs ??= since();
      emit({ type: "answer.delta", answerId: row.id, text: t });
    });
    const done = db.update(answers).set({ text, status: complete ? "ready" : "failed" }).where(eq(answers.id, row.id)).returning().get();
    if (complete) appendPath(session.id, answerLine({ label: node.label, selection: ask.selection.text, text, ...asked }));
    emit({ type: "answer.done", answer: toAnswer(done) });
  };

  const runShow = async ({ brief }: ShowAction) => {
    const changed = await showOnSlide({ session, node, ask, targets, eventId, brief, selectionText, studentQuestion: base.studentQuestion, pictured, ctx });
    if (changed) {
      first.firstVisibleMs ??= since();
      appendPath(session.id, shownLine({ label: node.label, selection: ask.selection.text, steps: changed.added, ...asked }));
      emit({ type: "lesson.changed", lesson: changed.lesson, after: changed.after });
    } else if (!answered) await runAnswer({ type: "answer", brief, maxWords: INSTEAD_WORDS });
  };

  const running = new Map<string, Promise<BuiltSlide | null>>();
  const titles: string[] = [];

  const runSlide = async (slide: PlannedSlide, branch: TreeNode, siblingTitles: string[]): Promise<BuiltSlide | null> => {
    try {
      const before = slide.dependsOn ? await running.get(slide.dependsOn) : null;
      const title = givenTitle(slide.title, node.title);
      const job: SlideJob = {
        title, fallbackTitle: slide.title, template: slide.template, plainText: title && slide.brief, parentLabel: node.label, label: branch.label,
      };
      const built = await buildSlide(ctx, job, {
        ...base, role: "slide_builder", ...(title && { title }), template: slide.template, brief: slide.brief, siblingTitles,
        ...(before && { dependsOnSummary: before.summary }), maxWords: SLIDE_WORDS,
      });
      slideReadyMs.push(since());
      first.firstVisibleMs ??= since();
      repairs += built.repairs;
      fallbacks += Number(built.fallback);
      emit({ type: "slide.ready", node: saveSlide(session.id, branch, built, asked) });
      return built;
    } catch (e) {
      emit({ type: "slide.failed", node: failSlide(branch, e) });
      return null;
    }
  };

  const jobs: Promise<unknown>[] = [];
  const hooks: RouterHooks = {
    onStatus: (statusLine) => {
      first.statusMs ??= since();
      emit({ type: "status", statusLine });
    },
    onAnswer: (action) => {
      first.firstActionMs ??= since();
      jobs.push(runAnswer(action));
    },
    onShow: (action) => {
      first.firstActionMs ??= since();
      jobs.push(runShow(action));
    },
    onSlide: (slide) => {
      first.firstActionMs ??= since();
      const branch = addBranch({
        sessionId: session.id, parent: node, title: slide.title, brief: slide.brief, template: slide.template, eventId,
      });
      emit({ type: "slide.started", node: branch });
      const job = runSlide(slide, branch, [...titles]);
      titles.push(slide.title);
      running.set(slide.key, job);
      jobs.push(job);
    },
  };
  const { plan, source } = !needsRouter(ask)
    ? planDirect(asked, seenBefore(session.id, ask.insteadOf), node.title, formats, hooks)
    : await runRouter({
      system: ctx.call.system, picture, affinityKey: ctx.call.affinityKey!, eventId, packVersion: session.packVersion, gate,
      input: { label: node.label, title: node.title, selection: { kind: ask.selection.kind, text: selectionText }, ...asked, pictured, justSaid, formats, off },
    }, hooks);
  const routerMs = since();
  db.update(events).set({ plan }).where(eq(events.id, eventId)).run();
  emit({ type: "plan", plan });

  await Promise.allSettled(jobs);
  db.update(events).set({
    timings: { pictureMs, pictured: !!picture, routerMs, ...first, slideReadyMs, endToEndMs: since(), parallelism: gate.peak, repairs, fallbacks, planSource: source },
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
  const plan = planned.find((p) => p.title === node.title);
  const before = planned.find((s) => s.key === plan?.dependsOn);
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
      dependsOnSummary: siblings.find((s) => s.title === before?.title && s.status === "ready")?.summary,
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
