"use client";
// Everything the deck knows: the tree, where the student is, what is open, and the questions in flight.
// `reduce` is pure and holds all the rules. `createSessionStore` adds the network and the timers.
import { useSyncExternalStore } from "react";
import type {
  Answer, AskEvent, AskStreamEvent, Format, FrameIssue, FrameReport, FrameSelection, Lesson, LessonStep, OfferOption, PictureRequest, Prefs, Preset, RepairRequest, SavedAsk, Selection, SessionView, Stroke, TreeNode,
} from "../types";
import { DEFAULT_PREFS, MAX_STROKES } from "../types";
import { FORMAT_INFO, formatOf } from "../formats";
import { drawingOf } from "../ink";
import { hasWords, nearestOn, PRESET_OUTPUT, type PresetOutput } from "../interactions";
import {
  currentStep, hasExplained, initialLoop, isLeading, isLocal, localStep, loop, openAside, streamOf, trackOf, type Begins, type LoopAction, type LoopContext, type LoopState,
} from "../lesson/loop";
import { copy } from "../copy";
import { AskError, notNowOf, streamAsk, type NotNow } from "./ask-stream";
import { awayNow, isLongLesson, lessonWords, look as lookAway, onAway, pressWords, questionWords, takeNotNow, type Away } from "./away";
import { createTeaching, readMemory, type Memory } from "./teaching";
import { flatten } from "./tree";
import { showButtons } from "../tour/quick";
import { tourStore } from "../tour/store";
import type { FrameHandle } from "@/components/frame/SlideFrame";

/* ---------- state ---------- */

/** One question from submit to finish. */
export interface AskRun {
  key: string;
  event: AskEvent;
  eventId: string | null;
  at: number;
  /** recovering: the connection broke, so the results are being picked up from the session instead. */
  phase: "sending" | "working" | "recovering" | "done" | "failed";
  nodeIds: string[];
  /** The answer is steps, and they have begun to come: the companion shows it on the slide. */
  shown?: boolean;
  /**
   * away: he couldn't think (./away.ts), or they've asked all they may for now, and he has said so. It's kept, and offered again
   * once he can answer. offered: that's now, and the offer stays until they say yes or not now, also over a reload.
   */
  error: "tooMany" | "failed" | "away" | "offered" | null;
  /** error "away", for the day's limit: when it can be asked again (ms since the epoch). */
  until?: number;
}

/** Something finished while the student was looking at something else. */
export interface News {
  id: string;
  /** The exchange it's about. */
  key: string;
  kind: "answer" | "shown" | "slides" | "failed";
  /** kind "slides": the ones that are new. */
  slides: string[];
  /** marker: the question's own marker is on the slide in view and shows it. companion: nothing in view does. */
  by: "marker" | "companion";
  /** new: the companion is saying it. unread: it has stopped talking about it. read: the student knows. */
  state: "new" | "unread" | "read";
  /** The last question at that moment, which is where it goes in the conversation. */
  after: string;
}

export interface SessionState {
  status: "loading" | "ready" | "failed";
  info: Omit<SessionView, "nodes" | "asks" | "lessons" | "places" | "prefs"> | null;
  nodes: TreeNode[];
  /** Always the same as `loop.nodeId`. */
  currentId: string | null;
  /** The teaching: which slide, which step, and what comes next. */
  loop: LoopState;
  /** Where each slide has something on it. See PRINT in lib/slide-kit/messages.ts. */
  prints: Record<string, string>;
  prefs: Prefs;
  /** Event ids of questions that were answered with steps. Kept in the browser, because an answer inside the lesson itself doesn't say so. */
  shown: string[];
  /** Event ids of questions the student took back. The server may still speak of them for a moment. */
  forgotten: string[];
  /** Questions this page is following. */
  asks: AskRun[];
  /** Every question the server has on record as of the last look, oldest first. Includes the ones in `asks`. */
  saved: SavedAsk[];
  /** Text of answers that are still streaming, kept out of `nodes` so a new word doesn't touch the slides. */
  live: Record<string, string>;
  /** Finished slides whose hidden render hasn't passed yet. Shown as still building. */
  checking: string[];
  /** The html of each slide that has passed, so a second copy of the same slide isn't held back again. */
  passed: Record<string, string>;
  /** Nodes with a repair or a retry on its way. The tree from the server must not overwrite these. */
  busy: string[];
  /** Slides that came out while others of the same question were still being made. They're told together. */
  fresh: string[];
  promoting: string[];
  promoteFailed: string[];
  refreshing: boolean;
  popover: { nodeId: string; selection: Selection } | null;
  /** What's on the slide in pen so far. null while the pen is down. */
  pen: Stroke[] | null;
  /** Key of the exchange whose card is open beside the slide (or in focus in the chat). */
  reply: string | null;
  draft: { popover: string; chat: string };
  treeOpen: boolean;
  chatOpen: boolean;
  answersOpen: boolean;
  settingsOpen: boolean;
  bannerClosed: boolean;
  /** Another tab or window is in front of this page. */
  hidden: boolean;
  /** "I think this is wrong" has something for them to write or read, or he's still correcting the slide they're on (components/check/Doubt.tsx). */
  doubtOpen: boolean;
  /** Oldest first. */
  news: News[];
}

export const initialState: SessionState = {
  status: "loading", info: null, nodes: [], currentId: null, loop: initialLoop, prints: {}, prefs: DEFAULT_PREFS, shown: [], forgotten: [], asks: [], saved: [], live: {}, checking: [], passed: {}, busy: [], fresh: [],
  promoting: [], promoteFailed: [], refreshing: false, popover: null, pen: null, reply: null, draft: { popover: "", chat: "" },
  treeOpen: false, chatOpen: false, answersOpen: false, settingsOpen: false, bannerClosed: false, hidden: false, doubtOpen: false, news: [],
};

export type Panel = "tree" | "chat" | "answers" | "settings";

export type Action =
  | { type: "loaded"; view: SessionView; at: string | null; /** The lesson begins at `at`. */ begins?: Begins | null; now: number; memory?: Memory | null; /** Questions this browser has kept (readKept). */ kept?: KeptAsk[] }
  | { type: "loadFailed" }
  /** corrected: slides that were false, and that the server has corrected or taken away. */
  | { type: "synced"; view: SessionView; now: number; corrected?: string[] }
  /** teach: the lesson there begins at once, as on a slide that was made for them. */
  | { type: "goto"; nodeId: string; teach?: boolean }
  /** Something for the teaching loop. */
  | { type: "teach"; what: LoopAction }
  | { type: "print"; nodeId: string; print: string }
  | { type: "prefs"; prefs: Prefs }
  /** The offer of formats that came with this question isn't wanted. */
  | { type: "select"; selection: Selection }
  | { type: "unselect" }
  | { type: "closePopover" }
  | { type: "pen"; on: boolean }
  | { type: "stroke"; stroke: Stroke }
  | { type: "undoStroke" }
  /** The student has stopped drawing for a moment, so now they can ask. */
  | { type: "drawn" }
  /** What the slide added to a question that has already been sent off: its picture, and the words around a drawing. */
  | { type: "seen"; key: string; selection: Selection }
  | { type: "draft"; where: "popover" | "chat"; text: string }
  | { type: "panel"; panel: Panel; open: boolean }
  | { type: "openReply"; key: string }
  | { type: "closeReply" }
  | { type: "escape" }
  /** The companion has said it for long enough. */
  | { type: "hush" }
  /** "Not now". */
  | { type: "notNow" }
  | { type: "doubt"; open: boolean }
  | { type: "closeBanner" }
  /** replaces: key of a question that failed, or that they take back because the sentence went on. */
  | { type: "asked"; key: string; event: AskEvent; at: number; replaces?: string }
  /** The server's id of a question that had been taken back before that was known. */
  | { type: "forget"; eventId: string }
  | { type: "stream"; key: string; event: AskStreamEvent }
  | { type: "askFailed"; key: string; reason: "tooMany" | "failed" }
  | { type: "askLost"; key: string }
  /** He can't answer now, and says why on the slide. ended: nothing more comes for this question. */
  | { type: "askAway"; key: string; say: string; ended: boolean; until?: number }
  /** Something else they pressed didn't work, and he says why. */
  | { type: "cannot"; say: string }
  /** They don't want the answer to this one any more. It stays in the chat. */
  | { type: "declined"; key: string }
  /** He can think again. */
  | { type: "thinksAgain" }
  | { type: "checked"; nodeId: string; html: string }
  | { type: "nodeBusy"; nodeId: string; retry: boolean }
  | { type: "nodeArrived"; node: TreeNode }
  | { type: "nodeFailed"; nodeId: string }
  | { type: "promoting"; answerId: string }
  | { type: "promoted"; answerId: string; node: TreeNode }
  | { type: "promoteFailed"; answerId: string }
  | { type: "refreshing"; on: boolean };

/* ---------- small helpers ---------- */

const without = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : list);
const withId = (list: string[], id: string) => (list.includes(id) ? list : [...list, id]);
const find = (s: SessionState, id: string | null) => s.nodes.find((n) => n.id === id);
/** Its stream is open. */
const isActive = (r: AskRun) => r.phase === "sending" || r.phase === "working";
/** More may still come, through the stream or from the session. */
const isUnfinished = (r: AskRun) => isActive(r) || r.phase === "recovering";
const asidesOf = (s: Pick<SessionState, "loop">): Lesson[] => Object.values(s.loop.asides).flat();
const isGoingOn = (l: Lesson) => l.status === "writing";

function putNode(nodes: TreeNode[], node: TreeNode): TreeNode[] {
  const i = nodes.findIndex((n) => n.id === node.id);
  if (i < 0) return [...nodes, node];
  // Answers come and go through their own events, so a slide event never removes one we already show.
  const kept = nodes[i].answers.filter((a) => !node.answers.some((b) => b.id === a.id));
  return nodes.with(i, kept.length ? { ...node, answers: [...node.answers, ...kept] } : node);
}

function putAnswer(nodes: TreeNode[], answer: Answer): TreeNode[] {
  return nodes.map((n) => {
    if (n.id !== answer.nodeId) return n;
    const i = n.answers.findIndex((a) => a.id === answer.id);
    return { ...n, answers: i < 0 ? [...n.answers, answer] : n.answers.with(i, answer) };
  });
}

const patchRun = (s: SessionState, key: string, patch: (r: AskRun) => Partial<AskRun>): SessionState => ({
  ...s,
  asks: s.asks.map((r) => (r.key === key ? { ...r, ...patch(r) } : r)),
});

/* ---------- rules ---------- */

/** What a slide looks like to the student: still building until its hidden render has passed. */
export function shownStatus(s: Pick<SessionState, "checking">, node: TreeNode): TreeNode["status"] {
  return node.status === "ready" && s.checking.includes(node.id) ? "pending" : node.status;
}

/**
 * What to do with a render report.
 * One repair for anything that's wrong. After that, only a script error is worth another request,
 * which gets the plain text version back. Layout problems that survive a repair are accepted.
 */
export function judge(node: TreeNode, report: FrameReport): "accept" | "repair" {
  if (report.ok || node.fallback) return "accept";
  if (node.repairs === 0) return "repair";
  return report.issues.some((i) => i.kind === "error") ? "repair" : "accept";
}

const askedOn = (s: Pick<SessionState, "asks" | "saved">, key: string): string | null =>
  s.asks.find((r) => r.key === key)?.event.nodeId ?? s.saved.find((x) => x.eventId === key)?.nodeId ?? null;
/** The slide the open card belongs to. */
const replyNode = (s: Pick<SessionState, "reply" | "asks" | "saved">): string | null => s.reply && askedOn(s, s.reply);

/** A slide has its final html. Its hidden render decides when it's shown. */
function slideSettled(s: SessionState, node: TreeNode): SessionState {
  const check = node.status === "ready" && node.kind === "branch" && s.passed[node.id] !== node.html;
  return { ...s, checking: check ? withId(s.checking, node.id) : without(s.checking, node.id) };
}

const contextOf = (s: Pick<SessionState, "nodes" | "checking">, now: number): LoopContext => ({ nodes: shownNodes(s), now });

/** The loop decides, and what's open on the page follows when it has moved to another slide. */
function teach(s: SessionState, what: LoopAction, now: number): SessionState {
  const next = loop(s.loop, what, contextOf(s, now));
  if (next === s.loop) return s;
  const after = next.asides === s.loop.asides ? { ...s, loop: next } : noteShown({ ...s, loop: next });
  return next.nodeId && next.nodeId !== s.currentId ? visit(after, next.nodeId) : after;
}

/** An answer has begun with its first step. */
function noteShown(s: SessionState): SessionState {
  const begun = new Set(asidesOf(s).flatMap((l) => (l.steps.length && (!isLocal(l.id) || l.aside!.help) ? [l.aside!.eventId] : [])));
  const isNew = (r: AskRun) => !r.shown && !!r.eventId && begun.has(r.eventId);
  return {
    ...s, shown: [...new Set([...s.shown, ...begun])],
    asks: s.asks.some(isNew) ? s.asks.map((r) => (isNew(r) ? { ...r, shown: true } : r)) : s.asks,
  };
}

/** The question the companion answers on this slide: the last one. One that failed doesn't count. */
const lastAsk = (s: SessionState, nodeId: string | null) => s.asks.findLast((r) => r.event.nodeId === nodeId && r.phase !== "failed");
/** The answer to an earlier question than that, or to one that was asked somewhere else, or what still comes of one he has just said he can't answer. */
const isPassed = (s: SessionState, l: Lesson) =>
  !!l.aside && (lastAsk(s, l.nodeId)?.eventId !== l.aside.eventId || s.asks.some((r) => r.eventId === l.aside!.eventId && r.error === "away"));

/** Nothing of the answer to the last question here has come yet: no step, no words and no slide. */
function isAwaited(s: SessionState): boolean {
  const run = lastAsk(s, s.currentId);
  if (!run || !isUnfinished(run) || run.shown || run.nodeIds.length) return false;
  return !s.nodes.some((n) => n.answers.some((a) => a.eventId === run.eventId && (a.text || s.live[a.id])));
}

/** Something he says about a question on this page alone, on the slide where they are by now. It goes under the question's key. Said again later, it's new. */
const sayOf = (s: SessionState, run: { key: string; event: Pick<AskEvent, "nodeId"> }, id: string, step: LessonStep, now: number): SessionState =>
  teach(s, { type: "lesson", lesson: { id: `here:${id}:${run.key}:${now}`, nodeId: s.currentId ?? run.event.nodeId, aside: { eventId: run.key, after: null }, version: 1, status: "ready", steps: [step] } }, now);
/** What he said about it here isn't needed any more. */
function unsayOf(s: SessionState, key: string, now: number): SessionState {
  let next = s;
  while (asidesOf(next).some((l) => isLocal(l.id) && l.aside!.eventId === key)) next = teach(next, { type: "forget", eventId: key }, now);
  return next;
}
/** The question that what he's saying now is about, when it's one that he couldn't answer. */
function keptQuestion(s: SessionState): AskRun | undefined {
  const step = currentStep(s.loop);
  const stream = step && s.currentId && streamOf(s.loop, s.currentId, step.id);
  return stream && stream.aside && isLocal(stream.id) ? s.asks.find((r) => r.key === stream.aside!.eventId) : undefined;
}

/**
 * He can think again: the lessons are asked for once more, and the questions he couldn't answer come back, but none before the
 * hour at which it can be asked. If he's still talking about one of them he asks whether they want it now.
 */
function thinksAgain(s: SessionState, now: number): SessionState {
  const canAnswer = (r: AskRun) => r.error === "away" && !(r.until && r.until > now);
  const here = keptQuestion(s);
  const next = teach({ ...s, asks: s.asks.map((r): AskRun => (canAnswer(r) ? { ...r, error: "offered" } : r)) }, { type: "again" }, now);
  if (!here || !canAnswer(here)) return next;
  const option = (label: string): OfferOption => ({ question: null, label, format: null });
  return sayOf(next, here, "back", localStep(`back:${here.key}`, here.until ? copy.away.open : copy.away.back, { type: "offer", options: [option(copy.away.yes), option(copy.away.no)] }), now);
}
/**
 * Every question he offers to answer is in sight until they say yes or not now: he's asking about it on the slide, or it's a
 * line of news with a button. In the chat it stands with its own button.
 */
function keepOffering(s: SessionState): SessionState {
  if (s.chatOpen || !s.asks.some((r) => r.error === "offered")) return s;
  const here = keptQuestion(s);
  const isTold = (r: AskRun) => s.news.some((n) => n.kind === "failed" && n.key === r.key && n.state !== "read");
  const untold = s.asks.filter((r) => r.error === "offered" && r !== here && !isTold(r));
  if (!untold.length) return s;
  const last = exchanges(s).at(-1)!.key;
  const news = untold.map((r): News => ({ id: `failed:${r.key}:back`, key: r.key, kind: "failed", slides: [], by: "companion", state: "new", after: last }));
  return { ...s, news: [...s.news.filter((n) => !news.some((x) => x.id === n.id)), ...news] };
}
const isOffer = (s: SessionState, n: News) => n.kind === "failed" && s.asks.some((r) => r.key === n.key && r.error === "offered");

/** No more steps will come for this question. */
function endAside(s: SessionState, run: AskRun | undefined, now: number): SessionState {
  const aside = run?.eventId && asidesOf(s).find((l) => l.aside!.eventId === run.eventId);
  return aside && isGoingOn(aside) ? teach(s, { type: "lessonFailed", nodeId: aside.nodeId, lessonId: aside.id }, now) : s;
}

function visit(s: SessionState, nodeId: string): SessionState {
  // A card stays open while it's still working, and when the student comes back to the slide it's about.
  const run = s.asks.find((r) => r.key === s.reply);
  const keep = (run && isUnfinished(run)) || replyNode(s) === nodeId;
  // The map lies over the left of the slide, and he waits while it's open, so it makes way for the one just picked.
  const next = { ...s, currentId: nodeId, popover: null, pen: null, answersOpen: false, treeOpen: false, doubtOpen: false, reply: keep ? s.reply : null };
  // One of its slides is open now, or the question was asked on this slide and its marker is in view.
  const marked = new Set([...s.asks.map((r) => ({ key: r.key, ...r.event })), ...s.saved.map((x) => ({ key: x.eventId, ...x }))]
    .filter((x) => x.nodeId === nodeId && x.selection.bbox).map((x) => x.key));
  return markRead(next, (n) => n.slides.includes(nodeId) || marked.has(n.key));
}

/** Its card lies over the slide right now. In the chat it has its own place. */
const hasCard = (s: SessionState) => !!s.reply && !s.chatOpen && replyNode(s) === s.currentId;
/** Takes away whatever lies over the slide. A draft stays. */
const clearSlide = (s: SessionState): SessionState =>
  s.popover || s.pen || s.answersOpen || s.treeOpen || s.doubtOpen || hasCard(s) ? { ...s, popover: null, pen: null, answersOpen: false, treeOpen: false, doubtOpen: false, reply: hasCard(s) ? null : s.reply } : s;

/** The loop hears what the rest of the page has done: a slide is there now, something lies over the slide, the chat was opened. */
function inform(before: SessionState, after: SessionState, now: number): SessionState {
  if (after.status !== "ready") return after;
  let s = after;
  if (before.nodes !== s.nodes || before.checking !== s.checking) s = teach(s, { type: "slides" }, now);
  // Before the box makes way, so that the lesson doesn't go on in between.
  const asking = isAwaited(s);
  if (asking !== s.loop.asking) s = teach(s, { type: "asking", on: asking }, now);
  const boxed = !!s.popover || !!s.pen || s.answersOpen || hasCard(s);
  if (boxed !== s.loop.boxed) s = teach(s, { type: "boxed", on: boxed }, now);
  // Nobody sees the slide in another tab, and the map covers much of it. He waits, and goes on when it's in view again. Also while
  // they write or read what's wrong with it, and until a slide he has just said is wrong has been corrected.
  const away = s.hidden || s.treeOpen || s.doubtOpen;
  if (away !== s.loop.away) s = teach(s, { type: "away", on: away }, now);
  if (s.chatOpen && !before.chatOpen) s = teach(s, { type: "touched", onSlide: false }, now);
  // He's giving an answer here, so he doesn't have to say that he could.
  const isAnswering = trackOf(s.loop, contextOf(s, now)).aside && !!currentStep(s.loop) && s.news.some((n) => n.kind === "shown");
  return isAnswering ? markRead(s, (n) => n.kind === "shown" && askedOn(s, n.key) === s.currentId) : s;
}

/** The answer to this question is steps in the slide's lesson, or will be. */
function lessonChanged(s: SessionState, run: AskRun, e: Extract<AskStreamEvent, { type: "lesson.changed" }>, now: number): SessionState {
  const { nodeId, version } = e.lesson;
  const next = teach(s, { type: "changed", lesson: e.lesson, after: e.after }, now);
  const took = next.loop.lessons[nodeId]?.version === version || nodeId in next.loop.behind;
  if (!took || !next.loop.teaching) return next;
  return { ...patchRun(next, run.key, () => ({ shown: true })), shown: run.eventId ? withId(next.shown, run.eventId) : next.shown };
}

function applyStream(s: SessionState, run: AskRun, e: AskStreamEvent, now: number): SessionState {
  switch (e.type) {
    case "accepted":
      return patchRun(s, run.key, () => ({ eventId: e.eventId, phase: "working" }));
    case "answer.started":
      return { ...s, nodes: putAnswer(s.nodes, e.answer), live: { ...s.live, [e.answer.id]: s.live[e.answer.id] ?? e.answer.text } };
    case "answer.delta":
      return { ...s, live: { ...s.live, [e.answerId]: (s.live[e.answerId] ?? "") + e.text } };
    case "answer.done": {
      const live = { ...s.live };
      delete live[e.answer.id];
      return { ...s, nodes: putAnswer(s.nodes, e.answer), live };
    }
    case "slide.started": {
      // A late "started" never turns a finished slide back into a placeholder.
      const known = find(s, e.node.id);
      const nodes = known && known.status !== "pending" ? s.nodes : putNode(s.nodes, e.node);
      return patchRun({ ...s, nodes }, run.key, (r) => ({ nodeIds: withId(r.nodeIds, e.node.id) }));
    }
    case "slide.ready":
    case "slide.failed": {
      const next = slideSettled({ ...s, nodes: putNode(s.nodes, e.node) }, e.node);
      return patchRun(next, run.key, (r) => ({ nodeIds: withId(r.nodeIds, e.node.id) }));
    }
    case "lesson.changed":
      return lessonChanged(s, run, e, now);
    case "lesson.started":
    case "lesson.ready":
      return teach(s, { type: "lesson", lesson: e.lesson, passed: isPassed(s, e.lesson) }, now);
    case "lesson.step":
      return teach(s, { type: "step", lessonId: e.lessonId, step: e.step, passed: lastAsk(s, run.event.nodeId)?.key !== run.key || run.error === "away" }, now);
    case "lesson.failed":
    case "error":
      return patchRun(endAside(s, run, now), run.key, () => ({ phase: "failed", error: "failed" }));
    case "done":
      return patchRun(endAside(s, run, now), run.key, (r) => ({ eventId: e.eventId, phase: r.phase === "failed" ? "failed" : "done" }));
  }
}

const sameAnswer = (a: Answer, b: Answer) =>
  a.id === b.id && a.status === b.status && a.text === b.text && a.promotedNodeId === b.promotedNodeId;
const sameNode = (a: TreeNode, b: TreeNode) =>
  a.status === b.status && a.html === b.html && a.title === b.title && a.label === b.label && a.repairs === b.repairs &&
  a.fallback === b.fallback && a.error === b.error && a.order === b.order && a.parentId === b.parentId &&
  a.answers.length === b.answers.length && a.answers.every((x, i) => sameAnswer(x, b.answers[i]));

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** After a lost connection, or a reload before anything had started: how long to wait for a first trace of the question. */
const RECOVER_MS = 30_000;
/** The session is asked for again when it hasn't come by then. */
const SYNC_MS = 5000;

type Asked = Pick<SavedAsk, "nodeId" | "preset" | "question" | "selection">;
/** The same question again. The text isn't compared: the server fills that in from the shapes under a box. */
const sameQuestion = (a: Asked, b: Asked) =>
  same([a.nodeId, a.preset, a.question, a.selection.kind, a.selection.bbox], [b.nodeId, b.preset, b.question, b.selection.kind, b.selection.bbox]);

const hasTrace = (s: Pick<SessionState, "nodes" | "shown">, eventId: string) =>
  s.shown.includes(eventId) || s.nodes.some((n) => (n.kind === "branch" && n.eventId === eventId) || n.answers.some((a) => a.eventId === eventId));

/** Nothing came of it and it was asked again later, so only the later one is worth showing. */
function askedAgain(s: Pick<SessionState, "nodes" | "asks" | "saved" | "shown">, ask: SavedAsk): boolean {
  if (hasTrace(s, ask.eventId)) return false;
  return (
    s.saved.some((x) => x.eventId !== ask.eventId && x.createdAt > ask.createdAt && sameQuestion(x, ask)) ||
    s.asks.some((r) => r.eventId !== ask.eventId && r.at > ask.createdAt && sameQuestion(r.event, ask))
  );
}

/**
 * A question that isn't on the server's record yet, or that got no answer. Only the page knows of it, so it's kept in the
 * browser as well: somebody who can't get through loads the page again, and he has just told them that he has kept it.
 */
export type KeptAsk = Pick<AskRun, "key" | "event" | "eventId" | "at" | "phase" | "error" | "until">;
const toKeep = (r: AskRun) => r.phase === "failed" || (!r.eventId && isUnfinished(r)) || (r.phase === "done" && (r.error === "away" || r.error === "offered"));
/** Those the page takes up again after it was loaded: the slide is still there, nothing came of them, and they weren't asked again since. */
function stillKept(s: SessionState, kept: KeptAsk[], saved: SavedAsk[]): AskRun[] {
  const known = { ...s, saved };
  const made = (k: KeptAsk) => s.nodes.filter((n) => k.eventId && n.eventId === k.eventId);
  return kept.filter(({ key, event: { nodeId, selection, preset, question, source }, eventId, at }) =>
    find(s, nodeId) && !askedAgain(known, { eventId: eventId ?? key, nodeId, selection, preset, question, source, createdAt: at }))
    // Only a slide of its answer couldn't be made. It may be there by now.
    .filter((k) => k.phase !== "done" || made(k).some((n) => n.status === "failed"))
    .map((k) => ({
      ...k, nodeIds: k.phase === "done" ? made(k).map((n) => n.id) : [], shown: false,
      // It was on its way when the page went. The server may have taken it, which shows in the session.
      phase: k.phase === "failed" || k.phase === "done" ? k.phase : "recovering",
      // Whether he can answer what he offered to answer is looked at anew.
      error: k.error === "tooMany" ? "failed" : k.error === "offered" ? "away" : k.error,
    }));
}

/** Match this page's questions with the server's record, and follow the recent ones that nobody is following. */
function mergeAsks(s: SessionState, saved: SavedAsk[], now: number): SessionState {
  const claimed = new Set(s.asks.map((r) => r.eventId));
  // The server had taken it, but the page hasn't heard so: the answer is on its way, or was lost.
  const asks = s.asks.map((r): AskRun => {
    if (r.eventId || r.error === "tooMany") return r;
    const mine = saved.find((x) => !claimed.has(x.eventId) && x.createdAt >= r.at && sameQuestion(x, r.event));
    if (!mine) return r;
    claimed.add(mine.eventId);
    return { ...r, eventId: mine.eventId, ...(r.phase === "failed" && { phase: "recovering", error: null }) };
  });
  const next = { ...s, asks, saved: same(s.saved, saved) ? s.saved : saved };
  for (const x of next.saved) {
    if (claimed.has(x.eventId) || now - x.createdAt > RECOVER_MS || hasTrace(next, x.eventId) || askedAgain(next, x)) continue;
    const { nodeId, selection, preset, question, source } = x;
    asks.push({
      key: x.eventId, event: { nodeId, selection, preset, question, source }, eventId: x.eventId, at: x.createdAt,
      phase: "recovering", nodeIds: [], shown: false, error: null,
    });
  }
  return next;
}

/** Keeps the old objects when nothing changed: new tokens would make every slide load again. */
function mergeInfo(old: SessionState["info"], view: SessionView): SessionState["info"] {
  const info: NonNullable<SessionState["info"]> & Partial<SessionView> = { ...view };
  for (const own of ["nodes", "asks", "lessons", "places", "prefs"] as const) delete info[own];
  if (!old) return info;
  return same(old, info) ? old : { ...info, tokens: same(old.tokens, info.tokens) ? old.tokens : info.tokens };
}

/** The slides without what came of this question. One they are looking at stays. */
const nodesWithout = (nodes: TreeNode[], eventId: string, currentId: string | null): TreeNode[] =>
  nodes.filter((n) => n.kind === "trunk" || n.eventId !== eventId || n.id === currentId)
    .map((n) => (n.answers.some((a) => a.eventId === eventId) ? { ...n, answers: n.answers.filter((a) => a.eventId !== eventId) } : n));

/** The sentence went on, so this question was only the beginning of one. Nothing of it stays. */
function takeBack(s: SessionState, eventId: string, now: number): SessionState {
  const isIt = (r: AskRun) => r.eventId === eventId;
  const key = s.asks.find(isIt)?.key;
  return teach({
    ...s, forgotten: withId(s.forgotten, eventId), shown: without(s.shown, eventId), nodes: nodesWithout(s.nodes, eventId, s.currentId),
    saved: s.saved.filter((x) => x.eventId !== eventId), asks: s.asks.filter((r) => !isIt(r)), news: s.news.filter((n) => n.key !== key && n.key !== eventId),
  }, { type: "forget", eventId }, now);
}

/** The run behind this key, if it's one that can be taken back. A question that failed is asked again instead. */
export function toTakeBack(s: SessionState, key: string | undefined): AskRun | null {
  const x = key === undefined ? undefined : exchanges(s).find((e) => e.key === key);
  return x?.run && outcome(x).state !== "failed" ? x.run : null;
}

/**
 * Bring in the tree from the server without losing what this page knows better: anything a live
 * stream or a request in flight is still writing, and anything newer than the server's snapshot.
 */
function merge(s: SessionState, theirs: SessionView, now: number, corrected: string[] = []): SessionState {
  const view = s.forgotten.reduce((v, eventId): SessionView => ({
    ...v, nodes: nodesWithout(v.nodes, eventId, s.currentId), asks: v.asks.filter((x) => x.eventId !== eventId), lessons: v.lessons?.filter((l) => l.aside?.eventId !== eventId),
  }), theirs);
  const running = s.asks.filter(isActive);
  const streaming = new Set(running.flatMap((r) => (r.eventId ? [r.eventId] : [])));
  const held = new Set([...s.busy, ...running.flatMap((r) => r.nodeIds)]);
  const local = new Map(s.nodes.map((n) => [n.id, n]));
  const settled: TreeNode[] = [];

  const nodes = view.nodes.map((theirs) => {
    const ours = local.get(theirs.id);
    if (!ours) return theirs;
    const stale = (held.has(theirs.id) && !corrected.includes(theirs.id)) || (ours.status !== "pending" && theirs.status === "pending");
    const answers = theirs.answers.map((a) => {
      const mine = ours.answers.find((b) => b.id === a.id);
      if (!mine) return a;
      return streaming.has(a.eventId) || (mine.status !== "streaming" && a.status === "streaming") ? mine : a;
    });
    for (const a of ours.answers) if (!theirs.answers.some((b) => b.id === a.id)) answers.push(a);
    const merged = { ...(stale ? ours : theirs), answers };
    if (sameNode(ours, merged)) return ours;
    if (ours.status === "pending" && merged.status !== "pending") settled.push(merged);
    return merged;
  });
  const ids = new Set(nodes.map((n) => n.id));
  nodes.push(...s.nodes.filter((n) => !ids.has(n.id)));

  const info = mergeInfo(s.info, view);
  // Answers the server has finished no longer need their streamed copy.
  const live = Object.fromEntries(
    Object.entries(s.live).filter(([id]) => nodes.some((n) => n.answers.some((a) => a.id === id && a.status === "streaming"))),
  );
  // Their switches are this page's own. What he has noted about them comes from the server.
  const prefs = view.prefs && view.prefs.wishes !== s.prefs.wishes ? { ...s.prefs, wishes: view.prefs.wishes } : s.prefs;
  let next: SessionState = mergeAsks({ ...s, info, nodes, live, prefs }, view.asks, now);
  for (const node of settled) next = slideSettled(next, node);
  // The new drawing takes the false one's place under their eyes, and he begins with it anew.
  for (const nodeId of corrected) {
    const [mine, saved] = [s.loop.lessons[nodeId], view.lessons?.find((l) => l.nodeId === nodeId && !l.aside)];
    if (local.get(nodeId)?.html === find(next, nodeId)?.html && !(mine?.id && mine.id === saved?.id && saved.status === "failed")) continue; // it was corrected before the page was loaded
    const was = [mine?.id, saved?.status !== "ready" ? saved?.id : undefined].filter((id) => !!id) as string[];
    next = teach(next, { type: "redrawn", nodeId, was }, now);
  }
  // What an answer had before it broke off is still worth having.
  for (const lesson of view.lessons ?? []) if (lesson.status !== "failed" || lesson.aside) next = teach(next, { type: "lesson", lesson, passed: isPassed(next, lesson) }, now);
  /** A question whose connection broke may have been answered with new steps in the lesson. */
  const grew = (id: string) => !!s.loop.lessons[id]?.id && (next.loop.lessons[id]?.version ?? 0) > s.loop.lessons[id].version;

  // Questions whose connection broke find their results here. A slide made from an answer shares its event.
  const promoted = new Set(nodes.flatMap((n) => n.answers.map((a) => a.promotedNodeId)));
  next = {
    ...next,
    asks: next.asks.map((r) => {
      if (r.phase !== "recovering" || !r.eventId) return r;
      const mine = nodes.filter((n) => n.eventId === r.eventId && n.kind === "branch" && !promoted.has(n.id));
      const answers = nodes.flatMap((n) => n.answers.filter((a) => a.eventId === r.eventId));
      const shown = !!r.shown || grew(r.event.nodeId);
      const found = mine.length + answers.length > 0 || shown;
      const aside = asidesOf(next).find((l) => l.aside!.eventId === r.eventId);
      const open = mine.some((n) => n.status === "pending") || answers.some((a) => a.status === "streaming") || (!!aside && isGoingOn(aside));
      if (aside?.status === "failed" && !open) return { ...r, shown, phase: "failed", error: "failed" };
      return { ...r, nodeIds: [...new Set([...r.nodeIds, ...mine.map((n) => n.id)])], shown, phase: found && !open ? "done" : r.phase };
    }),
  };
  const late = next.asks.filter((r) => r.shown && r.eventId && !next.shown.includes(r.eventId)).map((r) => r.eventId!);
  return late.length ? { ...next, shown: [...next.shown, ...late] } : next;
}

function step(s: SessionState, a: Action, now: number): SessionState {
  switch (a.type) {
    case "loaded": {
      if (s.status === "ready") return merge(s, a.view, a.now);
      const { nodes } = a.view;
      const { lessons = [], places = [], prefs = DEFAULT_PREFS } = a.view;
      const rows = flatten(nodes).map((r) => r.node);
      // A browser that hasn't seen this session doesn't know where they were, and the server does. Before anything happened in a
      // lesson, the furthest slide they've begun is most likely it.
      const start = rows.find((n) => n.id === a.at) ?? rows.find((n) => n.id === a.view.last) ?? (prefs.teaching ? rows.findLast((n) => places.some((p) => p.nodeId === n.id)) : undefined) ?? rows[0];
      const memory = a.memory ?? null;
      const opened: SessionState = {
        ...s, status: "ready", info: mergeInfo(null, a.view), nodes, currentId: start?.id ?? null, prefs, shown: memory?.shown ?? [],
        loop: loop(s.loop, {
          type: "opened", nodeId: start?.id ?? null, teaching: prefs.teaching, lessons, places, memory,
          // Nobody has been here before, so teaching can start by itself.
          fresh: !a.at && !memory && !places.length, begins: start?.id === a.at ? a.begins : null,
        }, contextOf({ nodes, checking: s.checking }, a.now)),
      };
      return mergeAsks({ ...noteShown(opened), asks: stillKept(opened, a.kept ?? [], a.view.asks) }, a.view.asks, a.now);
    }
    case "loadFailed":
      return s.status === "ready" ? s : { ...s, status: "failed" };
    case "synced":
      return s.status === "ready" ? merge(s, a.view, a.now, a.corrected) : s;

    case "goto": {
      if (!find(s, a.nodeId)) return s;
      return teach(a.teach && a.nodeId === s.currentId ? clearSlide(s) : s, { type: "goto", nodeId: a.nodeId, teach: !!a.teach }, now);
    }
    case "teach": {
      const { what } = a;
      if (what.type === "away") return s.hidden === what.on ? s : { ...s, hidden: what.on };
      // "Next" and "back" always work, whatever lies over the slide. And whoever lets him talk again wants to see what he shows.
      if (isLeading(s.loop) && ["next", "back", "resume"].includes(what.type)) return teach(clearSlide(s), what, now);
      return teach((s.treeOpen || s.doubtOpen) && what.type === "hold" && !what.on ? { ...s, treeOpen: false, doubtOpen: false } : s, what, now);
    }
    case "print":
      return { ...s, prints: { ...s.prints, [a.nodeId]: a.print } };
    case "prefs":
      return teach({ ...s, prefs: a.prefs }, { type: "teaching", on: a.prefs.teaching }, now);
    case "select":
      if (!s.currentId) return s;
      return { ...s, popover: { nodeId: s.currentId, selection: a.selection }, pen: a.selection.strokes ?? null, reply: null, answersOpen: false };
    case "unselect":
      // A click on empty space closes the question box, unless something has been typed in it.
      return s.popover && !s.draft.popover.trim() ? { ...s, popover: null } : s;
    case "closePopover":
      return closeQuestion(s);
    case "pen":
      return a.on ? { ...s, pen: [], popover: null, reply: null, answersOpen: false } : { ...closeQuestion(s), pen: null };
    case "stroke":
      return s.pen && s.pen.length < MAX_STROKES ? { ...s, pen: [...s.pen, a.stroke] } : s;
    case "undoStroke": {
      if (!s.pen?.length) return s;
      const pen = s.pen.slice(0, -1);
      return pen.length ? askAboutDrawing({ ...s, pen }, !!s.popover) : closeQuestion(s);
    }
    case "drawn":
      return askAboutDrawing(s, true);
    case "draft": {
      const drafted = { ...s, draft: { ...s.draft, [a.where]: a.text } };
      // In Play he stops talking at the first letter they type.
      return s.loop.play && !s.loop.paused && a.text !== s.draft[a.where] ? teach(drafted, { type: "touched", onSlide: false }, now) : drafted;
    }
    case "panel": {
      const field = `${a.panel}Open` as const;
      if (s[field] === a.open) return s;
      return a.panel === "chat" ? toggleChat(s, a.open) : { ...s, [field]: a.open };
    }
    case "openReply":
      return markRead({ ...s, reply: a.key, popover: null, pen: null, answersOpen: false }, (n) => n.key === a.key);
    case "closeReply":
      return { ...s, reply: null };
    case "escape":
      // One layer at a time, the topmost first.
      if (s.settingsOpen) return { ...s, settingsOpen: false };
      if (s.popover) return closeQuestion(s);
      if (s.pen) return { ...s, pen: null };
      if (s.answersOpen) return { ...s, answersOpen: false };
      if (hasCard(s)) return { ...s, reply: null };
      if (speaking(s, isHelping(s)).length) return setNews(s, "unread", (n) => n.state === "new");
      // Without a lesson to go back to, an answer is simply put away.
      if (!s.loop.teaching && currentStep(s.loop)) return teach(s, { type: "resume" }, now);
      if (s.treeOpen) return { ...s, treeOpen: false };
      if (s.chatOpen) return toggleChat(s, false);
      return s;
    case "hush":
      // A slide they asked for waits for them, until they open it or say not now. So does an answer he offers.
      return setNews(s, "unread", (n) => n.state === "new" && n.kind !== "slides" && !isOffer(s, n));
    case "notNow": {
      const said = new Set(speaking(s, isHelping(s)).map((n) => n.key));
      return markRead({ ...s, asks: s.asks.map((r) => (r.error === "offered" && said.has(r.key) ? { ...r, error: "failed" } : r)) }, () => true);
    }
    case "declined":
      return patchRun(s, a.key, () => ({ error: "failed" }));
    case "doubt":
      return s.doubtOpen === a.open ? s : { ...s, doubtOpen: a.open };
    case "closeBanner":
      return { ...s, bannerClosed: true };

    case "asked": {
      const run: AskRun = {
        key: a.key, event: a.event, eventId: null, at: a.at, phase: "sending",
        nodeIds: [], shown: false, error: null,
      };
      const back = toTakeBack(s, a.replaces);
      const cleared = a.replaces ? unsayOf(s, a.replaces, now) : s;
      const before = back?.eventId ? takeBack(cleared, back.eventId, now) : cleared;
      // A failed question makes way for its second try, unless part of it did arrive.
      const replaced = (r: AskRun) => r.key === a.replaces && (!!back || !(r.eventId && hasTrace(s, r.eventId)));
      return {
        ...before,
        asks: [...before.asks.filter((r) => !replaced(r)), run],
        news: before.news.filter((n) => n.kind !== "failed" || n.key !== a.replaces),
        popover: null, pen: null, treeOpen: false, doubtOpen: false,
        // The companion says the answer on the slide. In the chat the question has its own place.
        reply: s.chatOpen ? a.key : null,
        draft: { popover: a.event.source === "popover" ? "" : s.draft.popover, chat: a.event.source === "chat" ? "" : s.draft.chat },
      };
    }
    case "forget":
      return takeBack(s, a.eventId, now);
    case "seen":
      return patchRun(s, a.key, (r) => ({ event: { ...r.event, selection: a.selection } }));
    case "stream": {
      const run = s.asks.find((r) => r.key === a.key);
      return run ? applyStream(s, run, a.event, now) : s;
    }
    case "askFailed":
      return patchRun(endAside(s, s.asks.find((r) => r.key === a.key), now), a.key, () => ({ phase: "failed", error: a.reason }));
    case "askLost":
      return patchRun(s, a.key, (r) => (isActive(r) ? { phase: "recovering" } : {}));
    case "askAway": {
      const run = s.asks.find((r) => r.key === a.key);
      if (!run || run.error === "away") return run && a.ended ? patchRun(s, a.key, () => ({ phase: "failed" })) : s;
      const next = patchRun(a.ended ? endAside(s, run, now) : s, a.key, () => ({ error: "away", until: a.until, ...(a.ended && { phase: "failed" }) }));
      return sayOf(next, run, "away", localStep(`away:${a.key}`, a.say), now);
    }
    case "cannot": {
      const nodeId = s.currentId;
      return nodeId ? sayOf(s, { key: "press", event: { nodeId } }, "cannot", localStep(`cannot:${now}`, a.say), now) : s;
    }
    case "thinksAgain":
      return thinksAgain(s, now);

    case "checked": {
      if (s.passed[a.nodeId] === a.html && !s.checking.includes(a.nodeId)) return s;
      return { ...s, checking: without(s.checking, a.nodeId), passed: { ...s.passed, [a.nodeId]: a.html } };
    }
    case "nodeBusy": {
      // A slide that could be read before the retry needs no new check if it has to come back.
      const node = find(s, a.nodeId);
      const seen = a.retry && node?.status === "ready" && !s.checking.includes(node.id);
      return {
        ...s,
        busy: withId(s.busy, a.nodeId),
        // That's their yes to it, if he had offered to make it again.
        asks: a.retry ? s.asks.map((r) => (r.nodeIds.includes(a.nodeId) && (r.error === "away" || r.error === "offered") ? { ...r, error: "failed" } : r)) : s.asks,
        passed: seen ? { ...s.passed, [node.id]: node.html } : s.passed,
        nodes: a.retry ? s.nodes.map((n) => (n.id === a.nodeId ? { ...n, status: "pending", error: null } : n)) : s.nodes,
      };
    }
    case "nodeArrived": {
      const next = { ...s, nodes: putNode(s.nodes, a.node), busy: without(s.busy, a.node.id) };
      // Repaired while it was on screen: swap it in place. Otherwise it goes through the hidden render.
      const onScreen = s.currentId === a.node.id && !s.checking.includes(a.node.id) && find(s, a.node.id)?.status === "ready";
      return onScreen && a.node.status === "ready" ? next : slideSettled(next, a.node);
    }
    case "nodeFailed":
      return {
        ...s,
        busy: without(s.busy, a.nodeId),
        checking: without(s.checking, a.nodeId),
        nodes: s.nodes.map((n) => (n.id === a.nodeId ? { ...n, status: "failed" } : n)),
      };

    case "promoting":
      return { ...s, promoting: withId(s.promoting, a.answerId), promoteFailed: without(s.promoteFailed, a.answerId) };
    case "promoted": {
      const nodes = putNode(s.nodes, a.node).map((n) => ({
        ...n,
        answers: n.answers.map((x) => (x.id === a.answerId ? { ...x, promotedNodeId: a.node.id } : x)),
      }));
      return slideSettled({ ...s, nodes, promoting: without(s.promoting, a.answerId) }, a.node);
    }
    case "promoteFailed":
      return { ...s, promoting: without(s.promoting, a.answerId), promoteFailed: withId(s.promoteFailed, a.answerId) };
    case "refreshing":
      return { ...s, refreshing: a.on };
  }
}

/** The rules above, and then: has anything finished that the student should hear about? Only the loop ever changes the slide. */
export function reduce(s: SessionState, a: Action, now = Date.now()): SessionState {
  return keepOffering(inform(s, keepSlide(s, tell(s, step(s, a, now))), now));
}

/* ---------- what's new ---------- */

function setNews(s: SessionState, state: News["state"], which: (n: News) => boolean): SessionState {
  if (!s.news.some((n) => n.state !== state && which(n))) return s;
  return { ...s, news: s.news.map((n) => (which(n) ? { ...n, state } : n)) };
}
const markRead = (s: SessionState, which: (n: News) => boolean) => setNews(s, "read", (n) => n.state !== "read" && which(n));

/** The conversation starts at its newest words. A question stays in focus only if there's nothing newer to show. */
/** The pen stays in hand, with a clean slide to draw on. */
const closeQuestion = (s: SessionState): SessionState => ({ ...s, popover: null, pen: s.pen && [] });

function askAboutDrawing(s: SessionState, open: boolean): SessionState {
  if (!s.currentId || !s.pen?.length || !open) return s;
  return { ...s, popover: { nodeId: s.currentId, selection: drawingOf(s.pen) } };
}

function toggleChat(s: SessionState, open: boolean): SessionState {
  const unread = s.news.some((n) => n.state !== "read");
  // Closing it leaves nothing open beside the slide: a question with a spot has its marker, and the companion has the rest.
  return markRead({ ...s, chatOpen: open, reply: open && !unread ? s.reply : null }, () => open);
}

/** The help words stand in front of them (lib/agents/help.ts). */
export function isHelping({ loop, currentId }: Pick<SessionState, "loop" | "currentId">): boolean {
  const step = currentStep(loop);
  return !!step && !!currentId && !!streamOf(loop, currentId, step.id)?.aside?.help;
}
/**
 * What the companion is saying now. It waits while a box or a card is open, and in the chat it's part of the conversation. Beside
 * the help words it waits too: "I couldn't answer your question. Try again" about an earlier one reads there as if it were about this one.
 */
export function speaking(s: Pick<SessionState, "news" | "popover" | "answersOpen" | "chatOpen" | "reply" | "asks" | "saved" | "currentId">, helping = false): News[] {
  if (helping || s.popover || s.answersOpen || s.chatOpen || (s.reply && replyNode(s) === s.currentId)) return [];
  return s.news.filter((n) => n.state === "new");
}

/** A retry that couldn't be done brought back the slide that was there. That's nothing new. */
function sameAgain(before: SessionState, after: SessionState, nodeId: string): boolean {
  const was = find(before, nodeId);
  return was?.status === "pending" && !!was.html && was.html === find(after, nodeId)?.html;
}

/** The answer is steps, and they don't come any more. */
function isOvertaken(s: SessionState, { run, nodeId }: Exchange): boolean {
  const aside = s.loop.asides[nodeId]?.find((l) => l.aside!.eventId === run?.eventId);
  return !!aside && aside !== openAside(s.loop, nodeId);
}

/**
 * He goes on with his answer past the step that offers the slide he has made. The offer goes along as news, so it's in sight until
 * they open it or say not now. A slide that isn't there yet becomes news by itself (tell).
 */
function keepSlide(before: SessionState, after: SessionState): SessionState {
  const [was, now] = [currentStep(before.loop), currentStep(after.loop)];
  if (was?.act?.type !== "make" || !now || now === was || !after.currentId || before.currentId !== after.currentId) return after;
  const { nodeId } = was.act, node = find(after, nodeId);
  const stream = streamOf(after.loop, after.currentId, was.id);
  const goesOn = !!stream?.aside && stream.steps.indexOf(now) > stream.steps.findIndex((x) => x.id === was.id);
  const isKnown = !!after.loop.places[nodeId] || after.news.some((n) => n.slides.includes(nodeId));
  if (!goesOn || isKnown || !node || shownStatus(after, node) !== "ready") return after;
  const { eventId } = stream!.aside!, key = after.asks.find((r) => r.eventId === eventId)?.key ?? eventId;
  const news: News = { id: `slides:${key}:${after.news.length}`, key, kind: "slides", slides: [nodeId], by: "companion", state: after.chatOpen ? "read" : "new", after: exchanges(after).at(-1)?.key ?? key };
  return { ...after, news: [...after.news, news] };
}

/** Compares every question before and after, so it doesn't matter how the news came: a stream, the server's record, a retry. */
function tell(before: SessionState, after: SessionState): SessionState {
  if (before.status !== "ready" || (
    before.nodes === after.nodes && before.asks === after.asks && before.checking === after.checking && before.promoting === after.promoting
  )) return after;
  const old = new Map(exchanges(before).map((x) => [x.key, x]));
  const list = exchanges(after);
  const fresh = new Set(after.fresh);
  const act = currentStep(after.loop)?.act;
  const making = act?.type === "make" ? act.nodeId : null;
  const news: News[] = [];

  for (const x of list) {
    const was = old.get(x.key);
    if (!was || !isOpen(was)) continue;
    const all = slidesOf(x);
    const done = new Set(slidesOf(was).filter((c) => c.status === "ready").map((c) => c.nodeId));
    for (const c of all) if (c.nodeId && c.status === "ready" && !done.has(c.nodeId) && !sameAgain(before, after, c.nodeId)) fresh.add(c.nodeId);

    const add = (kind: News["kind"], slides: string[] = []) => {
      // Right in front of the student: its card, its place in the chat, or the slide itself.
      const focused = after.reply === x.key && (after.chatOpen || after.currentId === x.nodeId);
      const shown = kind === "answer" ? [] : kind === "shown" ? [x.nodeId] : kind === "slides" ? slides : all.map((c) => c.nodeId);
      if (focused || shown.includes(after.currentId)) return;
      // Or the step that says it's being made, which also says when it's there or didn't work out.
      if (making && (kind === "slides" || (kind === "failed" && x.run?.phase !== "failed")) && shown.every((id) => id === making)) return;
      // That it didn't work is for him to say, since the answer would have been his too.
      const by = kind !== "failed" && x.ask.selection.bbox && x.nodeId === after.currentId ? "marker" : "companion";
      news.push({
        id: `${kind}:${x.key}:${after.news.length + news.length}`, key: x.key, kind, slides, by,
        // With the chat open it's said there, in plain sight.
        state: by === "marker" || after.chatOpen ? "read" : "new",
        after: list[list.length - 1].key,
      });
    };

    // The words of an answer in steps are only its transcript. And after a later question, nobody waits for this one.
    if (x.answer?.status === "ready" && was.answer?.status !== "ready" && !x.shown) add("answer");
    if (x.shown && !was.shown && !isOvertaken(after, x)) add("shown");
    const mine = all.flatMap((c) => (c.nodeId && fresh.has(c.nodeId) ? [c.nodeId] : []));
    const complete = !all.some((c) => c.status === "pending") && !(x.run && isUnfinished(x.run));
    if (mine.length && complete) {
      for (const id of mine) fresh.delete(id);
      add("slides", mine);
    }
    // When he can't answer now he says why, where they are, and there is no button that can't help (askAway).
    if (outcome(x).state === "failed" && outcome(was).state !== "failed" && x.run?.error !== "away") add("failed");
  }
  const changed = fresh.size !== after.fresh.length || [...fresh].some((id) => !after.fresh.includes(id));
  return news.length || changed ? { ...after, fresh: [...fresh], news: [...after.news, ...news] } : after;
}

/** Several things at once are one message: a line per kind, each about everything of that kind. */
export interface NewsLine { kind: News["kind"]; items: News[]; slides: string[] }
export function combine(news: News[]): NewsLine[] {
  return (["answer", "shown", "slides", "failed"] as const).flatMap((kind) => {
    const items = news.filter((n) => n.kind === kind);
    return items.length ? [{ kind, items, slides: [...new Set(items.flatMap((n) => n.slides))] }] : [];
  });
}

/* ---------- what the components read ---------- */

/** A slide a question produced, or is going to. */
export interface SlideCard {
  key: string;
  title: string;
  label: string | null;
  nodeId: string | null;
  status: TreeNode["status"];
}
/** One question with everything it led to, whether it was asked just now or before a reload. */
export interface Exchange {
  key: string;
  nodeId: string;
  at: number;
  ask: AskEvent;
  run: AskRun | null;
  answer: Answer | null;
  cards: SlideCard[];
  /** The companion shows the answer on the slide itself. */
  shown?: boolean;
  /** What's sure to come, before the server has said so. */
  promised?: OutputKind | null;
  /** The slide made from the answer, with "Make this a slide". */
  promoted: SlideCard | null;
}

type ExchangeInput = Pick<SessionState, "nodes" | "asks" | "saved" | "checking" | "promoting" | "shown" | "prefs">;

const card = (s: ExchangeInput, n: TreeNode): SlideCard =>
  ({ key: n.id, title: n.title, label: n.label, nodeId: n.id, status: shownStatus(s, n) });

function runCards(s: ExchangeInput, run: AskRun): SlideCard[] {
  const cards = s.nodes.filter((n) => run.nodeIds.includes(n.id)).sort((a, b) => a.order - b.order).map((n) => card(s, n));
  // A chip says by itself that a slide is coming, so its place is there before the server has named it.
  return !cards.length && isUnfinished(run) && promisedKind(run.event, s.prefs.off) === "slide"
    ? [{ key: "promised", title: "", label: null, nodeId: null, status: "pending" }] : cards;
}

/** Every question with what came of it, oldest first: the ones this page follows, and the rest from the server's record. */
export function exchanges(s: ExchangeInput): Exchange[] {
  const answers = new Map(s.nodes.flatMap((n) => n.answers).map((a) => [a.eventId, a]));
  // A slide made from an answer shares its event, but it belongs to the answer's own button.
  const promoted = new Set([...answers.values()].map((a) => a.promotedNodeId));
  const answerTo = (eventId: string | null): Pick<Exchange, "answer" | "promoted"> => {
    const answer = (eventId && answers.get(eventId)) || null;
    const slide = answer && s.nodes.find((n) => n.id === answer.promotedNodeId);
    const coming: SlideCard | null = answer && s.promoting.includes(answer.id)
      ? { key: "promoted", title: "", label: null, nodeId: null, status: "pending" } : null;
    return { answer, promoted: slide ? card(s, slide) : coming };
  };

  const followed = new Set(s.asks.map((r) => r.eventId));
  const list = s.asks.map((run): Exchange => ({
    key: run.key, nodeId: run.event.nodeId, at: run.at, ask: run.event, run, ...answerTo(run.eventId), cards: runCards(s, run), shown: !!run.shown,
    promised: run.phase === "done" ? null : promisedKind(run.event, s.prefs.off),
  }));
  for (const x of s.saved) {
    if (followed.has(x.eventId) || askedAgain(s, x)) continue;
    const { nodeId, selection, preset, question, source } = x;
    list.push({
      key: x.eventId, nodeId, at: x.createdAt, ask: { nodeId, selection, preset, question, source }, run: null, ...answerTo(x.eventId), shown: s.shown.includes(x.eventId),
      cards: s.nodes.filter((n) => n.kind === "branch" && n.eventId === x.eventId && !promoted.has(n.id))
        .sort((a, b) => a.order - b.order).map((n) => card(s, n)),
    });
  }
  return list.sort((a, b) => a.at - b.at);
}

export const slidesOf = (x: Exchange): SlideCard[] => (x.promoted ? [...x.cards, x.promoted] : x.cards);

/** Something more is going to come of it. */
const isOpen = (x: Exchange) =>
  (!!x.run && isUnfinished(x.run)) || x.answer?.status === "streaming" || slidesOf(x).some((c) => c.status === "pending");

/** How a question stands, for its marker. `slides` is how many are being built, or are ready. */
export interface Outcome {
  state: "working" | "answerReady" | "shown" | "building" | "slidesReady" | "failed";
  slides: number;
  /** The answer can be read, whatever the slides are doing. */
  answered: boolean;
}
export function outcome(x: Exchange): Outcome {
  const slides = slidesOf(x);
  const count = (status: SlideCard["status"]) => slides.filter((c) => c.status === status).length;
  const answered = x.answer?.status === "ready";
  if (count("pending")) return { state: "building", slides: count("pending"), answered };
  if (isOpen(x)) return { state: "working", slides: 0, answered };
  if (x.run?.phase === "failed") return { state: "failed", slides: 0, answered };
  if (count("ready")) return { state: "slidesReady", slides: count("ready"), answered };
  return { state: answered ? "answerReady" : x.shown ? "shown" : "failed", slides: 0, answered };
}

/** The kinds of result there are. A new kind in lib/interactions.ts shows up here by itself. */
export type OutputKind = PresetOutput["kind"] | "show";

export const kindOf = (format: Format): OutputKind => (FORMAT_INFO[format].template ? "slide" : format === "show" ? "show" : "text");
/** What a chip gives back: its own format, or the nearest one that isn't switched off. The server chooses the same way. */
export function outputOf(preset: Preset, off: Format[]): OutputKind {
  const output = PRESET_OUTPUT[preset];
  return output.kind === "text" ? "text" : kindOf(nearestOn(formatOf(output.template), (f) => !off.includes(f)));
}

/** A chip on its own, or a format the student picked, settles what comes back. Once words are typed, he decides. */
function promisedKind(ask: AskEvent, off: Format[]): OutputKind | null {
  if (ask.format) return kindOf(ask.format);
  return ask.preset && !hasWords(ask) ? outputOf(ask.preset, off) : null;
}

/** What this question gives back, or is going to. Empty while nobody knows yet. */
export function outputKinds({ answer, cards, shown, promised, promoted }: Exchange): OutputKind[] {
  const kinds: OutputKind[] = [];
  if (answer || promised === "text") kinds.push("text");
  if (shown || promised === "show") kinds.push("show");
  if (cards.length || promoted || promised === "slide") kinds.push("slide");
  return kinds;
}

/** The tree as the student should see it: slides in their hidden render still count as pending. */
export function shownNodes(s: Pick<SessionState, "nodes" | "checking">): TreeNode[] {
  if (!s.checking.length) return s.nodes;
  return s.nodes.map((n) => {
    const status = shownStatus(s, n);
    return status === n.status ? n : { ...n, status };
  });
}

/** Something on the server is unfinished and no open stream is going to tell us about it. */
export function needsPolling(s: SessionState): boolean {
  if (s.status !== "ready") return false;
  const running = s.asks.filter(isActive);
  const events = new Set<string | null>(running.map((r) => r.eventId));
  const ids = new Set([...s.busy, ...running.flatMap((r) => r.nodeIds)]);
  return (
    s.asks.some((r) => r.phase === "recovering") ||
    // They're waiting at the end of a unit while the next one is being made.
    (s.loop.ended && !!s.info?.units?.some((u) => u.status === "making")) ||
    asidesOf(s).some((l) => isGoingOn(l) && !events.has(l.aside!.eventId)) ||
    s.nodes.some((n) => (n.status === "pending" && !ids.has(n.id)) || n.answers.some((a) => a.status === "streaming" && !events.has(a.eventId)))
  );
}

/* ---------- the store: network and timers ---------- */

/** Streamed words are collected this long before the page redraws. */
const FLUSH_MS = 60;
/** SlideFrame reports within 1.5 s. Past this, a report isn't coming, and the slide is shown as it is. */
const REPORT_LIMIT_MS = 5000;
/** SlideFrame speaks up for a frame that has been silent this long. */
const SILENT_MS = 1500;

/**
 * Browsers open six connections to one address, and every unfinished question holds one. With all six taken, a new
 * slide can't fetch its own scripts, looks stuck to the render check, and gets repaired for nothing. Two stay free.
 */
const MAX_STREAMS = 4;

export const WHOLE_SLIDE: Selection = { kind: "slide", bbox: null, text: "" };

const positionKey = (sessionId: string) => `learnease:position:${sessionId}`;
function readPosition(sessionId: string): string | null {
  try { return localStorage.getItem(positionKey(sessionId)); } catch { return null; }
}
function savePosition(sessionId: string, nodeId: string) {
  try { localStorage.setItem(positionKey(sessionId), nodeId); } catch { /* private mode: start from slide 1 next time */ }
}

const KEPT = "learnease:kept:";
const MOST_KEPT = 20;
/** What they typed stays in a browser that others may use too for this long at most. */
const KEPT_MS = 14 * 24 * 3600_000;
function readKept(sessionId: string): KeptAsk[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEPT + sessionId) ?? "[]") as KeptAsk[];
    return Array.isArray(list) ? list.filter((k) => k?.key && k.event?.nodeId && k.event.selection && Date.now() - k.at < KEPT_MS) : [];
  } catch {
    return [];
  }
}
/** `gone`: keys that don't need keeping any more. What another tab has kept stays. */
function saveKept(sessionId: string, mine: KeptAsk[], gone: Set<string>) {
  try {
    const own = new Set(mine.map((k) => k.key));
    const all = [...readKept(sessionId).filter((k) => !own.has(k.key) && !gone.has(k.key)), ...mine].sort((a, b) => a.at - b.at).slice(-MOST_KEPT);
    if (all.length) localStorage.setItem(KEPT + sessionId, JSON.stringify(all));
    else localStorage.removeItem(KEPT + sessionId);
  } catch { /* private mode: they are kept as long as the page is open */ }
}
/** Old ones of other sessions go, whoever's they were. */
function dropOldKept() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(KEPT) && !readKept(key.slice(KEPT.length)).length) localStorage.removeItem(key);
  } catch { /* private mode */ }
}

export interface SessionStore {
  getState(): SessionState;
  subscribe(listener: () => void): () => void;
  dispatch(action: Action): void;
  /** Loads the session. Returns a function that stops all timers. */
  start(): () => void;
  load(): Promise<void>;
  /**
   * Returns the question's key. `replaces`: the key of one that failed, or of one that was sent before the sentence was over.
   * That one disappears, with whatever has come of it. `seen`: what the slide still has to say about the spot. The question
   * shows at once and is sent when that's there.
   */
  ask(event: AskEvent, replaces?: string, seen?: Promise<Partial<Selection>>): string;
  /** One of the questions the companion offered. The same as asking it. With nothing to ask or to make, it means "go on". */
  pick(option: OfferOption): void;
  /** They put the companion on something. It answers with questions about it. */
  drop(selection: Selection | FrameSelection): void;
  /** Has a picture made of the slide with this spot marked. Comes back empty when that doesn't work: words alone will do. */
  look(nodeId: string, selection: Selection, frame: FrameHandle): Promise<Partial<Selection>>;
  frame(nodeId: string): FrameHandle | null;
  /** A slide frame has finished loading this html, hidden or on screen. */
  report(nodeId: string, html: string, report: FrameReport): void;
  retry(nodeId: string): void;
  promote(answerId: string): void;
  refresh(): void;
  /** Takes in the slides of a unit that has been made since, and begins there. false: it couldn't be done. */
  studyUnit(n: number): Promise<boolean>;
  /** Puts slides the server has corrected in the place of the false ones. */
  correct(nodeIds: string[]): void;
  /** Something for the teaching loop: a press, a tap, a move in a game. "next" and "back" turn the pages of a long step first. */
  teach(what: LoopAction): void;
  /** The bubble has a step that's longer than it, cut into pages. null: it hasn't. */
  setPager(pager: Pager | null): void;
  /** The frame of a slide, as soon as there is one, also a hidden one. null when it goes. */
  attach(nodeId: string, frame: FrameHandle | null): void;
  setPrefs(changes: Partial<Prefs>): void;
}

/** Turns a page of the step in the bubble. false: there's no page that way, so it's the step that changes. */
export interface Pager { next(): boolean; back(): boolean }

/** A place they opened on purpose, in place of the one where they were last. `begins`: null when they have been there already. */
export interface StartHere { nodeId: string; begins: Begins | null }

/** The server said no, with its words when it was about how much they may ask for. */
class Refused extends Error {
  constructor(message: string, readonly notNow?: NotNow) { super(message); }
}

/** `startsAt`: asked once the page is there, because it may depend on what only the browser knows. */
export function createSessionStore(sessionId: string, startsAt?: (() => StartHere) | null): SessionStore {
  let state = initialState;
  let pager: Pager | null = null;
  const listeners = new Set<() => void>();
  const path = `/api/sessions/${encodeURIComponent(sessionId)}`;
  let stopped = false;

  const teaching = createTeaching({
    sessionId,
    get: () => ({ loop: state.loop, context: contextOf(state, Date.now()), shown: state.shown, talking: speaking(state, isHelping(state)).length > 0 }),
    act(what) {
      dispatch({ type: "teach", what: what.type === "lessonFailed" || what.type === "lessonLost" ? withWords(what) : what });
      if (what.type === "late") void sayIfAway(what.nodeId);
    },
    connect(abort, nodeId) {
      const isWaitedFor = () => nodeId === state.loop.nodeId;
      if (isWaitedFor()) freeConnection();
      else if (streams.length >= MAX_STREAMS) return null;
      const stream: Stream = { key: `lesson:${nodeId}`, abort, canWait: () => !isWaitedFor() };
      streams.push(stream);
      return () => disconnect(stream);
    },
  });

  /** He has said on a slide that he can't think, since he can't. */
  let told = false;
  /** A lesson that won't come. Whoever is waiting for it hears why, instead of looking at an empty bubble. */
  const withWords = (what: Extract<LoopAction, { type: "lessonFailed" | "lessonLost" }>): LoopAction => {
    // What came before the connection broke can still be taught.
    if (what.type === "lessonLost" && state.loop.lessons[what.nodeId]?.steps.length) return what;
    return { type: "lessonFailed", nodeId: what.nodeId, say: takeNotNow(what.nodeId) ?? lessonWords(awayNow(), { again: told, told: hasExplained(state.loop) }) };
  };

  /** They have waited for this lesson for a while. If he can't think at all he says so now, not when the last try has run out. The lesson still comes if it does. */
  async function sayIfAway(nodeId: string) {
    const isWaiting = () => !stopped && state.loop.nodeId === nodeId && !currentStep(state.loop) && !state.loop.lessons[nodeId]?.steps.length;
    if (isWaiting() && await lookAway() && isWaiting()) dispatch({ type: "teach", what: withWords({ type: "lessonFailed", nodeId }) });
  }

  async function api<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const res = await fetch(url, body === undefined
      ? { cache: "no-store", signal }
      : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Refused(`${url} answered ${res.status}`, await notNowOf(res));
    return (await res.json()) as T;
  }
  /** Something they pressed didn't work. What he can say about why, when it isn't about the thing itself: their day is used up, or he can't think at all. */
  async function whyNot(e: unknown): Promise<{ limit?: NotNow; away?: Away } | null> {
    if (e instanceof Refused && e.notNow) return { limit: e.notNow };
    const away = await lookAway();
    return away && { away };
  }

  function dispatch(action: Action) {
    const next = reduce(state, action);
    if (next === state) return;
    const before = state;
    state = next;
    if (next.currentId && next.currentId !== before.currentId) savePosition(sessionId, next.currentId);
    if (next.asks !== before.asks) { keep(before.asks, next.asks); waitToOffer(); }
    for (const id of next.checking) if (!before.checking.includes(id)) watchReport(id);
    if (awayNow() && isLongLesson(currentStep(next.loop)?.say)) told = true;
    if (action.type === "checked" && before.checking.includes(action.nodeId)) reportShown(action.nodeId);
    // They've come to the end of a unit. The next one may have been made since this page was opened.
    if (next.loop.ended && !before.loop.ended && before.status === "ready" && next.info?.units) void sync();
    for (const l of listeners) l();
    schedulePoll();
    teaching.update();
  }

  function keep(before: AskRun[], now: AskRun[]) {
    const kept = (asks: AskRun[]) => asks.filter(toKeep).map(({ key, event, eventId, at, phase, error, until }): KeptAsk => ({ key, event, eventId, at, phase, error, ...(until && { until }) }));
    const [was, mine] = [kept(before), kept(now)];
    if (same(was, mine)) return;
    const own = new Set(mine.map((k) => k.key));
    saveKept(sessionId, mine, new Set(was.map((k) => k.key).filter((key) => !own.has(key))));
  }

  /* the tree */

  async function load() {
    try {
      const view = await api<SessionView>(`${path}/tree`);
      const start = startsAt?.();
      dispatch({ type: "loaded", view, at: start?.nodeId ?? readPosition(sessionId), begins: start?.begins, now: Date.now(), memory: readMemory(sessionId), kept: readKept(sessionId) });
      await offerKept();
    } catch {
      dispatch({ type: "loadFailed" });
    }
  }

  /** He has promised to ask about these when he can answer them, and that may have been while the page was closed. */
  async function offerKept() {
    const canAsk = () => state.asks.some((r) => r.error === "away" && !(r.until && r.until > Date.now()));
    if (canAsk() && !(await lookAway()) && !stopped && canAsk()) dispatch({ type: "thinksAgain" });
  }
  /** The next hour at which a question that was refused for the day can be asked. */
  let nextOffer: { at: number; timer: ReturnType<typeof setTimeout> } | null = null;
  function waitToOffer() {
    const now = Date.now();
    const at = Math.min(...state.asks.flatMap((r) => (r.error === "away" && r.until && r.until > now ? [r.until] : [])));
    if (nextOffer?.at === at) return;
    clearTimeout(nextOffer?.timer);
    nextOffer = Number.isFinite(at) ? { at, timer: setTimeout(() => { nextOffer = null; void offerKept(); waitToOffer(); }, Math.min(at - now, 86_400_000)) } : null;
  }

  async function sync(corrected?: string[]) {
    // It may go out on the connection that has just died, where nothing would ever answer it. The next one is tried on another.
    const view = await api<SessionView>(`${path}/tree`, undefined, AbortSignal.timeout(SYNC_MS)).catch(() => null);
    if (view && !stopped) dispatch({ type: "synced", view, now: Date.now(), corrected });
  }

  let pollTimer: ReturnType<typeof setTimeout> | null = null;
  let polls = 0;
  function schedulePoll() {
    if (stopped || pollTimer !== null) return;
    if (!needsPolling(state)) { polls = 0; return; }
    pollTimer = setTimeout(async () => {
      polls++;
      await sync();
      pollTimer = null;
      if (stopped) return;
      for (const r of state.asks) {
        if (r.phase === "recovering" && Date.now() - (lostAt.get(r.key) ?? r.at) > RECOVER_MS && !(r.eventId && hasTrace(state, r.eventId))) {
          await lookAway();
          if (!stopped && state.asks.some((x) => x.key === r.key && x.phase === "recovering")) gaveUp(r.key);
        }
      }
      schedulePoll();
    }, Math.min(800 + polls * 250, 4000));
  }
  const lostAt = new Map<string, number>();

  /* asking */

  interface Stream { key: string; abort: AbortController; /** A lesson nobody is waiting for yet. */ canWait?: () => boolean }
  const streams: Stream[] = [];
  /** Past the limit, a lesson written ahead waits. Then the oldest question is followed through the session, as after a lost connection. */
  function freeConnection() {
    const open = streams.filter((x) => !x.abort.signal.aborted);
    if (open.length < MAX_STREAMS) return;
    const spare = open.find((x) => x.canWait?.()) ?? open.find(({ key }) => state.asks.some((r) => r.key === key && r.eventId));
    spare?.abort.abort();
  }
  function disconnect(stream: Stream) {
    const i = streams.indexOf(stream);
    if (i >= 0) streams.splice(i, 1);
    teaching.retry();
  }

  /** What the server should know about the moment they asked: the step he was on, in the lesson or in an answer, and what can be pointed at. */
  function standsAt({ nodeId }: AskEvent): Pick<AskEvent, "lesson" | "targets"> {
    const { loop } = state;
    const step = nodeId === state.currentId ? currentStep(loop) : null;
    const stream = step && streamOf(loop, nodeId, step.id);
    return {
      ...(stream && !isLocal(stream.id) && { lesson: { lessonId: stream.id, version: stream.version, stepId: step.id } }),
      ...(loop.targets[nodeId] && { targets: loop.targets[nodeId].map(({ n, kind, text, bbox }) => ({ n, kind, text, bbox })) }),
    };
  }

  async function look(nodeId: string, { kind, bbox, strokes, text }: Selection, frame: FrameHandle): Promise<Partial<Selection>> {
    const now = bbox && await frame.snapshot(bbox);
    if (!now) return {};
    const words = kind === "drawing" ? now.text : text;
    const body: PictureRequest = { nodeId, html: now.html, bbox, strokes };
    const made = await api<{ id: string }>(`${path}/pictures`, body).catch(() => null);
    return { text: words, ...(made && { picture: made.id }) };
  }

  /** For each question: the moment it was asked, and its id on the server. null when the server never took it. */
  const sent = new Map<string, { stands: ReturnType<typeof standsAt>; eventId: Promise<string | null> }>();

  function ask(event: AskEvent, replaces?: string, seen?: Promise<Partial<Selection>>): string {
    const key = `ask:${crypto.randomUUID()}`;
    const back = toTakeBack(state, replaces);
    const before = back ? sent.get(back.key) : undefined;
    // It's still the same sentence, so it was asked when that began.
    const stands = before?.stands ?? standsAt(event);
    const { promise: eventId, resolve: accept } = Promise.withResolvers<string | null>();
    sent.set(key, { stands, eventId });
    if (stands.targets) dispatch({ type: "teach", what: { type: "told", nodeId: event.nodeId, targets: state.loop.targets[event.nodeId] } });
    dispatch({ type: "asked", key, event, at: Date.now(), replaces });
    // Before the server has said which one it is, nobody could tell it to forget that one.
    if (back?.eventId) streams.find((x) => x.key === back.key)?.abort.abort();
    void send(key, event, stands, accept, before?.eventId, seen);
    return key;
  }

  /** No answer will come. ended: nor anything else. */
  function gaveUp(key: string, ended = true) {
    const away = awayNow();
    if (away) dispatch({ type: "askAway", key, say: questionWords(away), ended });
    else if (ended) dispatch({ type: "askFailed", key, reason: "failed" });
  }

  async function send(
    key: string, event: AskEvent, stands: ReturnType<typeof standsAt>, accept: (eventId: string | null) => void,
    before?: Promise<string | null>, seen?: Promise<Partial<Selection>>,
  ) {
    const isWanted = () => state.asks.some((r) => r.key === key);
    let replaces: string | null = null;
    if (seen) {
      event = { ...event, selection: { ...event.selection, ...(await seen) } };
      dispatch({ type: "seen", key, selection: event.selection });
    }
    if (before) replaces = await before;
    // Taken back before it was sent. Whatever takes its place takes back the one before it as well.
    if (!isWanted()) return accept(replaces);

    // Words arrive far faster than anyone reads, so they're merged; every other event goes straight
    // through, after the words that came before it.
    let pending = new Map<string, string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      const batch = pending;
      pending = new Map();
      for (const [answerId, text] of batch) dispatch({ type: "stream", key, event: { type: "answer.delta", answerId, text } });
    };
    const onEvent = (e: AskStreamEvent) => {
      if (e.type === "accepted") {
        accept(e.eventId);
        if (!isWanted()) {
          dispatch({ type: "forget", eventId: e.eventId });
          return stream.abort.abort();
        }
      }
      if (e.type === "answer.delta") {
        pending.set(e.answerId, (pending.get(e.answerId) ?? "") + e.text);
        timer ??= setTimeout(flush, FLUSH_MS);
        return;
      }
      flush();
      if ((e.type === "error" || e.type === "lesson.failed") && awayNow()) return gaveUp(key);
      dispatch({ type: "stream", key, event: e });
      if (e.type === "slide.failed") gaveUp(key, false);
      // The server has added it to their wishes, and the page still has the old ones.
      const isNoted = (l: Lesson) => l.steps.some((x) => x.act?.type === "remember");
      if (e.type === "done" && asidesOf(state).some((l) => l.aside!.eventId === e.eventId && isNoted(l))) void sync();
    };

    freeConnection();
    const stream: Stream = { key, abort: new AbortController() };
    streams.push(stream);
    const closed = () => {
      flush();
      accept(null);
      disconnect(stream);
    };
    streamAsk(sessionId, { ...event, ...stands, ...(replaces && { replaces }) }, { onEvent, signal: stream.abort.signal }).then(closed, (err: unknown) => {
      closed();
      const kind = err instanceof AskError ? err.kind : "rejected";
      if (kind === "lost") {
        lostAt.set(key, Date.now());
        dispatch({ type: "askLost", key });
      } else if (err instanceof AskError && err.notNow) dispatch({ type: "askAway", key, say: err.notNow.words, ended: true, until: err.notNow.opensAt });
      else if (kind === "tooMany") dispatch({ type: "askFailed", key, reason: "tooMany" });
      else gaveUp(key);
    });
  }

  function pick({ question, label, format, leads }: OfferOption) {
    const { loop, currentId: nodeId } = state;
    if (!nodeId) return;
    if (leads) return begin(leads);
    const kept = label === copy.away.yes ? keptQuestion(state) : undefined;
    if (kept) return void askKept(kept);
    const declined = label === copy.away.no ? keptQuestion(state) : undefined;
    if (declined) dispatch({ type: "declined", key: declined.key });
    if (!question && !format) return dispatch({ type: "teach", what: { type: "next" } });
    // The question they were offered this for, and what that was about.
    const step = currentStep(loop);
    const eventId = step && streamOf(loop, nodeId, step.id)?.aside?.eventId;
    const about = eventId && (state.asks.find((r) => r.eventId === eventId)?.event ?? state.saved.find((x) => x.eventId === eventId))?.selection;
    ask({ nodeId, selection: about || WHOLE_SLIDE, preset: null, question: question || label, ...(format && { format }), source: "option" });
  }
  /** What somebody new picked in his first words. In the chat those words stay, so he may be further on by now. */
  function begin(leads: NonNullable<OfferOption["leads"]>) {
    const act = currentStep(state.loop)?.act;
    const isThere = act?.type === "offer" && act.options.some((o) => o.leads);
    if (leads === "lesson") tourStore.answered("no");
    else if (state.info) showButtons(state.info.id, state.info.courseId);
    if (isThere) dispatch({ type: "teach", what: { type: "next" } });
    else if (leads === "buttons") dispatch({ type: "teach", what: { type: "hold", on: false } });
  }
  /** A question he couldn't answer, once more: only the slides that failed if the rest did come. */
  function askKept(run: AskRun) {
    const slides = run.phase === "failed" ? [] : state.nodes.filter((n) => run.nodeIds.includes(n.id) && n.status === "failed");
    if (!slides.length) return ask(run.event, run.key);
    dispatch({ type: "teach", what: { type: "forget", eventId: run.key } });
    for (const n of slides) void retry(n.id);
  }
  function drop(selection: Selection | FrameSelection) {
    const nodeId = state.currentId;
    if (!nodeId) return;
    const frame = "visual" in selection && selection.visual ? teaching.frame(nodeId) : null;
    ask({ nodeId, selection, preset: null, question: null, source: "drop" }, undefined, frame ? look(nodeId, selection, frame) : undefined);
  }

  /* the render check */

  function watchReport(nodeId: string) {
    const html = state.nodes.find((n) => n.id === nodeId)?.html;
    setTimeout(() => {
      const node = state.nodes.find((n) => n.id === nodeId);
      if (!stopped && node && node.html === html && !state.busy.includes(nodeId)) dispatch({ type: "checked", nodeId, html });
    }, REPORT_LIMIT_MS);
  }

  /** Slides the student asked for again: the time since the question says nothing about those. */
  const retried = new Set<string>();
  /** Only the browser knows when a slide is there to be opened, so it tells the server for the speed page. */
  function reportShown(nodeId: string) {
    const run = state.asks.find((r) => r.nodeIds.includes(nodeId));
    if (run && !retried.has(nodeId)) void api(`/api/nodes/${encodeURIComponent(nodeId)}/shown`, { ms: Date.now() - run.at }).catch(() => {});
  }

  function report(nodeId: string, html: string, result: FrameReport) {
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node || node.kind !== "branch" || node.status !== "ready" || node.html !== html || state.busy.includes(nodeId)) return;
    // Slides from an earlier visit were checked then. If one is merely slow while the whole page loads,
    // that's no reason to have it made again; a problem it really reports still is.
    if (!state.checking.includes(nodeId) && result.ms >= SILENT_MS) return;
    if (judge(node, result) === "accept") dispatch({ type: "checked", nodeId, html });
    else void repair(node, result.issues);
  }

  async function repair(node: TreeNode, issues: FrameIssue[]) {
    dispatch({ type: "nodeBusy", nodeId: node.id, retry: false });
    const body: RepairRequest = { reason: "check", issues };
    try {
      const fixed = await api<TreeNode>(`/api/nodes/${encodeURIComponent(node.id)}/repair`, body);
      dispatch({ type: "nodeArrived", node: fixed });
      if (state.checking.includes(fixed.id)) watchReport(fixed.id);
    } catch {
      // Without a repair, a slide that merely looks crowded is still worth showing. A broken one isn't.
      if (issues.some((i) => i.kind === "error")) dispatch({ type: "nodeFailed", nodeId: node.id });
      else {
        dispatch({ type: "nodeArrived", node });
        dispatch({ type: "checked", nodeId: node.id, html: node.html });
      }
    }
  }

  async function retry(nodeId: string) {
    const before = state.nodes.find((n) => n.id === nodeId);
    if (!before || state.busy.includes(nodeId)) return;
    retried.add(nodeId);
    dispatch({ type: "nodeBusy", nodeId, retry: true });
    const body: RepairRequest = { reason: "retry", issues: [] };
    try {
      dispatch({ type: "nodeArrived", node: await api<TreeNode>(`/api/nodes/${encodeURIComponent(nodeId)}/repair`, body) });
    } catch (e) {
      const why = await whyNot(e);
      // A plain version can still be read, so it comes back. A slide that had failed has failed again.
      if (before.status === "ready") dispatch({ type: "nodeArrived", node: before });
      else dispatch({ type: "nodeFailed", nodeId });
      if (!why) return;
      // The question it came from is kept, as when it failed the first time.
      const run = before.status === "ready" ? undefined : state.asks.find((r) => r.nodeIds.includes(nodeId));
      if (run) dispatch({ type: "askAway", key: run.key, say: why.limit?.words ?? questionWords(why.away!), ended: false, until: why.limit?.opensAt });
      else dispatch({ type: "cannot", say: why.limit?.words ?? pressWords(why.away!) });
    }
  }

  async function promote(answerId: string) {
    if (state.promoting.includes(answerId)) return;
    dispatch({ type: "promoting", answerId });
    try {
      dispatch({ type: "promoted", answerId, node: await api<TreeNode>(`/api/answers/${encodeURIComponent(answerId)}/promote`, {}) });
    } catch (e) {
      const why = await whyNot(e);
      dispatch({ type: "promoteFailed", answerId });
      if (why) dispatch({ type: "cannot", say: why.limit?.words ?? pressWords(why.away!) });
    }
  }

  async function refresh() {
    dispatch({ type: "refreshing", on: true });
    const view = await api<SessionView>(`${path}/refresh`, {}).catch(() => null);
    if (view) dispatch({ type: "synced", view, now: Date.now() });
    dispatch({ type: "refreshing", on: false });
  }
  async function studyUnit(n: number) {
    await refresh();
    const ids = state.info?.units?.find((u) => u.n === n)?.slideIds ?? [];
    const first = state.nodes.find((x) => x.slideId && ids.includes(x.slideId));
    if (first) dispatch({ type: "goto", nodeId: first.id, teach: true });
    return !!first;
  }

  function setPrefs(changes: Partial<Prefs>) {
    const prefs = { ...state.prefs, ...changes };
    dispatch({ type: "prefs", prefs });
    // Their wishes only go along when they've edited them: he may have noted something that this page doesn't know yet.
    const body = JSON.stringify({ ...prefs, wishes: changes.wishes });
    // When the server can't be reached, the switch still counts for this visit.
    void fetch("/api/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body }).catch(() => {});
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch,
    start() {
      stopped = false;
      teaching.start();
      void load();
      dropOldKept();
      const stopListening = onAway((away, before) => {
        if (stopped) return;
        // Our server is there again and he still can't think. Lessons that are written already come now, and for the others he says the true reason.
        if (away && before !== "offline") return;
        told = false;
        dispatch(away ? { type: "teach", what: { type: "again" } } : { type: "thinksAgain" });
      });
      return () => {
        stopped = true;
        stopListening();
        teaching.stop();
        if (pollTimer) clearTimeout(pollTimer);
        pollTimer = null;
        clearTimeout(nextOffer?.timer);
        nextOffer = null;
      };
    },
    load, report, look, setPrefs,
    teach(what) {
      if ((what.type === "next" && pager?.next()) || (what.type === "back" && pager?.back())) return;
      dispatch({ type: "teach", what });
    },
    setPager: (next) => { pager = next; },
    attach: teaching.attach,
    frame: teaching.frame,
    ask, pick, drop,
    retry: (id) => void retry(id),
    promote: (id) => void promote(id),
    refresh: () => void refresh(),
    studyUnit,
    correct: (ids) => void sync(ids),
  };
}

/** Read a slice of the store. The selector must return something stable: a field, not a new object. */
export function useStore<T>(store: SessionStore, select: (s: SessionState) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.getState()), () => select(initialState));
}
