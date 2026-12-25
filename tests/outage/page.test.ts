// The page while the model is away, with a scripted server: what he says instead of a lesson and of an answer, that the
// question is kept and offered again when he can think, and what the server hears of it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameHandle } from "../../components/frame/SlideFrame";
import { boardWords, forgetAway } from "../../lib/client/away";
import { combine, createSessionStore, exchanges, outcome, speaking } from "../../lib/client/session-store";
import { copy } from "../../lib/copy";
import { currentStep, streamOf } from "../../lib/lesson/loop";
import type { AskStreamEvent, LessonStreamEvent, SessionView, TrailRequest } from "../../lib/types";
import { askOn, branch, node, view } from "../deck/fixtures";
import { lesson, target } from "../lesson/fixtures";

const trunk = [node("n1", "1"), node("n2", "2"), node("n3", "3")];
let model: "working" | "refused" | "gone";
/** They've used up what they may ask for now: the server's words for it. */
let spent: string | null;
let tree: SessionView;
let asked: { path: string; body: { nodeId?: string; question?: string; lesson?: unknown } }[];
let trail: TrailRequest[];
let looks: number;
/** What the server answers a question with, while the model is away. */
let failing: AskStreamEvent[];

const sse = (events: readonly (Record<string, unknown> & { type: string } | AskStreamEvent | LessonStreamEvent)[]) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
const written = (id: string): LessonStreamEvent => ({ type: "lesson.ready", lesson: lesson(id, ["s1", "s2"]) });

beforeEach(() => {
  vi.useFakeTimers();
  forgetAway();
  [model, spent, asked, trail, looks] = ["refused", null, [], [], 0];
  failing = [{ type: "accepted", eventId: "e1" }, { type: "error", message: "Something went wrong" }, { type: "done", eventId: "e1" }];
  tree = view(trunk, { prefs: { teaching: true, off: [] } });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (model === "gone" && !path.endsWith("/tree")) throw new TypeError("Failed to fetch");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (path.endsWith("/tree")) return Response.json(tree);
    if (path.startsWith("/api/health")) { looks++; return Response.json({ ok: model === "working", services: { model: { state: model } } }); }
    if (path.endsWith("/trail")) { trail.push(body); return new Response(null, { status: 204 }); }
    if (path.endsWith("/lessons") || path.endsWith("/ask")) asked.push({ path, body });
    if (spent && /\/(lessons|ask)$/.test(path)) return Response.json({ error: spent, opensAt: Date.now() + 3600_000 }, { status: 429 });
    if (path.endsWith("/lessons")) return sse([model === "working" ? written(body.nodeId) : { type: "lesson.failed", nodeId: body.nodeId }]);
    if (path.endsWith("/ask")) return sse(model === "working" ? [{ type: "accepted", eventId: "e2" }, { type: "done", eventId: "e2" }] : failing);
    if (path.endsWith("/repair")) return Response.json(branch("b1", "n1", "1.a", 1, { status: "ready", html: "<p>made</p>" }));
    return Response.json({});
  });
});
let stop = () => {};
afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

let store: ReturnType<typeof createSessionStore>;
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const frame: FrameHandle = { snapshot: async () => null, targets: async () => [target(1, "Slope")] };
async function open() {
  store = createSessionStore("s");
  stop = store.start();
  await wait();
  for (const n of trunk) store.attach(n.id, frame);
  await wait(50);
}
const state = () => store.getState();
const says = () => currentStep(state().loop)?.say ?? null;
const lessonsAsked = () => asked.filter((x) => x.path.endsWith("/lessons")).map((x) => x.body.nodeId);
const questions = () => asked.filter((x) => x.path.endsWith("/ask"));
const news = () => combine(speaking(state())).map((l) => `${l.kind} ${l.items.length}`);
const next = async () => { store.teach({ type: "next" }); await wait(50); };

describe("a slide", () => {
  it("he says that he can't explain it and what still works, once at length and then shortly", async () => {
    await open();
    expect(says()).toBe(copy.away.lesson);
    await next();
    expect([state().currentId, says()]).toEqual(["n2", copy.away.lessonAgain]);
    expect(lessonsAsked()).toEqual(["n1", "n2"]); // one request for each, and no second try
    expect(trail).toEqual([]);
  });

  it("begins by himself once he can think again", async () => {
    await open();
    model = "working";
    await wait(20_000);
    expect(looks).toBe(2);
    expect(lessonsAsked().filter((id) => id === "n1")).toHaveLength(2);
    expect(says()).toBe("Words of s1");
    await wait(60_000);
    expect(looks).toBe(2); // nobody asks while all is well
  });

  it("says something else when only this lesson failed, and when our own server can't be reached", async () => {
    await open();
    // The model works, and still this one lesson doesn't come.
    model = "working";
    vi.stubGlobal("fetch", ((real) => async (path: string, init?: RequestInit) => path.endsWith("/lessons") ? sse([{ type: "lesson.failed", nodeId: "n2" }]) : real(path, init))(fetch));
    await wait(20_000);
    await next();
    expect(says()).toBe(copy.away.lessonOnce);
    model = "gone";
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await wait(5_000);
    await next();
    await wait(1_000);
    expect(says()).toBe(copy.away.lessonOffline);
  });
});

describe("a question", () => {
  const question = async (nodeId = "n1") => { const key = store.ask(askOn(nodeId, { question: "Why is it steep?" })); await wait(100); return key; };

  it("he says that he can't answer it and keeps it, without a button that can't help", async () => {
    await open();
    const key = await question();
    expect(says()).toBe(copy.away.question);
    expect(currentStep(state().loop)?.act).toBeUndefined();
    expect(news()).toEqual([]);
    expect(outcome(exchanges(state()).find((x) => x.key === key)!).state).toBe("failed");
    // What he said here is only here.
    await question();
    expect(questions().map((q) => q.body.lesson)).toEqual([undefined, undefined]);
    expect(trail).toEqual([]);
  });

  it("when he can think again he asks whether they still want it, and one press asks it again", async () => {
    await open();
    await question();
    model = "working";
    await wait(20_000);
    const step = currentStep(state().loop)!;
    expect([step.say, step.act?.type === "offer" && step.act.options.map((o) => o.label)]).toEqual([copy.away.back, [copy.away.yes, copy.away.no]]);
    if (step.act?.type === "offer") store.pick(step.act.options[0]);
    await wait(50);
    expect(questions()).toHaveLength(2);
    expect(questions()[1].body).toMatchObject({ nodeId: "n1", question: "Why is it steep?", source: "popover" });
    expect(exchanges(state())).toHaveLength(1);
    expect(Object.values(state().loop.asides).flat()).toEqual([]);
  });

  it("not now: the lesson goes on, and the question can still be asked again from the chat", async () => {
    await open();
    const key = await question();
    model = "working";
    await wait(20_000);
    const step = currentStep(state().loop)!;
    if (step.act?.type === "offer") store.pick(step.act.options[1]);
    await wait(50);
    expect(says()).toBe("Words of s1");
    expect(exchanges(state()).map((x) => [x.key, outcome(x).state])).toEqual([[key, "failed"]]);
  });

  it("somebody who has gone on to another slide hears of it as news, with its button", async () => {
    await open();
    await question();
    store.dispatch({ type: "goto", nodeId: "n3" });
    await wait(50);
    expect(news()).toEqual([]);
    model = "working";
    await wait(20_000);
    expect(news()).toEqual(["failed 1"]);
  });

  it("a slide that couldn't be made comes back the same way, and only that slide is made again", async () => {
    failing = [
      { type: "accepted", eventId: "e1" }, { type: "slide.started", node: branch("b1", "n1", "1.a", 1, { eventId: "e1" }) },
      { type: "slide.failed", node: branch("b1", "n1", "1.a", 1, { eventId: "e1", status: "failed" }) }, { type: "done", eventId: "e1" },
    ];
    await open();
    await question();
    expect([says(), news()]).toEqual([copy.away.question, []]);
    model = "working";
    await wait(20_000);
    const step = currentStep(state().loop)!;
    if (step.act?.type === "offer") store.pick(step.act.options[0]);
    await wait(50);
    expect(questions()).toHaveLength(1);
    expect(state().nodes.find((n) => n.id === "b1")?.status).toBe("ready");
  });

  it("fails as before when the model is there: news with a button, nothing on the slide", async () => {
    model = "working";
    await open();
    vi.stubGlobal("fetch", ((real) => async (path: string, init?: RequestInit) => path.endsWith("/ask") ? sse(failing) : real(path, init))(fetch));
    await question();
    expect([says(), news()]).toEqual(["Words of s1", ["failed 1"]]);
  });
});

it("somebody who has used up what they may ask for now hears that, from the server's own words, on the slide", async () => {
  model = "working";
  spent = "You've asked as much today as one person can.";
  await open();
  expect([says(), asked.length, looks]).toEqual([spent, 1, 0]);
  spent = "You can ask again in 5 hours.";
  store.ask(askOn("n1"));
  await wait(100);
  expect([says(), news()]).toEqual([spent, []]);
  expect(exchanges(state()).map((x) => outcome(x).state)).toEqual(["failed"]);
});

it("a board says it in his words, and keeps the server's when he can think", async () => {
  expect(await boardWords("Something went wrong on the board.")).toBe(copy.away.board);
  forgetAway();
  model = "working";
  expect(await boardWords("Something went wrong on the board.")).toBe("Something went wrong on the board.");
  forgetAway();
  model = "gone";
  expect(await boardWords("x")).toBe(copy.away.boardOffline);
});
