// The store with teaching on, against a scripted server: when lessons are asked for, what the clocks do, what the server
// hears, and what happens when a connection breaks. The rules of the loop itself are tested in tests/lesson.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameHandle } from "../../components/frame/SlideFrame";
import { createSessionStore, exchanges, outcome } from "../../lib/client/session-store";
import { packTrail } from "../../lib/client/teaching";
import { copy } from "../../lib/copy";
import { currentStep, isTalking, LATE_MS, readingMs, standing, STAYED_MS, voiceNow } from "../../lib/lesson/loop";
import type {
  AskEvent, AskStreamEvent, FrameTarget, Lesson, LessonRequest, LessonStreamEvent, Prefs, SessionView, TrailRequest,
} from "../../lib/types";
import { lesson, step, target } from "../lesson/fixtures";
import { answer, askOn, branch, node, view } from "./fixtures";

const BEAT_MS = 2000; // lib/sessions.ts, which needs a database
interface Stream<E, B> { body: B; send: (...events: E[]) => void; end: () => void; aborted: boolean }
let lessons: Stream<LessonStreamEvent, LessonRequest>[];
let asks: Stream<AskStreamEvent, AskEvent>[];
let trail: TrailRequest[];
let prefs: Prefs[];
let tree: SessionView;
let trailStatus: number;
let lessonStatus: number;
let kept: Map<string, string>;

const trunk = [node("n1", "1"), node("n2", "2"), node("n3", "3")];
const things = [target(1, "Slope", { kind: "title" }), target(2, "Rise over run")];

function sse<E extends { type: string }, B>(list: Stream<E, B>[], init: RequestInit) {
  const entry: Stream<E, B> = { body: JSON.parse(String(init.body)), send: () => {}, end: () => {}, aborted: false };
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      entry.send = (...events) => { for (const e of events) c.enqueue(new TextEncoder().encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)); };
      // As the real one does while it has nothing to tell.
      const beat = setInterval(() => { try { c.enqueue(new TextEncoder().encode(": still here\n\n")); } catch { clearInterval(beat); } }, BEAT_MS);
      entry.end = () => { clearInterval(beat); c.close(); };
      init.signal!.addEventListener("abort", () => { if (!entry.aborted) { entry.aborted = true; c.error(new DOMException("aborted", "AbortError")); } });
    },
  });
  list.push(entry);
  return new Response(body);
}

beforeEach(() => {
  vi.useFakeTimers();
  tree = view(trunk, { prefs: { teaching: true, off: [] } });
  [lessons, asks, trail, prefs, trailStatus, lessonStatus, kept] = [[], [], [], [], 204, 200, new Map()];
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path.endsWith("/tree")) return Response.json(tree);
    if (path.endsWith("/lessons")) return lessonStatus === 200 ? sse(lessons, init!) : new Response(null, { status: lessonStatus });
    if (path.endsWith("/ask")) return sse(asks, init!);
    if (path.endsWith("/trail")) {
      if (trailStatus === 204) trail.push(JSON.parse(String(init!.body)));
      return new Response(null, { status: trailStatus });
    }
    if (path === "/api/prefs") { prefs.push(JSON.parse(String(init!.body))); return Response.json({}); }
    return Response.json({});
  });
});
afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

let store: ReturnType<typeof createSessionStore>;
let stop = () => {};
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const frame = (targets: FrameTarget[] | null = things): FrameHandle => ({ snapshot: async () => null, targets: async () => targets });
async function open({ frames = true } = {}) {
  store = createSessionStore("s");
  stop = store.start();
  await wait();
  if (frames) for (const n of trunk) store.attach(n.id, frame());
  await wait();
}
const loopNow = () => store.getState().loop;
const at = () => [store.getState().currentId, currentStep(loopNow())?.id].filter(Boolean).join(" ");
const stands = () => standing(loopNow(), { nodes: store.getState().nodes, now: 0 });
const written = (nodeId: string, ...steps: Parameters<typeof lesson>[1]): LessonStreamEvent => ({ type: "lesson.ready", lesson: lesson(nodeId, steps) });
const started = (nodeId: string): LessonStreamEvent => ({ type: "lesson.started", lesson: lesson(nodeId, [], { status: "writing" }) });
const asked = () => lessons.map((l) => l.body.nodeId);

describe("asking for lessons", () => {
  it("says what's on the slide and roughly where, and teaches as soon as the first step is there", async () => {
    await open();
    expect(lessons.map((l) => l.body)).toEqual([{ nodeId: "n1", targets: things, reason: "open" }]);
    expect(stands()).toBe("thinking");
    lessons[0].send(started("n1"), { type: "lesson.step", lessonId: "l-n1", step: step("s1") });
    await wait();
    expect(at()).toBe("n1 s1");
  });

  it("waits for a slide that is still loading, and not forever", async () => {
    await open({ frames: false });
    expect(lessons).toHaveLength(0);
    await wait(2000);
    store.attach("n1", frame());
    await wait();
    expect(lessons[0].body.targets).toHaveLength(2);

    stop();
    lessons = [];
    await open({ frames: false });
    await wait(4000);
    expect(lessons.map((l) => l.body.targets)).toEqual([[]]);
  });

  it("asks the slide again when it's loaded anew while it was being asked", async () => {
    await open({ frames: false });
    let answer: (t: FrameTarget[] | null) => void = () => {};
    store.attach("n1", { snapshot: async () => null, targets: () => new Promise((done) => { answer = done; }) });
    await wait();
    store.attach("n1", null);
    store.attach("n1", frame());
    answer(null);
    await wait();
    expect(lessons.map((l) => l.body.targets)).toEqual([things]);
  });

  it("writes the next slide's ahead once this one is in and they stay, and nothing for slides they skim", async () => {
    await open();
    lessons[0].send(written("n1", "s1"));
    await wait(STAYED_MS - 100);
    expect(asked()).toEqual(["n1"]);
    await wait(200);
    expect(asked()).toEqual(["n1", "n2"]);

    store.dispatch({ type: "goto", nodeId: "n3" });
    await wait(STAYED_MS - 100);
    expect(asked()).toEqual(["n1", "n2"]);
    await wait(200);
    expect(asked()).toEqual(["n1", "n2", "n3"]);
    expect(at()).toBe("n3");
  });

  it("tries a broken one once more, goes on with what came through, and lets them leave", async () => {
    await open();
    lessons[0].send(started("n1"), { type: "lesson.step", lessonId: "l-n1", step: step("s1") });
    lessons[0].end();
    await wait(1000);
    expect(asked()).toEqual(["n1", "n1"]);
    lessons[1].end();
    await wait(1000);
    expect(asked()).toEqual(["n1", "n1", "n2"]); // and now it's the next one's turn
    expect(at()).toBe("n1 s1");
    store.teach({ type: "next" });
    expect(at()).toBe("n2");
  });

  it("takes no for an answer: he says that there is no lesson, and the next slide is one press away", async () => {
    lessonStatus = 404;
    await open();
    await wait(5000);
    expect(stands()).toBe("step");
    expect(currentStep(store.getState().loop)?.say).toBe(copy.away.lessonOnce);
    store.teach({ type: "next" });
    expect(at()).toBe("n2");
  });

  it("shows that he's thinking for as long as it takes, and takes the lesson when it does come", async () => {
    await open();
    await wait(LATE_MS + 100);
    expect([store.getState().loop.late, stands()]).toEqual([true, "thinking"]);
    await wait(LATE_MS + 100);
    expect(stands()).toBe("thinking");
    lessons[0].send(written("n1", "s1"));
    await wait();
    expect(at()).toBe("n1 s1");
  });

  it("asks for what went wrong once a game is over, and only once", async () => {
    await open();
    lessons[0].send(written("n1", "s1"));
    await wait();
    const play = { item: "Rise", right: true, tries: 2, got: 3, total: 3, done: true };
    store.teach({ type: "play", nodeId: "n1", play });
    store.teach({ type: "play", nodeId: "n1", play });
    await wait();
    expect(lessons.filter((l) => l.body.reason === "played")).toHaveLength(0); // the server doesn't know the moves yet
    await wait(400);
    expect(trail.flatMap((t) => t.events).filter((e) => e.type === "played")).toHaveLength(2);
    expect(lessons.filter((l) => l.body.reason === "played")).toHaveLength(1);
    lessons.at(-1)!.send({ type: "lesson.ready", lesson: lesson("n1", ["s1", "s2"], { version: 2 }) });
    await wait();
    expect(at()).toBe("n1 s2");
  });

  it("shares the connections: a question comes before a lesson nobody is waiting for", async () => {
    await open();
    lessons[0].send(written("n1", "s1"));
    await wait(STAYED_MS + 100);
    expect(asked()).toEqual(["n1", "n2"]);
    for (let i = 0; i < 4; i++) {
      store.ask(askOn("n1"));
      await wait();
      asks[i].send({ type: "accepted", eventId: `e${i}` });
      await wait();
    }
    expect(lessons[1].aborted).toBe(true);
    expect(asks.filter((a) => a.aborted)).toHaveLength(0);
    asks[0].send({ type: "done", eventId: "e0" });
    await wait();
    expect(asked()).toEqual(["n1", "n2", "n2"]);
  });
});

describe("the clock", () => {
  const auto = step("s1", { pace: "auto", say: "One two three" });
  const start = async () => {
    await open();
    lessons[0].send(written("n1", auto, "s2"));
    await wait();
  };

  it("goes on by itself after the time it takes to read", async () => {
    await start();
    await wait(readingMs(auto.say) - 50);
    expect(at()).toBe("n1 s1");
    await wait(100);
    expect(at()).toBe("n1 s2");
  });

  it("stops while a box is open, and afterwards waits for a press", async () => {
    await start();
    store.dispatch({ type: "select", selection: { kind: "slide", bbox: null, text: "" } });
    await wait(60_000);
    store.dispatch({ type: "closePopover" });
    await wait(60_000);
    expect(at()).toBe("n1 s1");
    store.teach({ type: "next" });
    expect(at()).toBe("n1 s2");
  });

  it("only starts once it's known where the cursor goes", async () => {
    await open({ frames: false });
    await wait(3000);
    let tell: (t: FrameTarget[]) => void = () => {};
    const slow = new Promise<FrameTarget[]>((done) => { tell = done; });
    store.dispatch({ type: "teach", what: { type: "lesson", lesson: lesson("n1", [auto, "s2"]) } });
    store.attach("n1", { snapshot: async () => null, targets: () => slow });
    await wait(60_000);
    expect(at()).toBe("n1 s1");
    tell(things);
    await wait(readingMs(auto.say) + 50);
    expect(at()).toBe("n1 s2");
  });
});

describe("the trail", () => {
  const two = async () => {
    await open();
    lessons[0].send(written("n1", "s1", "s2", "s3"));
    await wait();
  };

  it("tells the server every move with the place it leads to", async () => {
    await two();
    store.teach({ type: "next" });
    await wait(400);
    expect(trail.flatMap((t) => t.events).map((e) => e.type === "step" && `${e.stepId} ${e.by}`)).toEqual(["s1 arrive", "s2 next"]);
    expect(trail.at(-1)!.place).toEqual({ nodeId: "n1", lessonId: "l-n1", stepId: "s2", done: false });
  });

  it("tries again in order, and keeps the moves over a reload", async () => {
    trailStatus = 500;
    await two();
    await wait(5000);
    store.teach({ type: "next" });
    stop();
    expect(trail).toHaveLength(0);

    trailStatus = 204;
    tree = { ...tree, lessons: [lesson("n1", ["s1", "s2", "s3"])] };
    await open();
    await wait(400);
    expect(trail.flatMap((t) => t.events).map((e) => e.type === "step" && e.stepId)).toEqual(["s1", "s2"]);
    // Their place is the one the server had not heard about yet. It waits there, and offers to go on.
    expect(at()).toBe("n1");
    expect(loopNow().resumes).toBe(true);
    store.teach({ type: "next" });
    expect(at()).toBe("n1 s2");
  });

  it("in a browser that hasn't seen the session: waits on the furthest slide they've begun, at their step", async () => {
    tree = view(trunk, {
      prefs: { teaching: true, off: [] }, lessons: [lesson("n1", ["s1"]), lesson("n2", ["s1", "s2"])],
      places: [{ nodeId: "n2", lessonId: "l-n2", stepId: "s2", done: false }, { nodeId: "n1", lessonId: "l-n1", stepId: "s1", done: true }],
    });
    await open();
    expect([at(), loopNow().resumes]).toEqual(["n2", true]);
    store.teach({ type: "goto", nodeId: "n2", teach: true });
    expect(at()).toBe("n2 s2");
  });

  it("and where the server saw them last, when it says so: they had gone back to an earlier slide", async () => {
    tree = view(trunk, {
      prefs: { teaching: true, off: [] }, lessons: [lesson("n1", ["s1", "s2"]), lesson("n2", ["s1", "s2"])], last: "n1",
      places: [{ nodeId: "n2", lessonId: "l-n2", stepId: "s2", done: false }, { nodeId: "n1", lessonId: "l-n1", stepId: "s1", done: false }],
    });
    await open();
    expect([at(), loopNow().resumes]).toEqual(["n1", true]);
  });

  it("leaves out what the server refuses, so the rest gets through", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    trailStatus = 400;
    await two();
    await wait(400);
    trailStatus = 204;
    store.teach({ type: "next" });
    await wait(400);
    expect(trail.flatMap((t) => t.events).map((e) => e.type === "step" && e.stepId)).toEqual(["s2"]);
    expect(warned).toHaveBeenCalledOnce();
    warned.mockRestore();
  });

  it("packs what follows each other into one request, with one place and no more than 100 moves", () => {
    const move = (nodeId: string, events = 1): TrailRequest => ({
      events: Array.from({ length: events }, (_, i) => ({ type: "left", nodeId, lessonId: "l", stepId: `s${i}`, at: i })),
      place: { nodeId, lessonId: "l", stepId: "s1", done: false },
    });
    const none: TrailRequest = { events: [], place: null };
    expect(packTrail([move("a"), none, move("a"), move("b")]).count).toBe(3);
    expect(packTrail([move("a", 60), move("a", 60)]).count).toBe(1);
    expect(packTrail([none, move("a"), move("b")]).body.place?.nodeId).toBe("a");
  });
});

describe("questions in the loop", () => {
  const ours = () => lesson("n1", ["s1", "s2"]);
  const longer = (patch: Partial<Lesson> = {}): Lesson => lesson("n1", ["s1", step("s3", { detour: true }), "s2"], { version: 2, ...patch });
  const ask = async (events: AskStreamEvent[]) => {
    await open();
    lessons[0].send({ type: "lesson.ready", lesson: ours() });
    await wait();
    store.ask(askOn("n1", { selection: { kind: "text", bbox: [0.1, 0.1, 0.4, 0.2], text: "words" } }));
    await wait();
    asks[0].send({ type: "accepted", eventId: "e1" }, ...events);
    await wait();
  };
  const only = () => exchanges(store.getState())[0];

  it("come with the step they were asked at and what can be pointed at", async () => {
    await ask([]);
    expect(asks[0].body.lesson).toEqual({ lessonId: "l-n1", version: 1, stepId: "s1" });
    expect(asks[0].body.targets).toEqual(things);
    // What's kept is the question as it was asked: asked again later, it's about the step they're at then.
    expect(only().ask).not.toHaveProperty("lesson");
  });

  it("are answered on the slide, and no card opens: the new step is there at once, and the lesson goes on after it", async () => {
    await ask([]);
    asks[0].send({ type: "lesson.changed", lesson: longer(), after: "s1" }, { type: "done", eventId: "e1" });
    await wait();
    expect(store.getState().reply).toBeNull();
    expect(at()).toBe("n1 s3");
    expect(outcome(only()).state).toBe("shown");
    expect(store.getState().news).toHaveLength(0);
    store.teach({ type: "next" });
    expect(at()).toBe("n1 s2");
  });

  it("a step the server took out for an answer they haven't heard is in the browser's memory at once, before any other move", async () => {
    await open();
    lessons[0].send({ type: "lesson.ready", lesson: lesson("n1", ["s1", "s2", "s3"]) });
    await wait();
    store.ask(askOn("n1"));
    await wait();
    const told = { id: "l-e1", aside: { eventId: "e1", after: "s1" } };
    asks[0].send({ type: "accepted", eventId: "e1" }, { type: "lesson.started", lesson: lesson("n1", [], { ...told, status: "writing" }) }, { type: "lesson.step", lessonId: "l-e1", step: step("q1") },
      { type: "lesson.step", lessonId: "l-e1", step: step("q2") }, { type: "lesson.ready", lesson: lesson("n1", ["q1", "q2"], told) });
    await wait();
    asks[0].send({ type: "lesson.changed", lesson: lesson("n1", ["s1", "s3"], { version: 2 }), after: "s1" });
    await wait();
    expect(at()).toBe("n1 q1");
    expect(JSON.parse(kept.get("learnease:loop:s")!).spared.n1.map((x: { step: { id: string } }) => x.step.id)).toEqual(["s2"]);
  });

  it("don't open the card again after a reload, because the browser remembers where the answer went", async () => {
    await ask([{ type: "lesson.changed", lesson: longer(), after: "s1" }, { type: "done", eventId: "e1" }]);
    stop();
    tree = { ...tree, lessons: [longer()], asks: [{ eventId: "e1", ...askOn("n1"), createdAt: Date.now() }] };
    await open();
    expect(store.getState().asks).toHaveLength(0);
    expect(outcome(only()).state).toBe("shown");
  });

  it("have their words in the chat as well", async () => {
    const text = answer("a1", "n1", "e1", { status: "ready", text: "Because" });
    await ask([{ type: "answer.started", answer: text }, { type: "answer.done", answer: text }, { type: "lesson.changed", lesson: longer(), after: "s1" }, { type: "done", eventId: "e1" }]);
    expect(store.getState().reply).toBeNull();
    expect(at()).toBe("n1 s3");
    expect(only().answer?.text).toBe("Because");
  });

  it("say it didn't work when the change doesn't fit the lesson any more", async () => {
    await ask([{ type: "lesson.changed", lesson: longer({ steps: [step("s1", { say: "Something else" })] }), after: "s1" }, { type: "done", eventId: "e1" }]);
    expect(at()).toBe("n1 s1");
    expect(outcome(only()).state).toBe("failed");
  });

  it("are told about when the student is on another slide by then", async () => {
    await ask([]);
    store.dispatch({ type: "goto", nodeId: "n2" });
    asks[0].send({ type: "lesson.changed", lesson: longer(), after: "s1" }, { type: "done", eventId: "e1" });
    await wait();
    expect(store.getState().news.map((n) => [n.kind, n.state])).toEqual([["shown", "new"]]);
    store.dispatch({ type: "goto", nodeId: "n1", teach: true });
    store.teach({ type: "next" });
    expect(at()).toBe("n1 s3");
  });
});

describe("what lies over the slide", () => {
  it("makes way for \"next\", and the draft stays", async () => {
    await open();
    lessons[0].send(written("n1", "s1", "s2"));
    await wait();
    store.dispatch({ type: "select", selection: { kind: "slide", bbox: null, text: "" } });
    store.dispatch({ type: "draft", where: "popover", text: "half a quest" });
    store.teach({ type: "next" });
    expect(store.getState().popover).toBeNull();
    expect(store.getState().draft.popover).toBe("half a quest");
    expect(at()).toBe("n1 s2");
  });

  it("the map: in Play he waits while it's open, a page that comes back to the front doesn't start him, and closing it does", async () => {
    await open();
    lessons[0].send(written("n1", "s1", "s2"));
    store.teach({ type: "pace", play: true, gap: 0, start: true });
    await wait();
    expect(isTalking(loopNow())).toBe(true);
    store.dispatch({ type: "panel", panel: "tree", open: true });
    expect([isTalking(loopNow()), voiceNow(loopNow())]).toEqual([false, null]);
    store.teach({ type: "away", on: true });
    store.teach({ type: "away", on: false });
    expect(isTalking(loopNow())).toBe(false);
    store.dispatch({ type: "panel", panel: "tree", open: false });
    expect([isTalking(loopNow()), voiceNow(loopNow())?.line.stepId]).toEqual([true, "s1"]);
  });

  it("the map makes way when they go on, let him talk again, ask something or go to another slide", async () => {
    await open();
    lessons[0].send(written("n1", "s1", "s2"));
    store.teach({ type: "pace", play: true, gap: 0, start: true });
    await wait();
    const map = () => store.dispatch({ type: "panel", panel: "tree", open: true });
    const stands = () => [store.getState().treeOpen, isTalking(loopNow()), at()];
    map();
    store.teach({ type: "hold", on: false });
    expect(stands()).toEqual([false, true, "n1 s1"]);
    map();
    store.teach({ type: "next" });
    expect(stands()).toEqual([false, true, "n1 s2"]);
    map();
    store.ask(askOn("n1"));
    expect(store.getState().treeOpen).toBe(false);
    map();
    store.dispatch({ type: "goto", nodeId: "n2" });
    expect(store.getState().treeOpen).toBe(false);
  });

  it("a doubt of theirs: he waits while it's open, goes on when it's put away, and at once when they go on or let him talk", async () => {
    await open();
    lessons[0].send(written("n1", "s1", "s2", "s3"));
    store.teach({ type: "pace", play: true, gap: 0, start: true });
    await wait();
    const doubt = (open: boolean) => store.dispatch({ type: "doubt", open });
    const stands = () => [isTalking(loopNow()), at()];
    doubt(true);
    expect([...stands(), voiceNow(loopNow())]).toEqual([false, "n1 s1", null]);
    doubt(false);
    expect(stands()).toEqual([true, "n1 s1"]);
    doubt(true);
    store.teach({ type: "hold", on: false });
    expect(stands()).toEqual([true, "n1 s1"]);
    doubt(false);
    doubt(true);
    store.teach({ type: "next" });
    expect(stands()).toEqual([true, "n1 s2"]);
  });

  it("closes when the loop moves to another slide, as with any other way there", async () => {
    await open();
    lessons[0].send(written("n1", "s1"));
    await wait();
    store.dispatch({ type: "pen", on: true });
    store.teach({ type: "next" });
    expect([store.getState().currentId, store.getState().pen]).toEqual(["n2", null]);
    expect(kept.get("learnease:position:s")).toBe("n2");
  });
});

describe("an answer in steps", () => {
  const aside = (q: string, steps: Parameters<typeof lesson>[1], patch: Partial<Lesson> = {}): Lesson =>
    lesson("n1", steps, { id: `l-${q}`, aside: { eventId: q, after: "s1" }, ...patch });
  const first = (q: string, x: Parameters<typeof step>[1] = {}): AskStreamEvent[] =>
    [{ type: "lesson.started", lesson: aside(q, [], { status: "writing" }) }, { type: "lesson.step", lessonId: `l-${q}`, step: step(`${q}.1`, x) }];
  const accepted = (eventId: string): AskStreamEvent => ({ type: "accepted", eventId });
  const teach = async () => {
    await open();
    lessons[0].send(written("n1", "s1", "s2"));
    await wait();
  };
  /** They ask, and these events come. Returns the question's key. */
  const ask = async (patch: Partial<AskEvent>, ...events: AskStreamEvent[]) => {
    const key = store.ask(askOn("n1", patch));
    await wait();
    asks.at(-1)?.send(...events);
    await wait();
    return key;
  };
  const told = () => store.getState().news.map((n) => [n.kind, n.state]);

  it("to a question from the chat: he says it on the slide, and the chat has the same words", async () => {
    await teach();
    store.dispatch({ type: "panel", panel: "chat", open: true });
    const said = answer("a1", "n1", "q", { source: "chat" });
    await ask({ source: "chat" }, accepted("q"), ...first("q"), { type: "answer.started", answer: said }, { type: "answer.delta", answerId: "a1", text: "Words of q.1" },
      { type: "lesson.ready", lesson: aside("q", ["q.1"]) }, { type: "answer.done", answer: { ...said, status: "ready", text: "Words of q.1" } }, { type: "done", eventId: "q" });
    expect(at()).toBe("n1 q.1");
    expect(exchanges(store.getState())[0].answer?.text).toBe(currentStep(loopNow())!.say);
    expect(told()).toEqual([]);
  });

  it("asked about the step he's on, also when that's an answer itself", async () => {
    await teach();
    await ask({}, accepted("q"), ...first("q", { act: { type: "reply" } }), { type: "done", eventId: "q" });
    await ask({ question: "Because it's steep" });
    expect(asks.map((a) => a.body.lesson)).toEqual([{ lessonId: "l-n1", version: 1, stepId: "s1" }, { lessonId: "l-q", version: 1, stepId: "q.1" }]);
  });

  it("an option he offered, and something they put him on, are questions like any other", async () => {
    await teach();
    const spot = { kind: "text", bbox: [0.1, 0.1, 0.4, 0.2], text: "Rise" } satisfies AskEvent["selection"];
    await ask({ selection: spot }, accepted("q"), ...first("q"), { type: "done", eventId: "q" });
    store.pick({ label: "Draw it", question: null, format: "drawing" });
    store.drop(spot);
    await wait();
    const [, picked, dropped] = asks.map((a) => a.body);
    expect(picked).toMatchObject({ source: "option", question: "Draw it", format: "drawing", selection: spot });
    expect(dropped).toMatchObject({ source: "drop", question: null, selection: spot });
    for (const body of [picked, dropped]) expect(body).toMatchObject({ lesson: { stepId: "q.1" }, targets: things });
  });

  it("an offer with nothing to ask or to make only means \"go on\"", async () => {
    await teach();
    await ask({}, accepted("q"), ...first("q"), { type: "done", eventId: "q" });
    store.pick({ label: "Go on", question: null, format: null });
    await wait();
    expect(asks).toHaveLength(1);
    expect(at()).toBe("n1 s2");
  });

  it("the sentence went on before the server had answered: it hears which question to forget, and only the whole one shows", async () => {
    await teach();
    const key = await ask({ question: "Why is" });
    store.ask(askOn("n1", { question: "Why is it steep" }), key);
    await wait();
    expect(asks).toHaveLength(1); // nobody knows its id yet
    asks[0].send(accepted("q"), ...first("q"));
    await wait();
    expect(at()).toBe("n1 s1");
    expect(asks[1].body).toMatchObject({ question: "Why is it steep", replaces: "q", lesson: { stepId: "s1" } });
    asks[1].send(accepted("r"), ...first("r"));
    await wait();
    expect(at()).toBe("n1 r.1");
    expect(exchanges(store.getState()).map((x) => x.ask.question)).toEqual(["Why is it steep"]);
  });

  it("the sentence went on while he was answering: that answer goes, also when the server still speaks of it", async () => {
    await teach();
    const key = await ask({}, accepted("q"), ...first("q"));
    expect(at()).toBe("n1 q.1");
    store.ask(askOn("n1", { question: "More" }), key);
    expect(at()).toBe("n1 s1");
    await wait();
    expect(asks[1].body).toMatchObject({ replaces: "q", lesson: { stepId: "s1" } });
    store.dispatch({ type: "synced", view: { ...tree, lessons: [aside("q", ["q.1"])], asks: [{ eventId: "q", ...askOn("n1"), createdAt: Date.now() }] }, now: Date.now() });
    expect([at(), loopNow().asides.n1 ?? []]).toEqual(["n1 s1", []]);
  });

  it("the connection breaks in the middle: the rest is picked up from the session", async () => {
    await teach();
    await ask({}, accepted("q"), ...first("q"));
    tree = { ...tree, lessons: [aside("q", ["q.1", "q.2"], { status: "writing" })], asks: [{ eventId: "q", ...askOn("n1"), createdAt: Date.now() }] };
    asks[0].end();
    await wait(1000);
    store.teach({ type: "next" });
    expect(at()).toBe("n1 q.2");
    tree = { ...tree, lessons: [aside("q", ["q.1", "q.2", "q.3"])] };
    await wait(2000);
    store.teach({ type: "next" });
    expect(at()).toBe("n1 q.3");
    expect(store.getState().asks[0].phase).toBe("done");
  });

  it("comes while they're on another slide: he says so, and following it starts at the first step", async () => {
    await teach();
    const key = store.ask(askOn("n1"));
    await wait();
    store.dispatch({ type: "goto", nodeId: "n2" });
    asks[0].send(accepted("q"), ...first("q"), { type: "done", eventId: "q" });
    await wait();
    expect(store.getState().news).toMatchObject([{ kind: "shown", key, state: "new", by: "companion" }]);
    store.dispatch({ type: "goto", nodeId: "n1", teach: true });
    expect(at()).toBe("n1 q.1");
    expect(told()).toEqual([["shown", "read"]]);
  });

  it("fails: before the first step he says so, and after it they keep what they have", async () => {
    await teach();
    await ask({}, accepted("q"), { type: "error", message: "x" }, { type: "done", eventId: "q" });
    expect(at()).toBe("n1 s1");
    expect(told()).toEqual([["failed", "new"]]);
    await ask({}, accepted("r"), ...first("r"), { type: "lesson.failed", nodeId: "n1", lessonId: "l-r" }, { type: "done", eventId: "r" });
    expect(at()).toBe("n1 r.1");
    store.teach({ type: "next" });
    expect(at()).toBe("n1 s2");
  });

  it("after a reload the way back is still there", async () => {
    await teach();
    await ask({}, accepted("q"), ...first("q"), { type: "done", eventId: "q" });
    await wait(1000);
    stop();
    tree = { ...tree, lessons: [lesson("n1", ["s1", "s2"]), aside("q", ["q.1"])], places: [{ nodeId: "n1", lessonId: "l-q", stepId: "q.1", done: false }] };
    await open();
    expect(at()).toBe("n1");
    store.teach({ type: "next" });
    expect(at()).toBe("n1 q.1");
    store.teach({ type: "resume" });
    expect(at()).toBe("n1 s1");
  });

  it("notes something about them: the page has it afterwards, and a switch never puts the old wishes back", async () => {
    await teach();
    tree = { ...tree, prefs: { teaching: true, off: [], wishes: "More drawings" } };
    await ask({}, accepted("q"), ...first("q", { act: { type: "remember", text: "More drawings" } }), { type: "done", eventId: "q" });
    expect(store.getState().prefs.wishes).toBe("More drawings");
    store.setPrefs({ off: ["sort"] });
    await wait();
    expect(prefs.at(-1)).toEqual({ teaching: true, off: ["sort"] }); // the server keeps the wishes it has
    store.setPrefs({ wishes: "Just talk to me" });
    await wait();
    expect(prefs.at(-1)?.wishes).toBe("Just talk to me");
  });
});

describe("a slide that was false is corrected", () => {
  const wrong = branch("b1", "n1", "1.a", 1, { status: "ready", html: "<p>false</p>" }), right = { ...wrong, html: "<p>true</p>" };
  const old = lesson("b1", ["s1", "s2", "s3"]), anew: Lesson = { ...lesson("b1", ["s1", "s2"]), id: "l-new" };
  const slide = () => store.getState().nodes.find((n) => n.id === "b1");
  /** The server has corrected it, and the page hears of it. React puts another frame in the place of the old one. */
  async function correct(to = right, mine: Partial<Lesson> = { status: "failed" }) {
    tree = { ...tree, nodes: [...trunk, to], lessons: [{ ...old, ...mine }] };
    store.correct(["b1"]);
    await wait();
    store.attach("b1", null);
    store.attach("b1", frame([target(1, "Another title")]));
    await wait();
  }
  beforeEach(async () => {
    tree = { ...tree, nodes: [...trunk, wrong], lessons: [old] };
    await open();
    store.attach("b1", frame());
    lessons = [];
    store.dispatch({ type: "goto", nodeId: "b1", teach: true });
    store.teach({ type: "next" });
    await wait();
    expect(at()).toBe("b1 s2");
  });

  it("the new one is there at once, and he begins with it from the start, not with the old drawing", async () => {
    await correct();
    expect([slide()?.html, at(), stands()]).toEqual(["<p>true</p>", "b1", "thinking"]);
    expect(lessons.map((l) => [l.body.nodeId, l.body.targets.map((t) => t.text)])).toEqual([["b1", ["Another title"]]]);
    lessons[0].send({ type: "lesson.ready", lesson: anew });
    await wait();
    expect([at(), loopNow().lessons.b1.id]).toEqual(["b1 s1", "l-new"]);
    await wait(400);
    expect(trail.at(-1)?.place).toMatchObject({ nodeId: "b1", lessonId: "l-new", stepId: "s1" });
  });

  it("an answer they're reading stays, and leads to the beginning of the new lesson", async () => {
    store.ask(askOn("b1"));
    await wait();
    asks[0].send({ type: "accepted", eventId: "q" }, { type: "lesson.ready", lesson: lesson("b1", ["q.1"], { id: "q", aside: { eventId: "q", after: "s2" } }) }, { type: "done", eventId: "q" });
    asks[0].end();
    await wait();
    expect(at()).toBe("b1 q.1");
    await correct();
    expect(at()).toBe("b1 q.1");
    store.teach({ type: "next" });
    await wait();
    expect(stands()).toBe("thinking");
    lessons.at(-1)!.send({ type: "lesson.ready", lesson: anew });
    await wait();
    expect(at()).toBe("b1 s1");
  });

  it("what is still being written about the false one is called off, and never heard", async () => {
    stop();
    tree = { ...tree, lessons: [] };
    await open();
    store.attach("b1", frame());
    store.dispatch({ type: "goto", nodeId: "b1", teach: true });
    await wait();
    const first = lessons.at(-1)!;
    await correct(right, { status: "writing", steps: old.steps.slice(0, 1) });
    expect([first.aborted, at(), lessons.at(-1) === first]).toEqual([true, "b1", false]);
    lessons.at(-1)!.send({ type: "lesson.started", lesson: { ...anew, status: "writing", steps: anew.steps.slice(0, 1) } });
    await wait();
    expect([at(), loopNow().lessons.b1.id]).toEqual(["b1 s1", "l-new"]);
  });

  it("somebody who is on another slide stays there, and he begins anew when they open it", async () => {
    store.dispatch({ type: "goto", nodeId: "n2" });
    await correct();
    expect(store.getState().currentId).toBe("n2");
    store.dispatch({ type: "goto", nodeId: "b1", teach: true });
    await wait();
    expect(lessons.at(-1)!.body.nodeId).toBe("b1");
    lessons.at(-1)!.send({ type: "lesson.ready", lesson: anew });
    await wait();
    expect(at()).toBe("b1 s1");
  });

  it("one that had to be taken away leaves nothing for him to teach", async () => {
    await correct({ ...wrong, status: "failed", html: "" });
    expect([slide()?.status, at(), lessons.length]).toEqual(["failed", "b1", 0]);
  });

  it("changes nothing when the page had the right one already", async () => {
    tree = { ...tree, nodes: [...trunk, right], lessons: [anew] };
    stop();
    kept.clear();
    await open();
    store.attach("b1", frame());
    store.dispatch({ type: "goto", nodeId: "b1", teach: true });
    store.teach({ type: "next" });
    store.correct(["b1"]);
    await wait();
    expect(at()).toBe("b1 s2");
  });
});

describe("the switch", () => {
  it("turns teaching off and on again, and the server hears about it", async () => {
    await open();
    lessons[0].send(written("n1", "s1", "s2"));
    await wait();
    store.setPrefs({ teaching: false });
    expect(at()).toBe("n1");
    store.teach({ type: "next" });
    expect(at()).toBe("n1");
    store.setPrefs({ teaching: true });
    expect(at()).toBe("n1 s1");
    expect(prefs.map((p) => p.teaching)).toEqual([false, true]);
  });

  it("asks for no lesson while it's off", async () => {
    tree = { ...tree, prefs: { teaching: false, off: [] } };
    await open();
    await wait(10_000);
    expect(lessons).toHaveLength(0);
    expect(trail).toHaveLength(0);
  });
});
