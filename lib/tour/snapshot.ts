// What the tour reads from a study session, and what happened between two readings. Pure: the deck's store goes in, plain
// data comes out, so every rule about "did the student do it" can be tested without a page.
import { shownNodes, type SessionState } from "../client/session-store";
import { pathTo } from "../client/tree";
import { aimOf, currentStep, lineKey, lineNow, playClock, stepsAt, streamOf, trackOf, type LoopState } from "../lesson/loop";
import type { AskEvent, BBox, TreeNode } from "../types";

export interface AskSeen {
  key: string;
  source: AskEvent["source"];
  failed: boolean;
}

export interface Snap {
  nodeId: string | null;
  /** The step on screen, and where it is in the order the student gets them. */
  stepId: string | null;
  at: number;
  /** Steps in a row that came by themselves. 0 after a step the student asked for. */
  row: number;
  /** What's on screen isn't the lesson: an answer, a slide made for them, or a slide they went to themselves. */
  aside: boolean;
  /** The answer whose step is on screen: its id. null on a step of a lesson. */
  answer: string | null;
  teaching: boolean;
  /** Play: he reads each step out loud and goes on by himself. paused: Play is on, and he waits for Space. */
  play: boolean;
  paused: boolean;
  /** In Play: he has said the step on screen and now waits for them, for an answer to his question or a pick from his offers. */
  waits: boolean;
  /** The step on screen offers to make a slide (a game, a quiz): he asks before he makes it. */
  offersSlide: boolean;
  /** The lines he has said to the end, out loud (lineKey). */
  said: string[];
  asks: AskSeen[];
  /** Slides made for them in this session, in the order they came. */
  made: { id: string; ready: boolean }[];
  /** Games and quizzes played to the end. */
  finished: string[];
  /** The number of the course's slide they're on: 3 also on a slide made from slide 3. null before one is open. */
  slide: number | null;
  /** The board open over the deck: its id. null on the slide. */
  board: string | null;
}

export const EMPTY: Snap = {
  nodeId: null, stepId: null, at: -1, row: 0, aside: false, answer: null, teaching: true, play: false, paused: false, waits: false, offersSlide: false, said: [], asks: [], made: [],
  finished: [], slide: null, board: null,
};

/** The lines said to the end. */
function saidOf(voiced: LoopState["voiced"]): string[] {
  return Object.keys(voiced).filter((k) => voiced[k] === "done");
}

function waitsForThem(loop: LoopState, nodes: TreeNode[]): boolean {
  if (!loop.play || loop.paused || loop.asking || loop.wants || !currentStep(loop)) return false;
  const line = lineNow(loop);
  return (!line || loop.voiced[lineKey(line)] === "done") && playClock(loop, nodes) === null;
}

export function snapshot(s: Pick<SessionState, "loop" | "nodes" | "checking" | "asks" | "prefs">): Snap {
  const nodes = shownNodes(s);
  const { loop } = s;
  const step = currentStep(loop);
  const nodeId = loop.nodeId;
  const stream = step && nodeId ? streamOf(loop, nodeId, step.id) : null;
  return {
    nodeId,
    stepId: step?.id ?? null,
    at: step && nodeId ? stepsAt(loop, nodeId).indexOf(step) : -1,
    row: loop.row,
    aside: trackOf(loop, { nodes, now: 0 }).aside,
    answer: stream?.aside ? stream.id : null,
    teaching: s.prefs.teaching,
    play: loop.play,
    // They pressed Start before his lesson had come: the press is remembered, and he isn't waiting for another one.
    paused: loop.paused && loop.wants !== "press",
    waits: waitsForThem(loop, nodes),
    offersSlide: step?.act?.type === "offer" && step.act.options.some((o) => !!o.format),
    said: saidOf(loop.voiced),
    asks: s.asks.map((r) => ({ key: r.key, source: r.event.source, failed: r.phase === "failed" })),
    made: nodes.filter((n) => n.kind === "branch").map((n) => ({ id: n.id, ready: n.status === "ready" })),
    finished: loop.finished,
    slide: nodeId ? pathTo(nodes, nodeId)[0]?.order ?? null : null,
    board: loop.board?.boardId ?? null,
  };
}

/** Something the student did, or that came of it. */
export type TourEvent =
  /** They went on to the next step themselves. */
  | { type: "forward" }
  | { type: "asked"; source: AskEvent["source"] }
  | { type: "askFailed" }
  /** An answer has begun on screen. */
  | { type: "answered" }
  /** From an answer, or a slide away from the lesson, back to a step of the lesson. */
  | { type: "resumed" }
  | { type: "made"; nodeId: string }
  | { type: "ready"; nodeId: string }
  | { type: "opened"; nodeId: string }
  /** He has said a line out loud to its end. */
  | { type: "said" }
  /** They stopped him in Play, and let him go on. */
  | { type: "paused" }
  | { type: "goesOn" }
  /** A game or quiz was played to the end. */
  | { type: "played"; nodeId: string }
  /** A board opened over the deck, and closed again: back to the slide. */
  | { type: "boardOpened"; boardId: string }
  | { type: "boardClosed" };

/** What happened between two readings, in the order it happened. */
export function eventsBetween(prev: Snap, next: Snap): TourEvent[] {
  const events: TourEvent[] = [];
  const known = new Set(prev.asks.map((a) => a.key));
  for (const a of next.asks) if (!known.has(a.key)) events.push({ type: "asked", source: a.source });
  for (const a of next.asks) {
    const was = prev.asks.find((b) => b.key === a.key);
    if (a.failed && !was?.failed) events.push({ type: "askFailed" });
  }
  const moved = !!prev.stepId && !!next.stepId && prev.stepId !== next.stepId;
  // Steps that come by themselves count up `row`, and an answer or Resume is a change of stream, not a step on.
  if (moved && next.row === 0 && prev.aside === next.aside && prev.answer === next.answer && (next.nodeId !== prev.nodeId || next.at > prev.at)) {
    events.push({ type: "forward" });
  }
  if (next.answer && next.stepId && next.answer !== prev.answer) events.push({ type: "answered" });
  if (prev.aside && prev.stepId && !next.aside && next.stepId) events.push({ type: "resumed" });
  const before = new Map(prev.made.map((m) => [m.id, m.ready]));
  for (const m of next.made) {
    if (!before.has(m.id)) events.push({ type: "made", nodeId: m.id });
    if (m.ready && !before.get(m.id)) events.push({ type: "ready", nodeId: m.id });
  }
  if (next.nodeId && next.nodeId !== prev.nodeId && next.made.some((m) => m.id === next.nodeId)) events.push({ type: "opened", nodeId: next.nodeId });
  if (prev.play && next.play && prev.paused !== next.paused) events.push({ type: next.paused ? "paused" : "goesOn" });
  const said = new Set(prev.said);
  if (next.said.some((k) => !said.has(k))) events.push({ type: "said" });
  for (const id of next.finished) if (!prev.finished.includes(id)) events.push({ type: "played", nodeId: id });
  if (prev.board && prev.board !== next.board) events.push({ type: "boardClosed" });
  if (next.board && next.board !== prev.board) events.push({ type: "boardOpened", boardId: next.board });
  return events;
}

/** Everything he is talking about at this moment, as boxes on the slide: what he points at, and what he has drawn. */
export function talkedAbout(loop: LoopState): BBox[] {
  const step = currentStep(loop);
  const nodeId = loop.nodeId;
  if (!step || !nodeId) return [];
  const targets = loop.targets[nodeId];
  const told = loop.told[nodeId];
  const aim = aimOf(step, targets, told);
  const boxes = [aim.at?.bbox, aim.to?.bbox];
  if (step.act?.type === "draw") {
    for (const mark of step.act.marks) {
      const drawn = aimOf({ ...mark, anchors: step.anchors }, targets, told);
      boxes.push(drawn.at?.bbox, drawn.to?.bbox);
    }
  }
  return boxes.filter((b): b is BBox => !!b);
}
