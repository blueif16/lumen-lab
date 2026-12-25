// The page while the model is away, with a scripted server: what he says instead of a lesson and of an answer, that the
// question is kept and offered again when he can think, and what the server hears of it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameHandle } from "../../components/frame/SlideFrame";
import { boardNotice, forgetAway } from "../../lib/client/away";
import { words } from "../../components/guide/words";
import { createBoardStore } from "../../lib/client/board-store";
import { combine, createSessionStore, exchanges, outcome, speaking } from "../../lib/client/session-store";
import { copy } from "../../lib/copy";
import { currentStep, hasExplained } from "../../lib/lesson/loop";
import type { AskStreamEvent, LessonStreamEvent, SessionView, TrailRequest } from "../../lib/types";
import { askOn, branch, node, view } from "../deck/fixtures";
import { lesson, target } from "../lesson/fixtures";

const trunk = [node("n1", "1"), node("n2", "2"), node("n3", "3")];
/** gone: nothing gets through. broken: our server answers with a gateway's error page. */
let model: "working" | "refused" | "unreachable" | "gone" | "broken";
/** This browser's own memory. */
const browser = new Map<string, string>();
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
  browser.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => browser.get(k) ?? null, setItem: (k: string, v: string) => void browser.set(k, v), removeItem: (k: string) => void browser.delete(k) });
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (model === "gone" && !path.endsWith("/tree")) throw new TypeError("Failed to fetch");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (path.endsWith("/tree")) return Response.json(tree);
    if (model === "broken") return new Response("<h1>502 Bad Gateway</h1>", { status: 502 });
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

  it("speaks of what he has told them already only when there is something", async () => {
    model = "working";
    await open();
    expect(says()).toBe("Words of s1");
    model = "refused";
    await next();
    await next();
    expect([state().currentId, says()]).toEqual(["n2", copy.away.lessonTold]);
    await next();
    expect([state().currentId, says()]).toEqual(["n3", copy.away.lessonAgain]);
  });

  it("loaded again: he only says that they stopped here when he has explained something", async () => {
    const greets = () => state().loop.resumes && words.resume(hasExplained(state().loop));
    await open();
    stop();
    await open();
    expect(greets()).toBe("We haven't started yet. Shall we begin?");
    model = "working";
    await next();
    expect(says()).toBe("Words of s1");
    stop();
    await open();
    expect(greets()).toBe("We stopped here last time. Shall we go on?");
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

  it("a model that never answers: he says so once it's clear, long before the last try is over, and the lesson still comes if it does", async () => {
    const send: Record<string, (e: LessonStreamEvent) => void> = {};
    vi.stubGlobal("fetch", ((real) => async (path: string, init?: RequestInit) => {
      if (!path.endsWith("/lessons")) return real(path, init);
      return new Response(new ReadableStream<Uint8Array>({ start(c) {
        send[JSON.parse(String(init!.body)).nodeId] = (e) => void c.enqueue(new TextEncoder().encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
        const alive = setInterval(() => { try { c.enqueue(new TextEncoder().encode(": here\n\n")); } catch { clearInterval(alive); } }, 2_000);
      } }));
    })(fetch));
    model = "unreachable";
    await open();
    send.n1({ type: "lesson.started", lesson: { ...lesson("n1", []), status: "writing" } });
    await wait(5_000);
    expect(says()).toBeNull();
    await wait(2_000);
    expect(says()).toBe(copy.away.lesson);
    send.n1(written("n1"));
    await wait(50);
    expect(says()).toBe("Words of s1");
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

  it("somebody who has gone on before the answer failed hears it where they are, once, and nothing offers a try that can't help", async () => {
    await open();
    store.ask(askOn("n1", { question: "Why is it steep?" }));
    store.dispatch({ type: "goto", nodeId: "n3" });
    await wait(100);
    expect([state().currentId, says(), news()]).toEqual(["n3", copy.away.question, []]);
    model = "working";
    await wait(20_000);
    const step = currentStep(state().loop)!;
    if (step.act?.type === "offer") store.pick(step.act.options[0]);
    await wait(50);
    expect(questions()[1].body).toMatchObject({ nodeId: "n1", question: "Why is it steep?" });
  });

  it("an error page from our own server isn't word that he can think again", async () => {
    await open();
    await question();
    model = "broken";
    await wait(20_000);
    expect(says()).toBe(copy.away.question);
    model = "working";
    await wait(20_000);
    expect(says()).toBe(copy.away.back);
  });

  it("refused because the day is used up: it isn't offered before it can be asked again, also after the page was loaded, and then it is", async () => {
    model = "working";
    await open();
    spent = "You've asked as much today as one person can.";
    await question();
    expect(says()).toBe(spent);
    stop(); forgetAway(); await open();
    await wait(1800_000);
    expect(news()).toEqual([]);
    spent = null;
    await wait(1800_000);
    expect(news()).toEqual(["failed 1"]);
  });

  it("the hour comes while his words about it are still there: he asks whether they want the answer now", async () => {
    model = "working";
    await open();
    spent = "You've asked as much today as one person can.";
    await question();
    spent = null;
    await wait(3600_000);
    const step = currentStep(state().loop)!;
    expect(step.say).toBe(copy.away.open);
    if (step.act?.type === "offer") store.pick(step.act.options[1]);
    await wait(50);
    expect([says(), news()]).toEqual(["Words of s2", []]); // the lesson goes on
  });

  it("the model goes away a moment after the page has heard that it works: he still says why the question failed", async () => {
    await open();
    model = "working";
    await wait(20_000);
    expect(says()).toBe("Words of s1");
    model = "refused";
    await question();
    expect(says()).toBe(copy.away.question);
  });

  it("the slide fails before he has said that he's drawing it: he says why, and not that he's drawing", async () => {
    const drawing = { id: "l-e1", nodeId: "n1", aside: { eventId: "e1", after: "s1" }, version: 1, status: "ready" as const, steps: [{ ...lesson("n1", ["e1.1"]).steps[0], say: "I'm drawing this for you.", act: { type: "make" as const, nodeId: "b1" } }] };
    failing = [
      { type: "accepted", eventId: "e1" }, { type: "slide.started", node: branch("b1", "n1", "1.a", 1, { eventId: "e1" }) },
      { type: "slide.failed", node: branch("b1", "n1", "1.a", 1, { eventId: "e1", status: "failed" }) },
      { type: "lesson.started", lesson: { ...drawing, status: "writing", steps: [] } }, { type: "lesson.ready", lesson: drawing }, { type: "done", eventId: "e1" },
    ];
    await open();
    await question();
    expect(says()).toBe(copy.away.question);
    model = "working";
    await wait(20_000);
    expect(says()).toBe(copy.away.back);
  });

  it("a slide they try to have made once more, while he can't: he says why, and offers it when he can", async () => {
    failing = [
      { type: "accepted", eventId: "e1" }, { type: "slide.started", node: branch("b1", "n1", "1.a", 1, { eventId: "e1" }) },
      { type: "slide.failed", node: branch("b1", "n1", "1.a", 1, { eventId: "e1", status: "failed" }) }, { type: "done", eventId: "e1" },
    ];
    await open();
    await question();
    await next();
    expect(says()).not.toBe(copy.away.question);
    vi.stubGlobal("fetch", ((real) => async (path: string, init?: RequestInit) => path.endsWith("/repair") && model !== "working" ? new Response(null, { status: 503 }) : real(path, init))(fetch));
    store.retry("b1");
    await wait(100);
    expect([says(), state().nodes.find((n) => n.id === "b1")?.status]).toEqual([copy.away.question, "failed"]);
    model = "working";
    await wait(20_000);
    expect(says()).toBe(copy.away.back);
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

describe("the page is loaded again", () => {
  /** The same browser, a new page. */
  const again = async () => { stop(); forgetAway(); await open(); };
  const chat = () => exchanges(state()).map((x) => [x.ask.question, outcome(x).state]);

  it("a question that never got through is still there, and offered once he can think", async () => {
    model = "working";
    await open();
    model = "gone";
    store.ask(askOn("n1", { question: "Why is it steep?" }));
    await wait(100);
    expect(says()).toBe(copy.away.questionOffline);
    model = "refused";
    await again();
    expect([chat(), news()]).toEqual([[["Why is it steep?", "failed"]], []]);
    model = "working";
    await wait(20_000);
    expect(news()).toEqual(["failed 1"]);
    store.ask(exchanges(state())[0].ask, exchanges(state())[0].key);
    await wait(100);
    expect(questions().at(-1)!.body).toMatchObject({ nodeId: "n1", question: "Why is it steep?" });
    // It has its place on the server now, so this browser needn't keep it.
    expect(browser.has("learnease:kept:s")).toBe(false);
  });

  it("he can think again by then: he offers the answer at once, and after every load until they say yes or not now", async () => {
    await open();
    store.ask(askOn("n1", { question: "Why is it steep?" }));
    await wait(100);
    model = "working";
    for (let i = 0; i < 2; i++) {
      await again();
      expect([chat(), news()]).toEqual([[["Why is it steep?", "failed"]], ["failed 1"]]);
      store.dispatch({ type: "hush" });
      expect(news()).toEqual(["failed 1"]);
    }
    store.dispatch({ type: "notNow" });
    expect(news()).toEqual([]);
    await again();
    expect([chat(), news()]).toEqual([[["Why is it steep?", "failed"]], []]); // still there in the chat, with its button
  });

  it("the offer that was on the slide when the page went is made again, and so is one they went on past", async () => {
    await open();
    store.ask(askOn("n1", { question: "Why is it steep?" }));
    await wait(100);
    model = "working";
    await wait(20_000);
    expect([says(), news()]).toEqual([copy.away.back, []]);
    await next();
    expect([says(), news()]).toEqual(["Words of s1", ["failed 1"]]);
    await again();
    expect(news()).toEqual(["failed 1"]);
  });

  it("a slide of an answer that couldn't be made is offered again too, and not once it's there", async () => {
    const slide = branch("b1", "n1", "1.a", 1, { eventId: "e1", status: "failed" });
    failing = [{ type: "accepted", eventId: "e1" }, { type: "slide.started", node: { ...slide, status: "pending" } }, { type: "slide.failed", node: slide }, { type: "done", eventId: "e1" }];
    await open();
    store.ask(askOn("n1", { question: "Draw it" }));
    await wait(100);
    const { nodeId, selection, preset, question, source } = askOn("n1", { question: "Draw it" });
    tree = { ...tree, nodes: [...trunk, slide], asks: [{ eventId: "e1", nodeId, selection, preset, question, source, createdAt: Date.now() - 100 }] };
    model = "working";
    await again();
    expect(news()).toEqual(["failed 1"]);
    tree = { ...tree, nodes: [...trunk, { ...slide, status: "ready", html: "<p>made</p>" }] };
    await again();
    expect(news()).toEqual([]);
  });

  it("one that was answered meanwhile, in another tab, isn't asked about any more", async () => {
    await open();
    store.ask(askOn("n1", { question: "Why is it steep?" }));
    await wait(100);
    const { nodeId, selection, preset, question, source } = askOn("n1", { question: "Why is it steep?" });
    tree = { ...tree, asks: [{ eventId: "e1", nodeId, selection, preset, question, source, createdAt: Date.now() - 50 }, { eventId: "e7", nodeId, selection, preset, question, source, createdAt: Date.now() + 1000 }] };
    model = "working";
    await wait(2_000);
    await again();
    expect([chat().length, news()]).toEqual([1, []]);
  });

  it("another tab's questions stay kept, and old ones go", async () => {
    const old = JSON.stringify([{ key: "ask:old", event: askOn("n1", { question: "Old" }), eventId: null, at: Date.now() - 15 * 24 * 3600_000, phase: "failed", error: "away" }]);
    browser.set("learnease:kept:other", old);
    await open();
    // As another tab of the same session would.
    browser.set("learnease:kept:s", JSON.stringify([{ key: "ask:tab2", event: askOn("n2", { question: "From the other tab" }), eventId: null, at: Date.now(), phase: "failed", error: "away" }]));
    store.ask(askOn("n1", { question: "Why is it steep?" }));
    await wait(100);
    await again();
    expect(chat().map(([q]) => q)).toEqual(["From the other tab", "Why is it steep?"]);
  });
});

it("our server is there again and the model still isn't: lessons that are written come, and he says the true reason for the others", async () => {
  model = "gone";
  vi.stubGlobal("fetch", ((real) => async (path: string, init?: RequestInit) => path.endsWith("/lessons") && model === "refused" && JSON.parse(String(init!.body)).nodeId === "n1" ? sse([written("n1")]) : real(path, init))(fetch));
  await open();
  await wait(1_000);
  expect(says()).toBe(copy.away.lessonOffline);
  model = "refused";
  await wait(20_000);
  expect(says()).toBe("Words of s1");
  await next();
  await next();
  expect([state().currentId, says()]).toEqual(["n2", copy.away.lessonTold]);
});

it("a lesson whose connection breaks in the middle goes on as soon as our server is there again", async () => {
  model = "gone";
  let tries = 0;
  vi.stubGlobal("fetch", ((real) => async (path: string, init?: RequestInit) => {
    if (!path.endsWith("/lessons") || JSON.parse(String(init!.body)).nodeId !== "n1") return real(path, init);
    const whole = lesson("n1", ["s1", "s2"]);
    if (++tries === 1) return sse([{ type: "lesson.started", lesson: { ...whole, status: "writing", steps: [] } }, { type: "lesson.step", lessonId: whole.id, step: whole.steps[0] }]);
    if (model === "gone") throw new TypeError("refused");
    return sse([{ type: "lesson.ready", lesson: whole }]);
  })(fetch));
  await open();
  await wait(2_000);
  expect([says(), state().loop.lessons.n1.steps.length]).toEqual(["Words of s1", 1]);
  model = "working";
  await wait(25_000);
  expect(state().loop.lessons.n1.steps.length).toBe(2);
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
  // How things stand isn't a mistake, so only the server's own line about one is marked as failed.
  expect(await boardNotice("Something went wrong on the board.")).toEqual({ text: copy.away.board, failed: false });
  forgetAway();
  model = "working";
  expect(await boardNotice("Something went wrong on the board.")).toEqual({ text: "Something went wrong on the board.", failed: true });
  forgetAway();
  model = "gone";
  expect(await boardNotice("x")).toEqual({ text: copy.away.boardOffline, failed: false });
});

/** A board whose turns are answered by `turn`, and what the page has to say about them. */
function boardOn(turn: (nth: number) => Response | Promise<Response>) {
  let nth = 0;
  const board = createBoardStore("b1", { voice: { want: () => {}, say: () => {}, stop: () => {} }, fetch: (async (url: string) => url.endsWith("/turn")
    ? turn(nth++) : Response.json({ board: { id: "b1", layout: "full", turns: 0 }, things: [], said: [], done: 0 })) as unknown as typeof fetch });
  stop = () => board.dispose();
  board.open("Water");
  return board;
}
const written1 = { type: "item", item: { type: "write", id: "f1", place: { where: "next", of: null, col: null, row: null, w: 6, h: null }, kind: "text", text: "Here", turn: 1, seq: 1 } };

it("on a board he says at once that he can't think when the server says so with the failure, without another look", async () => {
  const board = boardOn(() => sse([{ type: "accepted", turn: 1 }, { type: "error", message: "Something went wrong on the board.", away: "unreachable" }, { type: "done", turn: 1 }]));
  await wait();
  expect([board.getState().notice, board.getState().writing, looks]).toEqual([{ text: copy.away.board, failed: false }, false, 0]);
});

it("on a board he says it as soon as in a lesson while the try goes on, and what still comes takes its place", async () => {
  let send!: (e: Record<string, unknown> & { type: string }) => void;
  const board = boardOn(() => new Response(new ReadableStream<Uint8Array>({ start(c) {
    send = (e) => c.enqueue(new TextEncoder().encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
    send({ type: "accepted", turn: 1 });
  } })));
  await wait(3_000);
  send({ type: "beat" });
  await wait(2_900);
  expect([board.getState().notice, board.getState().writing]).toEqual([null, true]);
  await wait(200);
  expect(board.getState().notice).toEqual({ text: copy.away.board, failed: false });
  send(written1);
  await wait();
  expect(board.getState().notice).toBeNull();
  expect(board.getState().things.map((t) => t.id)).toEqual(["f1"]);
});

it("on a board that's only slow he keeps thinking and says nothing", async () => {
  model = "working";
  const board = boardOn(() => new Promise<Response>(() => {}));
  await wait(30_000);
  expect([board.getState().notice, board.getState().writing]).toEqual([null, true]);
});

it("on a board, that they've asked all they may isn't a failure, and goes with the next thing they ask", async () => {
  model = "working";
  const board = boardOn((nth) => (nth ? sse([{ type: "accepted", turn: 2 }]) : Response.json({ error: "At most 12 questions a minute." }, { status: 429 })));
  await wait();
  expect([board.getState().notice, looks]).toEqual([{ text: "At most 12 questions a minute.", failed: false }, 0]);
  board.send({ source: "typed", text: "Why?" });
  expect([board.getState().notice, board.getState().asked]).toEqual([null, "Why?"]);
});

it.each([["at the day's limit", () => Response.json({ error: "You've asked as much today as one person can." }, { status: 429 })],
  ["while he can't think", () => sse([{ type: "accepted", turn: 2 }, { type: "error", message: "Something went wrong on the board.", away: "refused" }, { type: "done", turn: 2 }])],
])("on a board, somebody who finishes a widget %s has asked for nothing and hears nothing of it", async (_, answer) => {
  const lab = { type: "item", item: { type: "widget", id: "w1", place: { where: "next", of: null, col: null, row: null, w: 6, h: 8 }, widget: { kind: "lab", title: "Tank", data: {} }, turn: 1, seq: 1 } };
  let turns = 0;
  const board = boardOn((nth) => { turns++; return nth === 1 ? answer() : nth ? sse([{ type: "accepted", turn: 3 }, { type: "error", message: "x", away: "refused" }]) : sse([{ type: "accepted", turn: 1 }, lab, { type: "done", turn: 1 }]); });
  await wait();
  board.event({ type: "widget", id: "w1", state: "ready", error: null });
  board.widgets.event("w1", { type: "mark", mark: "full", note: "The tank is full." });
  await wait(3_000);
  expect([turns, board.getState().notice, board.getState().writing]).toEqual([2, null, false]);
  // What he has said about something they did ask for stays, whatever they do in the widget meanwhile.
  board.send({ source: "typed", text: "Why?" });
  await wait();
  board.widgets.event("w1", { type: "mark", mark: "empty", note: "The tank is empty." });
  await wait(12_000);
  expect([turns, board.getState().notice]).toEqual([4, { text: copy.away.board, failed: false }]);
});

it("on a board, a turn that broke off is told in plain words, never in the browser's", async () => {
  model = "working";
  const board = boardOn(() => { throw new TypeError("Failed to fetch"); });
  await wait();
  expect(board.getState().notice).toEqual({ text: copy.error.unexpected, failed: true });
});

it("on the board that line goes once he can think again, and he says so", async () => {
  const silent = { want: () => {}, say: () => {}, stop: () => {} };
  const board = createBoardStore("b1", { voice: silent, fetch: (async (url: string) => url.endsWith("/turn")
    ? sse([{ type: "accepted", turn: 1 }, { type: "error", message: "Something went wrong on the board." }, { type: "done" }])
    : Response.json({ board: { id: "b1", layout: "full", turns: 0 }, things: [], said: [], done: 0 })) as unknown as typeof fetch });
  board.open("Water");
  await wait(100);
  expect(board.getState().notice?.text).toBe(copy.away.board);
  model = "working";
  await wait(20_000);
  expect(board.getState().notice).toEqual({ text: copy.away.boardBack, failed: false });
  board.dispose();
});
