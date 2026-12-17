// Simulated students. Each one does whatever comes to mind while lessons arrive late, in pieces, broken, twice or never, and
// changes arrive in the wrong order. After everything that happens, the things that must always be true are checked.
// A failing run prints its seed and what was done. To run only that one: SEED=123 pnpm vitest run tests/lesson/students
import { describe, expect, it } from "vitest";
import {
  aimOf, currentStep, initialLoop, isSameStep, lessonsToAsk, loop, memoryOf, standing, stayMs, stepsOf, tapMeans,
  type LoopAction, type LoopMemory, type LoopState,
} from "../../lib/lesson/loop";
import type { FrameTarget, Lesson, LessonPlace, LessonStep, TreeNode } from "../../lib/types";
import { branch, node } from "../deck/fixtures";
import { anchor, step, target } from "./fixtures";

const RUNS = Number(process.env.RUNS ?? 400);
const MOVES = 110;

function dice(seed: number) {
  let a = seed * 2654435761;
  const roll = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { roll, chance: (p: number) => roll() < p, upTo: (n: number) => Math.floor(roll() * n), pick: <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)] };
}

const WORDS = ["Pump", "Tank", "Filter", "Rain", "Tap", "Pipe", "Roof", "Garden"];

/** The server as the page sees it: finished lessons, changes, and streams that each keep their own order but not each other's. */
class World {
  nodes: TreeNode[];
  lessons = new Map<string, Lesson>();
  places = new Map<string, LessonPlace>();
  streams: LoopAction[][] = [];
  asked = new Set<string>();
  slides = new Map<string, FrameTarget[]>();
  ids = 0;
  /** A writer who lets everything go on by itself. */
  hasty: boolean;

  constructor(readonly d: ReturnType<typeof dice>) {
    this.hasty = d.chance(0.25);
    const made = (id: string, parent: string, label: string, order: number) => branch(id, parent, label, order, { status: "ready", html: "x" });
    this.nodes = [
      node("n1", "1"), node("n2", "2"), node("n3", "3", { status: d.chance(0.2) ? "failed" : "ready" }), node("n4", "4"),
      made("a", "n2", "2.a", 1), { ...made("b", "n2", "2.b", 2), template: "game_sort" }, made("c", "a", "2.a.1", 1),
    ];
    for (const n of this.nodes) this.slides.set(n.id, WORDS.slice(0, 2 + d.upTo(6)).map((w, i) => target(i + 1, w)));
  }

  write(nodeId: string, detour = false): LessonStep {
    const { d } = this;
    const on = this.slides.get(nodeId)!;
    const [at, to] = [d.pick(on), d.pick(on)];
    const pace = this.hasty ? "auto" : d.pick(["press", "press", "auto", "auto", "click"] as const);
    return step(`s${++this.ids}`, {
      say: `Something about ${at.text}, number ${this.ids}`, move: d.pick(["point", "ring", "underline", "trace", "spotlight"] as const), at: at.n, to: to.n, pace, detour,
      check: pace === "click" ? { n: to.n, right: "Yes.", wrong: "No." } : null, anchors: [at, to].map(anchor),
    });
  }

  /** The page asks for a slide's lesson. */
  request(nodeId: string) {
    const { d } = this;
    this.asked.add(nodeId);
    let whole = this.lessons.get(nodeId);
    const isNew = !whole;
    whole ??= { id: `l${++this.ids}`, nodeId, version: 1, status: "ready", steps: Array.from({ length: 1 + d.upTo(5) }, () => this.write(nodeId)) };
    const kind = d.pick(["fine", "fine", "fine", "whole", "failed", "broken", "lost", "never"] as const);
    if (kind === "never") return;
    if (kind === "whole" || !isNew) {
      this.lessons.set(nodeId, whole);
      this.streams.push([{ type: "lesson", lesson: whole }]);
      return;
    }
    const { id, steps } = whole;
    const until = kind === "fine" ? steps.length : d.upTo(steps.length);
    const stream: LoopAction[] = kind === "failed" ? [] : [{ type: "lesson", lesson: { ...whole, status: "writing", steps: [] } }, ...steps.slice(0, until).map((x): LoopAction => ({ type: "step", lessonId: id, step: x }))];
    if (d.chance(0.3) && stream.length > 1) stream.push(stream[stream.length - 1]); // the same piece twice
    if (kind === "fine") stream.push({ type: "lesson", lesson: whole });
    else stream.push(kind === "lost" ? { type: "lessonLost", nodeId } : { type: "lessonFailed", nodeId });
    if (kind === "fine" || kind === "lost") this.lessons.set(nodeId, whole);
    this.streams.push(stream);
  }

  /** A question, with where the page says the lesson stood. */
  question(s: LoopState) {
    const { d } = this;
    const nodeId = s.nodeId!;
    const now = this.lessons.get(nodeId);
    const on = currentStep(s);
    if (!now || !on || !now.steps.some((x) => x.id === on.id)) return;
    const at = now.steps.findIndex((x) => x.id === on.id) + 1;
    const fresh = Array.from({ length: 1 + d.upTo(3) }, () => this.write(nodeId, true));
    const steps = d.chance(0.6)
      ? [...now.steps.slice(0, at), ...fresh, ...now.steps.slice(at)]
      : [...now.steps.slice(0, at), ...fresh.map((x) => ({ ...x, detour: false }))];
    const next: Lesson = { ...now, version: now.version + 1, steps };
    this.lessons.set(nodeId, next);
    const lesson = d.chance(0.08) ? { ...next, steps: next.steps.map((x, i) => (i ? x : { ...x, say: "Rewritten by mistake" })) } : next;
    if (!d.chance(0.1)) this.streams.push([{ type: "changed", lesson, after: on.id }]);
  }
}

/** Where a step is in the student's own order, or -1. */
const indexOf = (s: LoopState, id: string | undefined) => stepsOf(s.lessons[s.nodeId!], s.seen[s.nodeId!]).findIndex((x) => x.id === id);

function simulate(seed: number) {
  const d = dice(seed);
  const w = new World(d);
  const log: string[] = [];
  let now = 0;
  let s: LoopState = initialLoop;
  const c = () => ({ nodes: w.nodes, now });
  /** Every step as it was first shown. */
  const shown = new Map<string, Map<string, LessonStep>>();
  const versions = new Map<string, number>();
  let presses = 0;
  let autos = 0;
  /** What came up in this run, so that the checks aren't passed by runs in which nothing happens. */
  const met = { steps: 0, changes: 0, lateChanges: 0, dropped: 0, caughtUp: 0, rememberedSteps: 0, rememberedSlides: 0, byThemselves: 0, backInParent: 0, reloads: 0, taps: 0 };

  const check = (before: LoopState, a: LoopAction) => {
    const step = currentStep(s);
    const stands = standing(s, c());

    // There is a step, or one clear reason why not.
    if (stands === "step") expect(step, "a step shows").not.toBe(null);
    if (stands === "noLesson") expect(stepsOf(s.lessons[s.nodeId!])).toEqual([]);
    if (stands === "thinking") expect(s.lessons[s.nodeId!]?.status ?? "writing", "thinks only while something is coming").toBe("writing");
    if (step) {
      expect(s.lessons[s.nodeId!].steps).toContain(step);
      expect(s.seen[s.nodeId!]).toContain(step.id);
    }

    // Steps they've seen never change and never go away, as long as the lesson is the same one. It never gets older either.
    for (const { id, version, steps } of Object.values(s.lessons)) {
      expect(new Set(steps.map((x) => x.id)).size, "every step is there once").toBe(steps.length);
      for (const [stepId, was] of shown.get(id) ?? []) expect(isSameStep(was, steps.find((x) => x.id === stepId)), `${stepId} is as it was`).toBe(true);
      expect(version, `the version of ${id}`).toBeGreaterThanOrEqual(versions.get(id) ?? 0);
      versions.set(id, version);
    }
    if (step) {
      const { id } = s.lessons[s.nodeId!];
      shown.set(id, (shown.get(id) ?? new Map()).set(step.id, step));
    }

    // It points at what was meant, or at nothing.
    if (step) {
      const aim = aimOf(step, s.targets[s.nodeId!]);
      for (const [hit, n] of [[aim.at, step.at], [aim.to, step.to]] as const) {
        if (!hit) continue;
        expect(s.targets[s.nodeId!]).toContain(hit);
        expect(hit.text, "points at the right words").toBe(step.anchors.find((x) => x.n === n)!.text);
      }
    }

    // The slide changes only by something the student did: now, or with the one press that was remembered.
    if (s.nodeId !== before.nodeId && before.nodeId !== null) {
      const own = a.type === "next" || a.type === "back" || a.type === "goto" || a.type === "opened";
      expect(own || (before.wants === "press" && presses > 0), `${a.type} changed the slide`).toBe(true);
    }
    // Nothing moves under a box of theirs, or while nobody is looking.
    if ((before.boxed || before.away) && (s.boxed || s.away) && !["next", "back", "goto", "opened", "teaching"].includes(a.type)) {
      expect([s.nodeId, step?.id], "it moved under a box").toEqual([before.nodeId, currentStep(before)?.id]);
    }
    // A press is one step at the most, on this slide or onto the next one.
    if ((a.type === "next" || a.type === "back") && s.nodeId === before.nodeId && step && before.teaching) {
      const was = indexOf(s, currentStep(before)?.id ?? before.places[before.nodeId!]?.stepId);
      const is = indexOf(s, step.id);
      const answer = before.wants === "show" && !before.seen[s.nodeId!]?.includes(step.id);
      // A finished lesson starts again from the top when they come to it in the loop.
      const again = !currentStep(before) && before.places[before.nodeId!]?.done;
      if (was >= 0 && !answer && !again) expect(Math.abs(is - was), "one step at a time").toBeLessThanOrEqual(1);
    }
    // Presses don't pile up: never more moves than presses.
    const events = s.outbox.slice(before.outbox.length).flatMap((x) => x.events);
    if (a.type !== "sent" && a.type !== "opened") {
      for (const e of events) if (e.type === "step" && e.by === "next") presses--;
      expect(presses, "a press was used twice").toBeGreaterThanOrEqual(0);
      const steps = events.filter((e) => e.type === "step");
      expect(steps.length, "one step at a time").toBeLessThanOrEqual(1);
      // Never more than two in a row go on by themselves. The answer to a question is something they asked for.
      if (steps[0]?.by === "auto" && before.wants !== "show" && a.type !== "changed") autos++;
      else if (steps.length) autos = 0;
      expect(autos, "steps in a row by themselves").toBeLessThanOrEqual(2);
      // "Back" shows something they've seen.
      if (a.type === "back" && step && s.nodeId === before.nodeId) expect(before.seen[s.nodeId!], "back to a step they know").toContain(step.id);
    }
    // The end of a branch leads to the step after the one they had left, and not to one they know already.
    const parent = w.nodes.find((n) => n.id === before.nodeId)?.parentId;
    const left = parent ? before.places[parent] : undefined;
    const row = w.nodes.filter((n) => n.parentId === parent).sort((x, y) => x.order - y.order);
    if (a.type === "next" && s.nodeId !== before.nodeId && left && !left.done && row.at(-1)?.id === before.nodeId) {
      const known = before.seen[parent!] ?? []; // none when they came back before the lesson did
      const more = known.at(-1) !== left.stepId || before.lessons[parent!]?.steps.some((x) => !known.includes(x.id));
      if (more) expect(s.nodeId, "there was more to say on the slide it grew from").toBe(parent);
    }
    if (a.type === "next" && parent === s.nodeId && left && !left.done && step) {
      const known = before.seen[parent!] ?? []; // none when they came back before the lesson did
      expect(step.id, "after the step they left").toBe(known[known.indexOf(left.stepId) + 1] ?? step.id);
      if (known.at(-1) === left.stepId && step.id !== left.stepId) expect(known).not.toContain(step.id);
      if (step.id === left.stepId) expect(before.lessons[parent!]?.status ?? "none", "only when the next one isn't written yet").not.toBe("ready");
    }
    if (!s.teaching) {
      expect([step, stands, s.wants]).toEqual([null, "off", null]);
      expect(events.filter((e) => e.type === "step")).toEqual([]);
    }
    canGoOn();
    if (step && stands === "step" && !s.places[s.nodeId!].done) comesBack(step);
  };

  /** From anywhere, pressing "next" gets to the end of the course, also when nothing more ever arrives. */
  const canGoOn = () => {
    if (!s.teaching || !s.nodeId) return;
    let t = { ...s, away: false };
    for (let i = 0; i < 400; i++) {
      if (t.ended) return;
      const was = t;
      t = loop(t, { type: "next" }, c());
      expect(t, "a press does something").not.toBe(was);
      t = loop(t, { type: "late", nodeId: t.nodeId! }, c());
    }
    expect.unreachable("never got to the end");
  };

  /** Away to another slide and back: the same step again, after one press. */
  const comesBack = (step: LessonStep) => {
    const here = s.nodeId!;
    const other = w.nodes.find((n) => n.id !== here)!.id;
    let t = { ...s, boxed: false, away: false };
    t = loop(t, { type: "goto", nodeId: other, teach: false }, c());
    t = loop(t, { type: "goto", nodeId: here, teach: false }, c());
    expect(currentStep(t), "it waits").toBe(null);
    t = loop(t, { type: "next" }, c());
    expect([t.nodeId, currentStep(t)?.id], "back at their step").toEqual([here, step.id]);
  };

  const count = (before: LoopState, a: LoopAction) => {
    const events = a.type === "sent" || a.type === "opened" ? [] : s.outbox.slice(before.outbox.length).flatMap((x) => x.events);
    met.steps += events.filter((e) => e.type === "step").length;
    met.byThemselves += events.filter((e) => e.type === "step" && e.by === "auto").length;
    met.taps += a.type === "tap" ? 1 : 0;
    met.reloads += a.type === "opened" ? 1 : 0;
    if (a.type === "changed") {
      const is = s.lessons[a.lesson.nodeId]?.version === a.lesson.version;
      met[is ? "changes" : "dropped"]++;
      if (is && before.seen[a.lesson.nodeId]?.at(-1) !== a.after) met.lateChanges++;
    }
    if (Object.keys(before.behind).length > Object.keys(s.behind).length) met.caughtUp++;
    if (before.wants === "press" && a.type !== "next" && a.type !== "goto" && a.type !== "back") {
      if (s.nodeId !== before.nodeId) met.rememberedSlides++;
      else if (events.length) met.rememberedSteps++;
    }
    if (a.type === "next" && s.nodeId !== before.nodeId && w.nodes.find((n) => n.id === before.nodeId)?.parentId === s.nodeId) met.backInParent++;
  };

  const act = (a: LoopAction) => {
    const before = s;
    now++;
    log.push(`${JSON.stringify(a.type === "opened" ? { type: a.type, nodeId: a.nodeId, fresh: a.fresh } : a.type === "lesson" || a.type === "changed"
      ? { ...a, lesson: `${a.lesson.id} v${a.lesson.version} ${a.lesson.status} ${a.lesson.steps.map((x) => x.id)}` } : a.type === "step" ? { ...a, step: a.step.id } : a.type === "targets" ? { type: a.type, nodeId: a.nodeId, is: a.targets.map((t) => t.text) } : a)}`);
    if (a.type === "next") presses = Math.min(presses, before.wants === "press" ? 1 : 0) + 1;
    else if (a.type === "back" || a.type === "opened" || (a.type === "teaching" && a.on !== s.teaching) || (a.type === "goto" && a.nodeId !== s.nodeId) || (a.type === "boxed" && a.on)) presses = 0;
    s = loop(s, a, c());
    log.push(`    → ${s.nodeId} ${currentStep(s)?.id ?? "-"} ${standing(s, c())}${s.wants ? ` wants ${s.wants}` : ""}${s.boxed ? " boxed" : ""}${s.away ? " away" : ""}`);
    count(before, a);
    check(before, a);
    // What the store does after every change.
    for (const id of lessonsToAsk(s, c())) if (!w.asked.has(id)) w.request(id);
  };

  /** The server takes the oldest moves. */
  const send = () => {
    const count = 1 + d.upTo(s.outbox.length);
    for (const { place } of s.outbox.slice(0, count)) if (place) w.places.set(place.nodeId, place);
    if (s.outbox.length) act({ type: "sent", count });
  };
  const reload = () => {
    const here = s.nodeId!;
    const memory: LoopMemory = JSON.parse(JSON.stringify(memoryOf(s)));
    const was = s.places;
    w.streams = [];
    w.asked.clear();
    shown.clear();
    s = { ...initialLoop };
    act({ type: "opened", nodeId: here, teaching: true, lessons: [...w.lessons.values()], places: [...w.places.values()], memory, fresh: false });
    expect(currentStep(s), "waits after a reload").toBe(null);
    // Nothing of where they stood is lost, unless that step is gone from the lesson the server has.
    for (const [nodeId, place] of Object.entries(was)) {
      const there = w.lessons.get(nodeId);
      if (there?.id === place.lessonId && there.steps.some((x) => x.id === place.stepId)) expect(s.places[nodeId], `the place on ${nodeId}`).toEqual(place);
    }
  };

  const student: [number, () => void][] = [
    [30, () => act({ type: "next" })],
    [7, () => act({ type: "back" })],
    [10, () => {
      const on = s.targets[s.nodeId!] ?? [];
      const n = d.chance(0.2) || !on.length ? null : d.pick(on).n;
      const means = tapMeans(s, w.nodes.find((x) => x.id === s.nodeId)!, s.boxed, n !== null);
      if (means === "next") act({ type: "next" });
      else if (means === "check") act({ type: "tap", n });
      else if (means === "ask") act({ type: "boxed", on: true });
      else if (means === "close") act({ type: "boxed", on: false });
    }],
    [7, () => act({ type: "goto", nodeId: d.pick(w.nodes).id, teach: d.chance(0.4) })],
    [8, () => act({ type: "boxed", on: !s.boxed })],
    [6, () => w.question(s)],
    [2, () => act({ type: "teaching", on: false })],
    [12, () => act({ type: "teaching", on: true })],
    [2, () => act({ type: "away", on: !s.away })],
    [2, () => act({ type: "touched", onSlide: true })],
    [3, () => act({ type: "play", nodeId: s.nodeId!, play: { item: "x", right: true, tries: 1, got: 1, total: 1, done: d.chance(0.5) } })],
    [2, reload],
  ];
  const around: [number, () => void][] = [
    [40, () => {
      const stream = w.streams.length ? d.pick(w.streams) : null;
      if (!stream) return;
      const a = stream.shift()!;
      if (!stream.length) w.streams.splice(w.streams.indexOf(stream), 1);
      if (a.type === "lessonFailed" || a.type === "lessonLost" || (a.type === "lesson" && a.lesson.status !== "writing")) w.asked.delete(a.type === "lesson" ? a.lesson.nodeId : a.nodeId);
      act(a);
    }],
    [30, () => { if (stayMs(s) !== null) act({ type: "time", stepId: currentStep(s)!.id }); }],
    [3, () => act({ type: "time", stepId: `s${d.upTo(w.ids + 1)}` })], // a timer from some other step
    [8, () => act({ type: "stayed", nodeId: d.chance(0.8) ? s.nodeId! : d.pick(w.nodes).id })],
    [4, () => act({ type: "late", nodeId: d.chance(0.8) ? s.nodeId! : d.pick(w.nodes).id })],
    [8, () => {
      // The slide as it is now: things may have moved, gone, or come.
      const id = d.chance(0.8) ? s.nodeId! : d.pick(w.nodes).id;
      const on = w.slides.get(id)!;
      const is = d.chance(0.6) ? on : on.filter(() => d.chance(0.7)).map((t, i) => ({ ...t, n: i + 1 }));
      act({ type: "targets", nodeId: id, targets: is });
    }],
    [12, send],
    [3, () => {
      // A slide gets made, fails, or is made again.
      const n = d.pick(w.nodes);
      w.nodes = w.nodes.map((x) => (x === n ? { ...n, status: n.status === "ready" ? d.pick(["pending", "failed"] as const) : "ready" } : x));
      if (w.nodes.every((x) => x.status !== "ready")) w.nodes = w.nodes.map((x) => ({ ...x, status: "ready" }));
      act({ type: "slides" });
    }],
  ];
  const any = (list: [number, () => void][]) => {
    let at = d.roll() * list.reduce((sum, [weight]) => sum + weight, 0);
    return (list.find(([weight]) => (at -= weight) < 0) ?? list[0])[1]();
  };

  try {
    act({ type: "opened", nodeId: "n1", teaching: true, lessons: [], places: [], memory: null, fresh: true });
    for (let i = 0; i < MOVES; i++) any(d.chance(0.5) ? student : around);
    // In the end the server knows exactly where they stand.
    while (s.outbox.length) send();
    for (const [nodeId, place] of Object.entries(s.places)) expect(w.places.get(nodeId), `the server's place on ${nodeId}`).toEqual(place);
  } catch (e) {
    throw new Error(`SEED=${seed}\n${log.slice(-40).join("\n")}\n\n${(e as Error).message}`, { cause: e });
  }
  return met;
}

describe("simulated students", () => {
  const only = process.env.SEED;
  it(only ? `seed ${only}` : `${RUNS} of them`, () => {
    if (only) return void simulate(Number(only));
    const sum: Record<string, number> = {};
    for (let seed = 1; seed <= RUNS; seed++) for (const [what, n] of Object.entries(simulate(seed))) sum[what] = (sum[what] ?? 0) + n;
    if (process.env.RUNS) console.log(sum);
    expect(sum.steps / RUNS).toBeGreaterThan(10);
    for (const [what, n] of Object.entries(sum)) expect(n / RUNS, `${what} came up often enough`).toBeGreaterThan(0.02);
  }, 600_000);
});
