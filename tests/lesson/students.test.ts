// Simulated students. Each one does whatever comes to mind while lessons arrive late, in pieces, broken, twice or never, and
// changes arrive in the wrong order. They ask, ask again before the answer is there, and go back to the lesson. After everything
// that happens, the things that must always be true are checked.
// A failing run prints its seed and what was done. To run only that one: SEED=123 pnpm vitest run tests/lesson/students
import { describe, expect, it } from "vitest";
import {
  aimOf, currentStep, initialLoop, isSameStep, lessonsToAsk, loop, memoryOf, openAside, standing, stayMs, stepsAt, streamOf, tapMeans, trackOf,
  type LoopAction, type LoopMemory, type LoopState,
} from "../../lib/lesson/loop";
import type { FrameTarget, Lesson, LessonPlace, LessonStep, StepAct, TreeNode } from "../../lib/types";
import { branch, node } from "../deck/fixtures";
import { anchor, step, target } from "./fixtures";

const RUNS = Number(process.env.RUNS ?? 400);
const MOVES = 130;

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
  /** Every answer, as the server has it: it's always ahead of the page. */
  answers = new Map<string, Lesson>();
  /** The last question on each slide, and whether something of its answer can still come. */
  last = new Map<string, { eventId: string; waits: boolean }>();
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
    const act = d.pick([{ type: "reply" }, { type: "choose", options: [{ label: "Yes", reply: "Right.", right: true }, { label: "No", reply: "Look again.", right: false }] }, { type: "remember", text: "Likes pumps" }] as const);
    const pace = this.hasty ? "auto" : d.pick(["press", "press", "auto", "auto", "click"] as const);
    return step(`s${++this.ids}`, {
      say: `Something about ${at.text}, number ${this.ids}`, move: d.pick(["point", "ring", "underline", "trace", "spotlight"] as const), at: at.n, to: to.n, pace, detour,
      check: pace === "click" ? { n: to.n, right: "Yes.", wrong: "No." } : null, anchors: [at, to].map(anchor), ...(d.chance(0.1) && { act: structuredClone(act) as StepAct }),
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

  /** A question that is answered beside the lesson. */
  ask(s: LoopState) {
    const { d } = this;
    const nodeId = s.nodeId!;
    const eventId = `e${++this.ids}`;
    const id = `l-${eventId}`;
    const kind = d.pick(["fine", "fine", "fine", "failed", "refused", "lost"] as const);
    const steps = Array.from({ length: 1 + d.upTo(4) }, (_, i): LessonStep => ({
      ...this.write(nodeId), id: `${id}.${i + 1}`, ...(d.chance(0.1) && { act: { type: "go", nodeId: d.pick(this.nodes).id, stepId: d.chance(0.3) ? "s1" : null } }),
    }));
    const begun: Lesson = { id, nodeId, aside: { eventId, after: null }, version: 1, status: "writing", steps: [] };
    this.last.set(nodeId, { eventId, waits: true });
    const end: LoopAction = { type: "lessonFailed", nodeId, lessonId: id };
    if (kind === "refused") return void this.streams.push([end]);
    const until = kind === "fine" ? steps.length : d.upTo(steps.length + 1);
    const whole: Lesson = { ...begun, status: kind === "failed" ? "failed" : "ready", steps: kind === "failed" ? steps.slice(0, until) : steps };
    this.answers.set(id, whole);
    const pieces = steps.slice(0, until).map((step): LoopAction => ({ type: "step", lessonId: id, step }));
    // lost: the rest is picked up from the session, whole.
    this.streams.push([{ type: "lesson", lesson: begun }, ...pieces, kind === "failed" ? end : { type: "lesson", lesson: whole }]);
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
const indexOf = (s: LoopState, id: string | undefined) => stepsAt(s, s.nodeId!).findIndex((x) => x.id === id);
const streamNow = (s: LoopState) => { const step = currentStep(s); return step && streamOf(s, s.nodeId!, step.id); };
const everything = (s: LoopState) => [...Object.values(s.lessons), ...Object.values(s.asides).flat()];
/** There is an answer here that they haven't begun. */
const isNew = (s: LoopState, nodeId: string) => !!openAside(s, nodeId) && !openAside(s, nodeId)!.steps.some((x) => s.seen[nodeId]?.includes(x.id));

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
  const met = { steps: 0, changes: 0, lateChanges: 0, dropped: 0, caughtUp: 0, rememberedSteps: 0, rememberedSlides: 0, byThemselves: 0, backInParent: 0, reloads: 0, taps: 0, answers: 0, answersElsewhere: 0, overtaken: 0, intoTheLesson: 0, resumed: 0, withoutTeaching: 0, takenThere: 0, takenBack: 0 };

  const check = (before: LoopState, a: LoopAction) => {
    const step = currentStep(s);
    const stands = standing(s, c());

    // There is a step, or one clear reason why not.
    if (stands === "step") expect(step, "a step shows").not.toBe(null);
    if (stands === "noLesson") expect(stepsAt(s, s.nodeId!)).toEqual([]);
    if (stands === "thinking" && !s.asking) {
      expect([s.lessons[s.nodeId!]?.status ?? "writing", openAside(s, s.nodeId!)?.status], "thinks only while something is coming").toContain("writing");
    }
    if (step) expect(s.seen[s.nodeId!]).toContain(step.id);

    // Away from the lesson there is always a way back, and in it there is nothing to go back to.
    const stream = streamNow(s);
    const track = trackOf(s, c());
    if (stream?.aside) expect([track.aside, s.teaching ? !!s.home : !track.canResume]).toEqual([true, true]);
    const isOwnSlide = w.nodes.find((n) => n.id === s.nodeId)?.kind === "trunk";
    if (stream && !stream.aside && isOwnSlide && s.home && step !== currentStep(before)) expect([before.wants, currentStep(before)?.act?.type], "he took them there").toContain("go");
    // When he has asked them something, he waits.
    if (a.type === "time" && ["reply", "choose"].includes(currentStep(before)?.act?.type ?? "") && before.reply !== "right") expect(step).toBe(currentStep(before));
    // An answer never runs on into the lesson by itself.
    if (a.type === "time" && streamNow(before)?.aside) expect(stream?.id, "stays in the answer").toBe(streamNow(before)!.id);
    // Only what they asked last takes over the bubble. With "next" they get whatever comes next.
    if (before.wants !== "press" && stream?.aside && stream.id !== streamNow(before)?.id && (a.type === "step" || a.type === "lesson")) expect(stream.aside.eventId).toBe(w.last.get(s.nodeId!)!.eventId);

    // Steps they've seen never change and never go away, as long as the lesson is the same one. It never gets older either.
    for (const { id, version, steps } of everything(s)) {
      expect(new Set(steps.map((x) => x.id)).size, "every step is there once").toBe(steps.length);
      for (const [stepId, was] of shown.get(id) ?? []) expect(isSameStep(was, steps.find((x) => x.id === stepId)), `${stepId} is as it was`).toBe(true);
      expect(version, `the version of ${id}`).toBeGreaterThanOrEqual(versions.get(id) ?? 0);
      versions.set(id, version);
    }
    if (step) {
      const { id } = stream!;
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
      const own = ["next", "back", "goto", "resume", "opened"].includes(a.type);
      expect(own || (before.wants === "press" && presses > 0), `${a.type} changed the slide`).toBe(true);
    }
    // Nothing moves under a box of theirs, or while nobody is looking.
    if ((before.boxed || before.away) && (s.boxed || s.away) && !["next", "back", "goto", "resume", "opened", "teaching", "forget"].includes(a.type)) {
      expect([s.nodeId, step?.id], "it moved under a box").toEqual([before.nodeId, currentStep(before)?.id]);
    }
    // A press is one step at the most, on this slide or onto the next one.
    if ((a.type === "next" || a.type === "back") && s.nodeId === before.nodeId && step && before.teaching) {
      const was = indexOf(s, currentStep(before)?.id ?? before.places[before.nodeId!]?.stepId);
      const is = indexOf(s, step.id);
      const answer = (before.wants === "show" || isNew(before, s.nodeId!)) && !before.seen[s.nodeId!]?.includes(step.id);
      const led = currentStep(before)?.act?.type === "go";
      // A finished lesson starts again from the top when they come to it in the loop.
      const again = !currentStep(before) && before.places[before.nodeId!]?.done;
      if (was >= 0 && !answer && !again && !led) expect(Math.abs(is - was), "one step at a time").toBeLessThanOrEqual(1);
    }
    // Presses don't pile up: never more moves than presses.
    const events = s.outbox.slice(before.outbox.length).flatMap((x) => x.events);
    if (a.type !== "sent" && a.type !== "opened") {
      for (const e of events) if (e.type === "step" && e.by === "next") presses--;
      expect(presses, "a press was used twice").toBeGreaterThanOrEqual(0);
      const steps = events.filter((e) => e.type === "step");
      expect(steps.length, "one step at a time").toBeLessThanOrEqual(1);
      // Never more than two in a row go on by themselves. The answer to a question is something they asked for.
      if (steps[0]?.by === "auto") autos++;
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
      if (more && currentStep(before)?.act?.type !== "go") expect(s.nodeId, "there was more to say on the slide it grew from").toBe(parent);
    }
    if (a.type === "next" && parent === s.nodeId && left && !left.done && step && currentStep(before)?.act?.type !== "go" && !isNew(before, parent!)) {
      const known = before.seen[parent!] ?? []; // none when they came back before the lesson did
      expect(step.id, "after the step they left").toBe(known[known.indexOf(left.stepId) + 1] ?? step.id);
      if (known.at(-1) === left.stepId && step.id !== left.stepId) expect(known).not.toContain(step.id);
      if (step.id === left.stepId) expect(before.lessons[parent!]?.status ?? "none", "only when the next one isn't written yet").not.toBe("ready");
    }
    // Without teaching there are only answers.
    if (!s.teaching) {
      expect(!step || !!stream!.aside).toBe(true);
      if (!step && !s.asking) expect(stands).toBe("off");
      for (const e of events) if (e.type === "step") expect(e.lessonId).toMatch(/^l-e/);
    }
    canGoOn();
    const isLast = stepsAt(s, s.nodeId!).at(-1) === step;
    if (s.teaching && step && stands === "step" && !(s.places[s.nodeId!].done && isLast) && !isNew(s, s.nodeId!)) comesBack(step);
    if (track.canResume) resumes();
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

  /** The button leads to the lesson, and from there "next" goes on with the lesson and not with the answer. */
  const resumes = () => {
    if (isNew(s, s.home!.nodeId)) return; // then that comes first
    let t = loop(s, { type: "resume" }, c());
    if (t.ended) return expect(s.home!.over, "they were through with the course").toBe(true);
    const step = currentStep(t);
    if (!step) return expect([t.home, t.wants], "the lesson isn't written yet").toEqual([null, "start"]);
    const own = t.lessons[t.nodeId!];
    expect(own.steps).toContain(step);
    if (s.home!.over && t.nodeId !== s.home!.nodeId) return; // they were through with that slide, so it's the one after it
    if (s.home!.stepId && own.steps.some((x) => x.id === s.home!.stepId)) expect([t.nodeId, step.id]).toEqual([s.home!.nodeId, s.home!.stepId]);
    const here = t.nodeId;
    const wasReading = !s.lessons[here!] || s.places[here!]?.lessonId !== s.lessons[here!].id;
    t = loop(t, { type: "next" }, c());
    if (t.nodeId === here && wasReading) expect(streamNow(t)?.aside, "not into an answer").toBeUndefined();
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
    const [was, is] = [streamNow(before), streamNow(s)];
    if (is?.aside && is.id !== was?.id) met.answers++;
    if (a.type === "step" && a.lessonId.startsWith("l-e") && !everything(before).find((l) => l.id === a.lessonId)?.steps.length && !is) met.answersElsewhere++;
    if ((a.type === "step" || a.type === "lesson") && a.passed && s.closed.length > before.closed.length) met.overtaken++;
    if (a.type === "next" && was?.aside && is && !is.aside && s.nodeId === before.nodeId) met.intoTheLesson++;
    if (a.type === "resume" && s !== before) met.resumed++;
    if (!s.teaching && is?.aside && a.type === "next") met.withoutTeaching++;
    if (a.type === "next" && currentStep(before)?.act?.type === "go" && s.nodeId !== before.nodeId) met.takenThere++;
    if (a.type === "forget" && s !== before) met.takenBack++;
  };

  /** Whether the answer to the last question here is still to begin: the store tells the loop after every change. */
  const isAwaited = () => {
    const last = w.last.get(s.nodeId!);
    return !!last?.waits && !s.asides[s.nodeId!]?.some((l) => l.aside!.eventId === last.eventId && l.steps.length);
  };
  const act = (a: LoopAction) => {
    if (a.type === "lesson" && a.lesson.aside) a = { ...a, passed: w.last.get(a.lesson.nodeId)?.eventId !== a.lesson.aside.eventId };
    if (a.type === "step" && a.lessonId.startsWith("l-e")) a = { ...a, passed: ![...w.last.values()].some((x) => `l-${x.eventId}` === (a as { lessonId: string }).lessonId) };
    if (a.type === "lessonFailed" && a.lessonId) for (const x of w.last.values()) if (`l-${x.eventId}` === a.lessonId) x.waits = false;
    perform(a);
    if (s.nodeId && isAwaited() !== s.asking) perform({ type: "asking", on: isAwaited() });
  };
  const perform = (a: LoopAction) => {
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
    const home = s.home;
    const open = Object.keys(s.asides).map((id) => openAside(s, id)?.id);
    for (const x of w.last.values()) x.waits = false;
    s = { ...initialLoop };
    act({ type: "opened", nodeId: here, teaching: true, lessons: [...w.lessons.values(), ...w.answers.values()], places: [...w.places.values()], memory, fresh: false });
    expect(currentStep(s), "waits after a reload").toBe(null);
    if (home) expect(s.home, "the way back is still there").toEqual(home);
    for (const id of open) if (id) expect(Object.keys(s.asides).map((n) => openAside(s, n)?.id).some((x) => x === id || Number(x?.slice(3)) > Number(id.slice(3))), "the answer goes on, or a later one").toBe(true);
    // Nothing of where they stood is lost, unless that step is gone from the lesson the server has.
    for (const [nodeId, place] of Object.entries(was)) {
      const there = [w.lessons.get(nodeId), w.answers.get(place.lessonId)].find((l) => l?.id === place.lessonId);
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
    [8, () => w.ask(s)],
    [4, () => { if (trackOf(s, c()).canResume) act({ type: "resume" }); }],
    [1, () => {
      // The sentence went on: the last question is taken back, and whatever was still coming for it.
      const last = w.last.get(s.nodeId!);
      if (!last) return;
      w.streams = w.streams.filter((x) => !x.some((y) => (y.type === "lesson" && y.lesson.aside?.eventId === last.eventId) || ("lessonId" in y && y.lessonId === `l-${last.eventId}`)));
      w.answers.delete(`l-${last.eventId}`);
      w.last.delete(s.nodeId!);
      act({ type: "forget", eventId: last.eventId });
      expect(everything(s).some((l) => l.aside?.eventId === last.eventId)).toBe(false);
    }],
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
      if (a.type === "lessonFailed" || a.type === "lessonLost" || (a.type === "lesson" && a.lesson.status !== "writing" && !a.lesson.aside)) w.asked.delete(a.type === "lesson" ? a.lesson.nodeId : a.nodeId);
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
