// Each row of the tables in docs/TEACHING.md, under the same headings.
import { describe, expect, it } from "vitest";
import {
  aimOf, canApply, checkTap, countWords, currentStep, findTarget, lessonsToAsk, loop, memoryOf, playClock, readingMs, standing, stayMs, stepKey, stepsOf, tapMeans, trackOf,
  type LoopAction,
} from "../../lib/lesson/loop";
import type { LessonStep, Play } from "../../lib/types";
import { branch, node } from "../deck/fixtures";
import { anchor, lesson, step, student, target } from "./fixtures";

const made = (id: string, parent: string, label: string, order: number, patch = {}) => branch(id, parent, label, order, { status: "ready", html: "x", ...patch });
const trunk = [node("n1", "1"), node("n2", "2"), node("n3", "3")];
const tree = [...trunk, made("a", "n2", "2.a", 1), made("b", "n2", "2.b", 2)];
const three = ["s1", "s2", "s3"];
const all = tree.map((n) => lesson(n.id, three));
const jump = (nodeId: string): LoopAction => ({ type: "goto", nodeId, teach: false });
const open = (nodeId: string): LoopAction => ({ type: "goto", nodeId, teach: true });
const box = (on: boolean): LoopAction => ({ type: "boxed", on });
const ctx = (me: { nodes: typeof tree; now: number }) => ({ nodes: me.nodes, now: me.now });
const stands = (me: ReturnType<typeof student>) => standing(me.s, ctx(me));
const played = (patch: Partial<Play> = {}): Play => ({ item: "x", right: true, tries: 1, got: 1, total: 1, done: false, ...patch });

describe("moving around", () => {
  it("next: one step at a time, and after the last one the next slide, taught from its first step", () => {
    const me = student(tree, all);
    expect(me.at).toBe("n1 s1");
    expect(me.do("next").at).toBe("n1 s2");
    expect(me.do("next", "next").at).toBe("n2 s1");
    expect(me.how).toEqual(["n1 s1 arrive", "n1 s2 next", "n1 s3 next", "n2 s1 arrive"]);
    expect(me.s.places.n1).toMatchObject({ stepId: "s3", done: true });
  });

  it("back: one step, and on the first step the last one of the slide before", () => {
    const me = student(tree, all).do("next", "next", "next", "back");
    expect(me.at).toBe("n1 s3");
    expect(me.do("back", "back").at).toBe("n1 s1");
    expect(me.do("back").at).toBe("n1 s1"); // the very beginning
  });

  it("back into a slide they had left half-way: to their step there", () => {
    const me = student(tree, all).do("next", jump("n2"), "next", "back");
    expect(me.at).toBe("n1 s2");
  });

  it("back on the first step of a branch: to the slide it grew from, where they had left it", () => {
    const me = student(tree, all, "n2").do("next", open("a"), "back");
    expect(me.at).toBe("n2 s2");
  });

  it("the end of a branch: the step after the one they left", () => {
    const me = student(tree, all, "n2").do("next", open("b"));
    expect(me.at).toBe("b s1");
    expect(me.do("next", "next", "next").at).toBe("n2 s3");
    expect(me.how.slice(-1)).toEqual(["n2 s3 next"]);
    expect(me.do("next").at).toBe("n3 s1");
  });

  it("the end of a branch, when the slide it grew from had nothing more to say: on to the slide after it", () => {
    const me = student(tree, all, "n2").do("next", "next", open("b"), "next", "next", "next");
    expect(me.at).toBe("n3 s1");
  });

  it("the end of a branch, when the slide it grew from was never taught: that lesson begins", () => {
    const me = student(tree, all).do(jump("n2"), open("b"), "next", "next", "next");
    expect(me.at).toBe("n2 s1");
  });

  it("out of a branch in a branch", () => {
    const deep = [...tree, made("c", "b", "2.b.1", 1)];
    const me = student(deep, [...all, lesson("c", ["s1"])], "n2").do("next", open("b"), "next", "next", open("c"));
    expect(me.do("next").at).toBe("n2 s3"); // 2.b was at its end, so on to 2
  });

  it("the end of the course: he says so and stops, and back leads to his last step", () => {
    const me = student(tree, all, "n3").do("next", "next", "next", "next");
    expect(me.at).toBe("n3");
    expect(me.s.ended).toBe(true);
    expect(me.do("next").s.ended).toBe(true);
    expect(me.do("back").at).toBe("n3 s3");
    expect(me.s.ended).toBe(false);
    expect(me.do("next").s.ended).toBe(true);
  });

  it("the end isn't the end any more once the next unit's slides are there: he waits at his last step, and next leads on", () => {
    const [one, two, three] = tree;
    const me = student([one, two], all, "n2").do({ type: "pace", play: true, gap: 0 }, "next", "next", "next", "next");
    expect(me.s.ended).toBe(true);
    const more = { nodes: [one, two, three], now: 0 };
    const after = loop(me.s, { type: "slides" }, more);
    expect([after.ended, currentStep(after)?.id, playClock(after, more.nodes)]).toEqual([false, "s3", null]);
    expect(loop(after, { type: "next" }, more)).toMatchObject({ nodeId: "n3", ended: false, paused: false });
  });

  it("an answer at the end of the course is over with it: nothing of it stays, and there's nothing to resume", () => {
    const answer = { ...lesson("n3", ["q1"]), id: "ans", aside: { eventId: "ev", after: null } };
    const me = student(tree, all, "n3").do("next", "next", "next", { type: "lesson", lesson: answer });
    expect(me.at).toBe("n3 q1");
    me.do("next");
    expect([me.at, me.s.ended, me.s.home]).toEqual(["n3", true, null]);
    expect(trackOf(me.s, ctx(me))).toMatchObject({ aside: false, canResume: false });
    // Asked while he was at the end, it leads back there, and not to his last sentence once more.
    me.do({ type: "lesson", lesson: { ...answer, id: "ans2", aside: { eventId: "ev2", after: null }, steps: [step("q2")] } });
    expect([me.at, me.s.ended]).toEqual(["n3 q2", false]);
    expect([me.do({ type: "resume" }).at, me.s.ended]).toEqual(["n3", true]);
  });

  it("a slide they've finished stays finished while they look at it again, and is left where they stand", () => {
    const me = student(tree, all).do("next", "next", "next", jump("n1"));
    expect(me.do("back").at).toBe("n1 s3"); // the way back starts at its last step
    me.do(jump("n2"), open("n1"));
    expect([me.at, me.s.places.n1.done]).toEqual(["n1 s1", true]);
    me.do("next", jump("n2"), jump("n1"));
    expect([me.do("next").at, me.s.places.n1.done]).toEqual(["n1 s2", true]);
  });

  it("a tap goes on, except where it has something else to do", () => {
    const t = [target(1, "Pump"), target(2, "Tank")];
    const asks = step("s1", { pace: "click", check: { n: 2, right: "Yes.", wrong: "No." }, anchors: t.map(anchor) });
    const me = student([node("n1", "1"), made("g", "n1", "1.a", 1, { template: "game_sort" })], [lesson("n1", [asks, "s2"]), lesson("g", ["s1"])]);
    const [n1, g] = me.nodes;
    expect(tapMeans(me.s, n1, false, true)).toBe("next"); // nobody knows yet whether the tank is there
    me.do({ type: "targets", nodeId: "n1", targets: t });
    expect(tapMeans(me.s, n1, false, true)).toBe("check");
    expect(tapMeans(me.s, n1, false, false)).toBe("check");
    expect(tapMeans(me.s, n1, true, true)).toBe("ask");
    expect(tapMeans(me.s, n1, true, false)).toBe("close");
    expect(me.do("next").at).toBe("n1 s2"); // the key goes on all the same
    expect(tapMeans(me.s, n1, false, true)).toBe("next");

    me.do(open("g"));
    expect(tapMeans(me.s, g, false, true)).toBe("nothing");
    me.do({ type: "play", nodeId: "g", play: played({ done: true }) });
    expect(tapMeans(me.s, g, false, true)).toBe("nothing"); // a card they look at once more
    expect(tapMeans(me.s, g, false, false)).toBe("next");
    me.do({ type: "teaching", on: false });
    expect(tapMeans(me.s, g, false, true)).toBe("ask");
    expect(tapMeans(me.s, g, false, false)).toBe("close");
  });
});

describe("a step that asks for a tap", () => {
  const t = [target(1, "Pump"), target(2, "Tank", { bbox: [0.5, 0.5, 0.9, 0.9], kind: "figure" }), target(3, "3 m", { bbox: [0.6, 0.6, 0.65, 0.65], kind: "label" })];
  const asks = step("s1", { pace: "click", check: { n: 2, right: "Yes, that one.", wrong: "Not that one." }, anchors: t.map(anchor) });
  const begin = () => student(tree, [lesson("n1", [asks, "s2"])]).do({ type: "targets", nodeId: "n1", targets: t });

  it("wrong: says so and waits. Right: says so, and goes on after its reading time", () => {
    const me = begin().do({ type: "tap", n: 1 });
    expect([me.at, me.s.reply, stayMs(me.s)]).toEqual(["n1 s1", "wrong", null]);
    me.do({ type: "tap", n: null });
    expect(me.s.reply).toBe("wrong");
    me.do({ type: "tap", n: 2 });
    expect([me.at, me.s.reply, stayMs(me.s)]).toEqual(["n1 s1", "right", readingMs("Yes, that one.")]);
    me.do({ type: "time", stepId: "s1" });
    expect(me.at).toBe("n1 s2");
    expect(me.how).toEqual(["n1 s1 arrive", "n1 tapped", "n1 tapped", "n1 tapped", "n1 s2 check"]);
    expect(me.events.filter((e) => e.type === "tapped").map((e) => [e.n, e.right])).toEqual([[1, false], [null, false], [2, true]]);
  });

  it("a label in the drawing that was meant counts as the drawing", () => {
    expect(checkTap(asks, t, 3)).toBe(true);
    expect(checkTap(asks, t, 1)).toBe(false);
  });

  it("nothing to tap any more: it's a step like any other", () => {
    const me = begin().do({ type: "targets", nodeId: "n1", targets: [t[0]] });
    expect(checkTap(asks, [t[0]], 1)).toBe(null);
    expect(tapMeans(me.s, trunk[0], false, true)).toBe("next");
  });
});

describe("when teaching starts by itself", () => {
  it("at once: next and back, a slide made for them, a new session", () => {
    expect(student(tree, all).at).toBe("n1 s1");
    expect(student(tree, all).do(open("a")).at).toBe("a s1");
  });

  it("jumping waits. The next press starts it, or goes on at their place", () => {
    const me = student(tree, all).do("next", jump("n2"));
    expect([me.at, stands(me)]).toEqual(["n2", "waiting"]);
    expect(me.do("next").at).toBe("n2 s1");
    me.do(jump("n1"));
    expect([me.at, stands(me)]).toEqual(["n1", "waiting"]);
    expect(me.do("next").at).toBe("n1 s2");
    expect(me.how).toEqual(["n1 s1 arrive", "n1 s2 next", "n1 left", "n2 s1 next", "n2 left", "n1 s2 resume"]);
  });

  it("a slide they had finished: next goes on from there, back shows its last step", () => {
    const done = () => student(tree, all).do("next", "next", "next", jump("n1"));
    expect(done().do("next").at).toBe("n2 s1");
    expect(done().do("back").at).toBe("n1 s3");
  });

  it("what they picked is known for each slide's own question, though the steps have the same names, and after a reload too", () => {
    const ask = step("s2", { act: { type: "choose", options: [{ label: "A", right: false, reply: "No." }, { label: "B", right: true, reply: "Yes." }, { label: "C", right: false, reply: "No." }] } });
    const lessons = trunk.map((n) => lesson(n.id, ["s1", ask, "s3"]));
    const me = student(trunk, lessons).do("next", { type: "choose", option: 1 }, "next", "next", "next", { type: "choose", option: 0 }, { type: "choose", option: 2 });
    expect(me.at).toBe("n2 s2");
    const again = student(trunk, [], null).do({ type: "opened", nodeId: "n2", teaching: true, lessons, places: Object.values(me.s.places), memory: JSON.parse(JSON.stringify(memoryOf(me.s))), fresh: false });
    for (const { s } of [me, again]) expect(trunk.map((n) => s.chosen[stepKey(s, n.id, "s2")])).toEqual([1, 2, undefined]);
  });

  it("a session opened again waits at their place and offers to go on", () => {
    const before = student(tree, all).do("next");
    const me = student(tree, [], null).do({ type: "opened", nodeId: "n1", teaching: true, lessons: all, places: [before.s.places.n1], memory: null, fresh: false });
    expect([me.at, stands(me), me.s.resumes]).toEqual(["n1", "waiting", true]);
    expect(me.do("next").at).toBe("n1 s2");
    expect(me.s.resumes).toBe(false);
  });

  it("moves the server never got survive a reload, and so does what was seen", () => {
    const late = lesson("n1", ["s1", step("d1", { detour: true }), "s2", "s3"], { version: 2 });
    const before = student(tree, all).do("next", { type: "changed", lesson: late, after: "s1" });
    const memory = JSON.parse(JSON.stringify(memoryOf(before.s)));
    const me = student(tree, [], null).do({ type: "opened", nodeId: "n1", teaching: true, lessons: [late], places: [], memory, fresh: false }, "next");
    expect(me.at).toBe("n1 s2");
    expect(me.do("next").at).toBe("n1 d1");
    expect(me.s.outbox.slice(0, before.s.outbox.length)).toEqual(before.s.outbox);
  });

  it("switched on: starts where they are. Switched off: nothing is taught", () => {
    const me = student(tree, all).do("next", { type: "teaching", on: false });
    expect([me.at, stands(me), currentStep(me.s)]).toEqual(["n1", "off", null]);
    const moves = me.s.outbox.length;
    expect(me.do("next", "back", jump("n2")).at).toBe("n2");
    expect(me.s.outbox).toHaveLength(moves);
    expect(me.do({ type: "teaching", on: true }).at).toBe("n2 s1");
  });

  it("only the student changes the slide: the last step of a lesson stays, however long it takes", () => {
    const auto = lesson("n1", [step("s1", { pace: "auto" })]);
    const me = student(tree, [auto]);
    expect(stayMs(me.s)).toBe(null);
    expect(me.do({ type: "time", stepId: "s1" }).at).toBe("n1 s1");
  });
});

describe("the script", () => {
  it("after two steps that came by themselves, the next one waits", () => {
    const me = student(tree, [lesson("n1", ["s1", "s2", "s3", "s4", "s5", "s6"].map((id) => step(id, { pace: "auto" })))]);
    const waits = () => {
      const now = currentStep(me.s)!.id;
      return me.do({ type: "time", stepId: now }).at === `n1 ${now}`;
    };
    expect([waits(), waits(), waits()]).toEqual([false, false, true]);
    expect(me.at).toBe("n1 s3");
    me.do("next");
    expect([waits(), waits()]).toEqual([false, false]);
    expect(me.at).toBe("n1 s6");
  });

  it("two in a row stays two, also when the script changes on the way", () => {
    const auto = (id: string, detour = false) => step(id, { pace: "auto", detour });
    const me = student(tree, [lesson("n1", [auto("s1"), auto("s2"), "s3"])]).do({ type: "time", stepId: "s1" });
    me.do({ type: "changed", lesson: lesson("n1", [auto("s1"), auto("d1", true), auto("d2", true), auto("s2"), "s3"], { version: 2 }), after: "s1" });
    me.do({ type: "time", stepId: "s2" });
    expect(me.at).toBe("n1 d1");
    expect(stayMs(me.s)).toBe(null);
  });

  it("a step stays 1.5 s plus 0.28 s a word, and two Chinese, Japanese or Korean characters are one word", () => {
    expect(countWords("The pump fills the tank.")).toBe(5);
    expect(countWords("梯度消失")).toBe(2);
    expect(countWords("用 ReLU 代替，ok — 1,000!")).toBe(4.5);
    expect(readingMs("The pump fills the tank.")).toBe(2900);
  });

  it("a press, an open box, a hidden tab or a hand on the slide stops the clock", () => {
    const auto = (id: string) => step(id, { pace: "auto" });
    const me = () => student(tree, [lesson("n1", [auto("s1"), auto("s2"), auto("s3"), "s4"])]);
    expect(stayMs(me().s)).toBe(readingMs("Words of s1"));
    expect(me().do({ type: "time", stepId: "s1" }).how).toEqual(["n1 s1 arrive", "n1 s2 auto"]);
    const boxed = me().do(box(true));
    expect(stayMs(boxed.s)).toBe(null);
    expect(boxed.do({ type: "time", stepId: "s1" }).at).toBe("n1 s1"); // a timer that was too late to stop
    expect(stayMs(boxed.do(box(false)).s)).toBe(null); // they go on when they're ready
    expect(stayMs(me().do({ type: "touched", onSlide: true }).s)).toBe(null);
    const away = me().do({ type: "away", on: true });
    expect(stayMs(away.s)).toBe(null);
    expect(stayMs(away.do({ type: "away", on: false }).s)).toBe(readingMs("Words of s1"));
    expect(stayMs(me().do("next", "back").s)).toBe(null); // gone back to look at it again
    expect(me().do("next", { type: "time", stepId: "s1" }).at).toBe("n1 s2"); // the old step's timer
  });

  it("points only at what the writer meant", () => {
    const was = [target(1, "Pump", { kind: "box" }), target(2, "Tank", { kind: "box" }), target(3, "", { kind: "figure" })];
    const s = step("s1", { move: "trace", at: 1, to: 2, anchors: was.map(anchor) });
    expect(aimOf(s, was)).toMatchObject({ move: "trace", at: { n: 1 }, to: { n: 2 } });
    // Numbers moved: it follows the words.
    const now = [target(1, "Filter", { kind: "box" }), target(2, "Pump", { kind: "box" }), target(3, "Tank", { kind: "box" })];
    expect(aimOf(s, now)).toMatchObject({ at: { n: 2 }, to: { n: 3 } });
    expect(aimOf(s, now.slice(0, 2))).toMatchObject({ move: "point", at: { n: 2 }, to: null }); // no tank to trace to
    expect(aimOf(s, [now[0], now[2]])).toEqual({ move: "none", at: null, to: null });
    expect(findTarget(s, 1, [target(4, "Pump", { kind: "box" }), target(5, "Pump", { kind: "box" })])).toBe(null); // which of the two?
    expect(findTarget(s, 1, [target(4, "Pump", { kind: "label" })])?.n).toBe(4);
    expect(findTarget(s, 3, [target(3, "", { kind: "figure" })])?.n).toBe(3);
    expect(findTarget(s, 3, [target(4, "", { kind: "figure" })])).toBe(null);
    expect(findTarget(s, 9, was)).toBe(null); // a number without an anchor was never checked
    // A counter was running on the slide while the step was written.
    const counter = step("s", { anchors: [anchor(target(1, "Expert step 8 / 10", { kind: "box" })), anchor(target(2, "Layer 1"))] });
    expect(findTarget(counter, 1, [target(1, "Expert step 10 / 10", { kind: "box" })])?.n).toBe(1);
    expect(findTarget(counter, 1, [target(1, "Expert step 10 / 10", { kind: "label" }), target(2, "Reader step 8 / 10", { kind: "box" })])).toBe(null);
    expect(findTarget(counter, 2, [target(2, "Layer 0"), target(3, "Layer 1")])?.n).toBe(3); // the real one has only moved
    // Things have come up before it, so it has another number too.
    expect(findTarget(counter, 1, [target(1, "Encoder", { kind: "box" }), target(3, "Expert step 10 / 10", { kind: "box" })])).toBe(null); // too few letters to be sure
    const long = step("s", { anchors: [anchor(target(27, "action expert 300M step 0 / 10", { kind: "box" }))] });
    const later = target(29, "action expert 300M step 10 / 10", { kind: "box" });
    expect(findTarget(long, 27, [target(27, "action chunk", { kind: "box" }), later])?.n).toBe(29);
    expect(findTarget(long, 27, [later, target(30, "action expert 300M step 4 / 10", { kind: "box" })])).toBe(null); // which of the two?
    expect(aimOf(s, undefined).move).toBe("none");
  });

  it("a number that was running when the step was written is known by its place", () => {
    const label = (n: number, text: string, x: number, y: number, w = 0.02) => target(n, text, { kind: "label", bbox: [x, y, x + w, y + 0.05] });
    const then = [label(14, "50", 0.8, 0.2), label(17, "50", 0.8, 0.4), label(20, "50", 0.8, 0.6)];
    const now = [label(14, "50", 0.8, 0.2), label(17, "6", 0.81, 0.4, 0.01), label(20, "50", 0.8, 0.6)];
    const s = step("s", { at: 17, move: "point", anchors: [anchor(then[1])] });
    expect(findTarget(s, 17, now)).toBe(null); // by its words it could be any of them
    expect(findTarget(s, 17, now, then)).toBe(now[1]);
    expect(findTarget(s, 17, now.map((t) => ({ ...t, n: t.n + 2 })), then)?.n).toBe(19); // and things came up before it
    expect(findTarget(s, 17, [now[0], now[2]], then)).toBe(null); // gone: the others never were it
    expect(findTarget(s, 17, [now[0], label(17, "kg", 0.8, 0.4), now[2]], then)).toBe(null); // something else is there now
    // A badge that changed places is still itself.
    const badges = [label(1, "1", 0.1, 0.1), label(2, "2", 0.1, 0.3)];
    const swapped = [label(1, "2", 0.1, 0.1), label(2, "1", 0.1, 0.3)];
    expect(findTarget(step("s", { anchors: [anchor(badges[0])] }), 1, swapped, badges)?.text).toBe("1");
    expect(checkTap(step("s", { pace: "click", anchors: [anchor(then[1])], check: { n: 17, right: "Yes.", wrong: "No." } }), now, 17, then)).toBe(true);
  });

  it("what the steps were written from is remembered, also for the next visit", () => {
    const list = [target(1, "50", { kind: "label", bbox: [0.1, 0.1, 0.2, 0.2] }), target(2, "Pump")];
    const me = student(tree, [lesson("n1", [step("s1", { at: 1, move: "point", anchors: [anchor(list[0])] }), "s2"])]);
    me.do({ type: "told", nodeId: "n1", targets: list }, { type: "told", nodeId: "n1", targets: list });
    expect(me.s.told.n1).toEqual(list);
    expect(memoryOf(me.s).told).toEqual({ n1: [list[0]] }); // the pump isn't in any step
  });

  it("written ahead: the next slide's lesson, once this one's is in and they've been here a while", () => {
    const me = student(tree);
    const asks = () => lessonsToAsk(me.s, ctx(me));
    expect(asks()).toEqual(["n1"]);
    me.do({ type: "stayed", nodeId: "n1" });
    expect(asks()).toEqual(["n1"]);
    me.do({ type: "lesson", lesson: all[0] });
    expect(asks()).toEqual(["n2"]);
    me.do({ type: "lesson", lesson: all[1] });
    expect(asks()).toEqual([]);
  });

  it("skimming writes nothing: a slide they jumped to gets its lesson when they stay, or press next", () => {
    const me = student(tree).do(jump("n2"));
    expect(lessonsToAsk(me.s, ctx(me))).toEqual([]);
    me.do({ type: "stayed", nodeId: "n1" }); // the timer of the slide before
    expect(lessonsToAsk(me.s, ctx(me))).toEqual([]);
    me.do({ type: "stayed", nodeId: "n2" });
    expect(lessonsToAsk(me.s, ctx(me))).toEqual(["n2"]);
    expect(lessonsToAsk(student(tree).do(jump("n2"), "next").s, ctx(me))).toEqual(["n2"]);
  });
});

describe("a question changes the lesson", () => {
  const d = (id: string) => step(id, { detour: true });
  const one = () => student(tree, [lesson("n1", ["s1", "s2", "s3", "s4"])]);
  const detour = lesson("n1", ["s1", "s2", d("d1"), d("d2"), "s3", "s4"], { version: 2 });

  it("still at the step where they asked: the answer starts at once, then the lesson goes on", () => {
    const me = one().do("next", { type: "changed", lesson: detour, after: "s2" });
    expect(me.at).toBe("n1 d1");
    expect(me.do("next", "next").at).toBe("n1 s3");
  });

  it("not under an open card: it waits until the card is closed, or the next press", () => {
    const me = () => one().do("next", box(true), { type: "changed", lesson: detour, after: "s2" });
    expect(me().at).toBe("n1 s2");
    expect(me().do(box(false)).at).toBe("n1 d1");
    expect(me().do("next").at).toBe("n1 d1");
  });

  it("they had moved on: the new steps come next, and what they saw stays in its order", () => {
    const me = one().do("next", "next", { type: "changed", lesson: detour, after: "s2" });
    expect(me.at).toBe("n1 s3");
    expect(stepsOf(me.s.lessons.n1, me.s.seen.n1).map((x) => x.id)).toEqual(["s1", "s2", "s3", "d1", "d2", "s4"]);
    expect(me.do("next").at).toBe("n1 d1");
    expect(me.do("back").at).toBe("n1 s3");
  });

  it("rewriting what's still to come", () => {
    const other = lesson("n1", ["s1", "s2", "s5", "s6"], { version: 2 });
    expect(one().do("next", { type: "changed", lesson: other, after: "s2" }).at).toBe("n1 s5");
    // s3 has been seen, and the change would take it away.
    const me = one().do("next", "next", { type: "changed", lesson: other, after: "s2" });
    expect(me.s.lessons.n1.version).toBe(1);
    expect(me.do("next").at).toBe("n1 s4");
  });

  it("dropped unless its version is the very next one and everything up to `after` is the same", () => {
    const ours = lesson("n1", ["s1", "s2", "s3"]);
    const next = { version: 2 };
    expect(canApply(ours, lesson("n1", ["s1", "s2", d("d1"), "s3"], next), "s2")).toBe(true);
    expect(canApply(ours, lesson("n1", ["s1", "s2", d("d1"), "s3"], { version: 3 }), "s2")).toBe(false);
    expect(canApply(ours, lesson("n1", ["s1", "s2", d("d1"), "s3"]), "s2")).toBe(false);
    expect(canApply(ours, lesson("n1", [step("s1", { say: "Other words" }), "s2", d("d1"), "s3"], next), "s2")).toBe(false);
    expect(canApply(ours, lesson("n1", ["s1", "s2", d("d1"), "s3"], next), "s9")).toBe(false);
    expect(canApply(ours, lesson("n1", ["s1", "s2"], { ...next, id: "l-other" }), "s2")).toBe(false);
    expect(canApply(undefined, lesson("n1", ["s1"], next), "s1")).toBe(true);
    // The same step with its fields in another order is the same step.
    const turned = { ...ours, ...next, steps: ours.steps.map((x) => Object.fromEntries(Object.entries(x).reverse()) as unknown as LessonStep) };
    expect(canApply(ours, turned, "s3")).toBe(true);
  });

  it("two changes the wrong way round: the second is dropped, and the whole lesson is asked for again", () => {
    const third = lesson("n1", ["s1", "s2", d("d3"), d("d1"), d("d2"), "s3", "s4"], { version: 3 });
    const me = one().do("next", { type: "changed", lesson: third, after: "s2" });
    expect([me.at, me.s.lessons.n1.version]).toEqual(["n1 s2", 1]);
    expect(lessonsToAsk(me.s, ctx(me))).toEqual(["n1"]);
    me.do({ type: "changed", lesson: detour, after: "s2" }, { type: "lesson", lesson: third });
    expect([me.at, me.s.lessons.n1.version]).toEqual(["n1 d1", 3]);
    expect(lessonsToAsk(me.s, ctx(me))).toEqual([]);
    expect(me.do("next").at).toBe("n1 d3");
  });

  it("asked on a slide that wasn't being taught: the answer is shown there all the same", () => {
    expect(one().do(jump("n2"), jump("n1"), { type: "changed", lesson: detour, after: "s2" }).at).toBe("n1 d1");
    expect(student(tree).do(jump("n2"), { type: "changed", lesson: lesson("n2", [d("d1")]), after: "" }).at).toBe("n2 d1");
  });

  it("asked on a slide they had finished and left: it isn't finished any more", () => {
    const me = one().do("next", "next", "next", "next");
    expect([me.at, me.s.places.n1.done]).toEqual(["n2", true]);
    me.do({ type: "changed", lesson: lesson("n1", ["s1", "s2", "s3", "s4", d("d1")], { version: 2 }), after: "s4" });
    expect([me.at, me.s.places.n1.done]).toEqual(["n2", false]);
    expect(me.do(jump("n1"), "next", "next").at).toBe("n1 d1");
  });

  it("a finished game gets steps about what went wrong, and they follow by themselves", () => {
    const me = student(tree, [lesson("n1", ["s1"])]).do({ type: "play", nodeId: "n1", play: played({ done: true }) });
    me.do({ type: "lesson", lesson: lesson("n1", ["s1"], { version: 2, status: "writing" }) });
    expect(stands(me)).toBe("thinking");
    expect(me.do({ type: "step", lessonId: "l-n1", step: step("s2") }).at).toBe("n1 s2");
  });
});

describe("failures stay small", () => {
  const begun = lesson("n1", [], { status: "writing" });
  const arrives = (id: string, patch = {}): LoopAction => ({ type: "step", lessonId: "l-n1", step: step(id, patch) });

  it("still being written: it thinks, and the first step shows as soon as it's there", () => {
    const me = student(tree);
    expect(stands(me)).toBe("thinking");
    me.do({ type: "lesson", lesson: begun });
    expect(stands(me)).toBe("thinking");
    expect(me.do(arrives("s1")).at).toBe("n1 s1");
  });

  it("remembers one press, not two", () => {
    const me = student(tree).do({ type: "lesson", lesson: begun }, arrives("s1"), "next", "next", "next");
    expect([me.at, stands(me)]).toEqual(["n1 s1", "thinking"]);
    expect(me.do(arrives("s2")).at).toBe("n1 s2");
    expect(me.do(arrives("s3")).at).toBe("n1 s2");
  });

  it("the remembered press goes to the next slide when it turns out there is no next step", () => {
    const me = () => student(tree).do({ type: "lesson", lesson: begun }, arrives("s1"), "next");
    expect(me().do({ type: "lesson", lesson: lesson("n1", ["s1"]) }).at).toBe("n2");
    expect(me().do({ type: "lessonFailed", nodeId: "n1" }).at).toBe("n2");
    // But not while a box is open, and not afterwards either: they've turned to something else.
    const boxed = me().do(box(true), { type: "lesson", lesson: lesson("n1", ["s1"]) });
    expect(boxed.at).toBe("n1 s1");
    expect(boxed.do(box(false)).at).toBe("n1 s1");
  });

  it("no first step in time: he goes on thinking for all to see, and next goes to the next slide", () => {
    const me = student(tree).do({ type: "late", nodeId: "n1" }, { type: "slides" });
    expect([me.at, stands(me)]).toEqual(["n1", "thinking"]);
    expect(me.do("next").at).toBe("n2");
    expect(stands(me)).toBe("thinking");
  });

  it("a first step that comes after that begins the lesson, however late it is", () => {
    const me = student(tree).do({ type: "late", nodeId: "n1" }, { type: "lesson", lesson: all[0] });
    expect([me.at, stands(me)]).toEqual(["n1 s1", "step"]);
  });

  it("a later step that is late: he stops thinking and what he said last stays", () => {
    const me = student(tree).do({ type: "lesson", lesson: begun }, arrives("s1"), "next");
    expect([me.at, stands(me)]).toEqual(["n1 s1", "thinking"]);
    me.do({ type: "late", nodeId: "n1" });
    expect([me.at, stands(me)]).toEqual(["n1 s1", "step"]);
    expect(me.do("next").at).toBe("n2");
  });

  it("no lesson: as if the slide had no steps, and it never runs on to the next slide by itself", () => {
    const me = student(tree).do({ type: "lessonFailed", nodeId: "n1" });
    expect([me.at, stands(me)]).toEqual(["n1", "noLesson"]);
    expect(lessonsToAsk(me.s, ctx(me))).toEqual([]);
    expect(me.do("next").at).toBe("n2");
    expect(me.do({ type: "lessonFailed", nodeId: "n2" }, "back").at).toBe("n1");
    expect(lessonsToAsk(me.s, ctx(me))).toEqual(["n1"]); // a new visit, a new chance
  });

  it("failed half-way: what they saw stays, nothing more comes", () => {
    const me = student(tree).do({ type: "lesson", lesson: begun }, arrives("s1"), arrives("s2"), arrives("s3"), "next", { type: "lessonFailed", nodeId: "n1" });
    expect(me.at).toBe("n1 s2");
    expect(me.do("back", "next").at).toBe("n1 s2");
    expect(me.do("next").at).toBe("n2");
  });

  it("the connection broke half-way: every step that came through is still played", () => {
    const me = student(tree).do({ type: "lesson", lesson: begun }, arrives("s1"), arrives("s2"), { type: "lessonLost", nodeId: "n1" }, "next");
    expect(me.at).toBe("n1 s2");
    expect(lessonsToAsk(me.s, ctx(me))).toEqual([]); // the server can't be reached, and it isn't asked over and over
    expect(me.do("next").at).toBe("n2");
  });

  it("and the rest is there with the next visit, or as soon as the server can be reached", () => {
    const whole: LoopAction = { type: "lesson", lesson: lesson("n1", ["s1", "s2", "s3", "s4"]) };
    const lost = () => student(tree).do({ type: "lesson", lesson: begun }, arrives("s1"), arrives("s2"), { type: "lessonLost", nodeId: "n1" }, "next");
    const later = lost().do("next", "back");
    expect([later.at, lessonsToAsk(later.s, ctx(later))]).toEqual(["n1 s2", ["n1"]]);
    expect(later.do(whole, "next").at).toBe("n1 s3");

    const waiting = lost().do({ type: "again" });
    expect(lessonsToAsk(waiting.s, ctx(waiting))).toEqual(["n1"]);
    waiting.do(whole);
    expect(lessonsToAsk(waiting.s, ctx(waiting))).toEqual([]);
    expect(waiting.at).toBe("n1 s3"); // he had come to the end of what there was, so he goes on
  });

  it("a finished lesson that differs from what was streamed: seen steps keep their words", () => {
    const me = student(tree).do({ type: "lesson", lesson: begun }, arrives("s1"), arrives("s2"));
    me.do({ type: "lesson", lesson: lesson("n1", [step("s1", { say: "Changed" }), step("s2", { say: "Changed" }), "s3"]) });
    expect(me.s.lessons.n1.steps.map((x) => x.say)).toEqual(["Words of s1", "Changed", "Words of s3"]);
  });

  it("a slide that isn't there yet holds nobody up", () => {
    const nodes = [trunk[0], node("n2", "2", { status: "pending" }), trunk[2]];
    const me = student(nodes, all).do("next", "next", "next");
    expect([me.at, stands(me)]).toEqual(["n2", "noSlide"]);
    expect(lessonsToAsk(me.s, ctx(me))).toEqual([]);
    expect(student(nodes, all).do("next", "next", "next", "next").at).toBe("n3 s1");
    me.nodes = trunk; // and once it's there, its lesson begins
    expect(me.do({ type: "slides" }).at).toBe("n2 s1");
  });

  it("the outbox keeps every move until the server has it", () => {
    const me = student(tree, all).do("next");
    expect(me.s.outbox).toHaveLength(2);
    expect(me.do({ type: "sent", count: 1 }).s.outbox).toEqual([{ events: [expect.objectContaining({ stepId: "s2" })], place: expect.objectContaining({ stepId: "s2" }) }]);
  });

  it("where the cursor went is filled in when the slide says so a moment later", () => {
    const pump = target(1, "Pump");
    const me = student(tree, [lesson("n1", [step("s1", { move: "point", at: 1, anchors: [anchor(pump)] })])]);
    expect(me.events[0]).toMatchObject({ target: null });
    expect(me.do({ type: "targets", nodeId: "n1", targets: [pump] }).events).toEqual([expect.objectContaining({ target: pump.bbox })]);
  });
});
