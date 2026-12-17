import { currentStep, initialLoop, loop, type LoopAction, type LoopState } from "../../lib/lesson/loop";
import type { FrameTarget, Lesson, LessonStep, Target, TreeNode } from "../../lib/types";

export const target = (n: number, text: string, patch: Partial<FrameTarget> = {}): FrameTarget =>
  ({ n, kind: "text", text, bbox: [0.1, n / 20, 0.5, n / 20 + 0.03], ...patch });
export const anchor = ({ n, kind, text }: FrameTarget): Target => ({ n, kind, text });

export const step = (id: string, patch: Partial<LessonStep> = {}): LessonStep =>
  ({ id, say: `Words of ${id}`, move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, detour: false, anchors: [], ...patch });
export const lesson = (nodeId: string, steps: (string | LessonStep)[], patch: Partial<Lesson> = {}): Lesson =>
  ({ id: `l-${nodeId}`, nodeId, version: 1, status: "ready", steps: steps.map((x) => (typeof x === "string" ? step(x) : x)), ...patch });

/** A student with a page. `do` takes shorthand for what has no details. */
export function student(nodes: TreeNode[], lessons: Lesson[] = [], start: string | null = nodes[0].id) {
  const me = {
    nodes,
    now: 0,
    s: initialLoop as LoopState,
    do(...actions: (LoopAction | "next" | "back")[]) {
      for (const a of actions) me.s = loop(me.s, typeof a === "string" ? { type: a } : a, { nodes: me.nodes, now: ++me.now });
      return me;
    },
    /** "n1 s2", or the slide alone when no step is showing. */
    get at() { return [me.s.nodeId, currentStep(me.s)?.id].filter(Boolean).join(" "); },
    get events() { return me.s.outbox.flatMap((x) => x.events); },
    get how() { return me.events.map((e) => (e.type === "step" ? `${e.nodeId} ${e.stepId} ${e.by}` : `${e.nodeId} ${e.type}`)); },
  };
  return me.do({ type: "opened", nodeId: start, teaching: true, lessons, places: [], memory: null, fresh: true });
}
