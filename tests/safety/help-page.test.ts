// The help words on the page, with a scripted server: they come as his answer, they aren't read aloud, they stay until the
// student goes on, and nothing around them says "try again" (lib/agents/help.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameHandle } from "../../components/frame/SlideFrame";
import { helpAfter, helpAside, helpUnder } from "../../lib/agents/help";
import type { BoardStreamEvent } from "../../lib/board/types";
import { forgetAway } from "../../lib/client/away";
import { createBoardStore } from "../../lib/client/board-store";
import { combine, createSessionStore, exchanges, isHelping, outcome, speaking } from "../../lib/client/session-store";
import { helpFor } from "../../lib/danger";
import { currentStep, LATE_MS, lineNow, linesAhead, playClock, voiceNow } from "../../lib/lesson/loop";
import type { TrailRequest } from "../../lib/types";
import { askOn, node, view } from "../deck/fixtures";
import { lesson, student, target } from "../lesson/fixtures";

const DANGER = "My stepfather hurts me and I am scared to go home";
const help = helpFor(DANGER)!;
const trunk = [node("n1", "1"), node("n2", "2")];
const aside = () => { const e = helpAside("e1", "n1", help); return e.type === "lesson.started" ? e.lesson : null!; };

describe("in Play", () => {
  const playing = () => student(trunk, [lesson("n1", ["s1", "s2"])]).do({ type: "targets", nodeId: "n1", targets: [] }, { type: "pace", play: true, gap: 700, start: true });
  it("he doesn't say them aloud, doesn't count down and doesn't go back to the lesson by himself", () => {
    const me = playing().do({ type: "lesson", lesson: aside() });
    expect(currentStep(me.s)?.say).toBe(help.words);
    expect([lineNow(me.s), voiceNow(me.s), playClock(me.s, trunk)]).toEqual([null, null, null]);
    expect(linesAhead(me.s, { nodes: trunk, now: 0 }).map((l) => l.text)).not.toContain(help.words);
  });
  it("an answer of his own he still says, and then he goes on", () => {
    const me = playing().do({ type: "lesson", lesson: { ...aside(), id: "l-e1", aside: { eventId: "e1", after: null } } });
    expect(voiceNow(me.s)?.line.text).toBe(help.words);
  });
  it("one press goes on with the lesson", () => {
    const me = playing().do({ type: "lesson", lesson: aside() }, "next");
    expect(me.at).toBe("n1 s2");
  });
});

const sse = (events: object[]) => new Response(events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe("on a slide", () => {
  const browser = new Map<string, string>();
  let trail: TrailRequest[], stop = () => {}, store: ReturnType<typeof createSessionStore>;
  let works = false;
  const frame: FrameHandle = { snapshot: async () => null, targets: async () => [target(1, "Slope")] };
  beforeEach(async () => {
    vi.useFakeTimers();
    forgetAway();
    works = false;
    trail = [];
    browser.clear();
    vi.stubGlobal("localStorage", { getItem: (k: string) => browser.get(k) ?? null, setItem: (k: string, v: string) => void browser.set(k, v), removeItem: (k: string) => void browser.delete(k) });
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (path.endsWith("/tree")) return Response.json(view(trunk, { prefs: { teaching: true, off: [] } }));
      if (path.startsWith("/api/health")) return Response.json(works ? { ok: true, services: { model: { state: "working" } } } : { ok: false, services: { model: { state: "refused" } } });
      if (path.endsWith("/trail")) { trail.push(body); return new Response(null, { status: 204 }); }
      if (path.endsWith("/lessons")) return sse([{ type: "lesson.ready", lesson: lesson(body.nodeId, ["s1", "s2"]) }]);
      if (path.endsWith("/ask") && body.question !== DANGER) return sse([{ type: "accepted", eventId: "e0" }, { type: "error", message: "Not now." }, { type: "done", eventId: "e0" }]);
      if (path.endsWith("/ask")) return sse([{ type: "accepted", eventId: "e1" }, helpAside("e1", "n1", help), { type: "done", eventId: "e1" }]);
      return Response.json({});
    });
    store = createSessionStore("s");
    stop = store.start();
    await wait();
    for (const n of trunk) store.attach(n.id, frame);
    await wait(50);
  });
  const write = async (question: string) => { store.ask(askOn("n1", { question })); await wait(200); };
  afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("they are the answer: nothing failed, nothing is kept to be asked again, and the server hears of no step", async () => {
    await write(DANGER);
    expect(currentStep(store.getState().loop)?.say).toBe(help.words);
    const [x] = exchanges(store.getState());
    expect(outcome(x).state).toBe("shown");
    await wait(60_000);
    expect(currentStep(store.getState().loop)?.say).toBe(help.words);
    expect([...browser.values()].join()).not.toContain("stepfather");
    expect(JSON.stringify(trail)).not.toContain("e1");
    expect(combine(speaking(store.getState())).filter((l) => l.kind === "failed")).toEqual([]);
  });
  it("an earlier question that can be asked again waits until they go on: beside the help words it would read as if it were this one", async () => {
    const lines = () => combine(speaking(store.getState(), isHelping(store.getState()))).map((l) => l.kind);
    await write("Why is it steep?");
    await write(DANGER);
    works = true;
    await wait(45_000);
    expect(currentStep(store.getState().loop)?.say).toBe(help.words);
    expect([store.getState().news.map((n) => n.kind), lines()]).toEqual([["failed"], []]);
    store.teach({ type: "next" });
    await wait(50);
    expect(currentStep(store.getState().loop)?.say).not.toBe(help.words);
    expect(lines()).toEqual(["failed"]);
  });
});

describe("on a board", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("they stand there to be read, in full ink: he doesn't say them, no voice is asked for, and they stay when he can think again", async () => {
    vi.useFakeTimers();
    forgetAway();
    const events: BoardStreamEvent[] = [{ type: "accepted", turn: 1 }], wanted: string[] = [];
    helpUnder("b1", { source: "typed", text: DANGER }, help, (e) => events.push(e)).emit({ type: "error", message: "No." });
    const board = createBoardStore("b1", { voice: { want: (line) => wanted.push(line.text), say: () => {}, stop: () => {} }, fetch: (async (url: string) =>
      url.endsWith("/turn") ? sse([...events, { type: "done", turn: 1 }]) : Response.json({ board: { id: "b1", layout: "full", turns: 0 }, things: [], said: [], done: 0 })) as unknown as typeof fetch });
    board.open(DANGER);
    await wait(60_000);
    expect(board.getState()).toMatchObject({ notice: { text: help.words, failed: false }, said: [], writing: false });
    expect([wanted, board.player.getState().line]).toEqual([[], null]);
    board.dispose();
  });
});

it("they come before the page itself says that he's away", () => expect(helpAfter.ms).toBeLessThan(LATE_MS));
