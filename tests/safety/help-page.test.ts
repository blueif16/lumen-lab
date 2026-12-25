// The help words on the page, with a scripted server: they come as his answer, they aren't read aloud, they stay until the
// student goes on, and nothing around them says "try again" (lib/agents/help.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameHandle } from "../../components/frame/SlideFrame";
import { helpAfter, helpAside } from "../../lib/agents/help";
import { forgetAway } from "../../lib/client/away";
import { combine, createSessionStore, exchanges, outcome, speaking } from "../../lib/client/session-store";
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

describe("on a slide", () => {
  const browser = new Map<string, string>();
  let trail: TrailRequest[], stop = () => {}, store: ReturnType<typeof createSessionStore>;
  const sse = (events: object[]) => new Response(events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
  const frame: FrameHandle = { snapshot: async () => null, targets: async () => [target(1, "Slope")] };
  const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  beforeEach(async () => {
    vi.useFakeTimers();
    forgetAway();
    trail = [];
    browser.clear();
    vi.stubGlobal("localStorage", { getItem: (k: string) => browser.get(k) ?? null, setItem: (k: string, v: string) => void browser.set(k, v), removeItem: (k: string) => void browser.delete(k) });
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (path.endsWith("/tree")) return Response.json(view(trunk, { prefs: { teaching: true, off: [] } }));
      if (path.startsWith("/api/health")) return Response.json({ ok: false, services: { model: { state: "refused" } } });
      if (path.endsWith("/trail")) { trail.push(body); return new Response(null, { status: 204 }); }
      if (path.endsWith("/lessons")) return sse([{ type: "lesson.ready", lesson: lesson(body.nodeId, ["s1", "s2"]) }]);
      if (path.endsWith("/ask")) return sse([{ type: "accepted", eventId: "e1" }, helpAside("e1", "n1", help), { type: "done", eventId: "e1" }]);
      return Response.json({});
    });
    store = createSessionStore("s");
    stop = store.start();
    await wait();
    for (const n of trunk) store.attach(n.id, frame);
    await wait(50);
    store.ask(askOn("n1", { question: DANGER }));
    await wait(200);
  });
  afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("they are the answer: nothing failed, nothing is kept to be asked again, and the server hears of no step", async () => {
    expect(currentStep(store.getState().loop)?.say).toBe(help.words);
    const [x] = exchanges(store.getState());
    expect(outcome(x).state).toBe("shown");
    await wait(60_000);
    expect(currentStep(store.getState().loop)?.say).toBe(help.words);
    expect([...browser.values()].join()).not.toContain("stepfather");
    expect(JSON.stringify(trail)).not.toContain("e1");
    expect(combine(speaking(store.getState())).filter((l) => l.kind === "failed")).toEqual([]);
  });
});

it("they come before the page itself says that he's away", () => expect(helpAfter.ms).toBeLessThan(LATE_MS));
