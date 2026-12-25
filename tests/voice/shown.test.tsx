// Why listening stopped by itself, where the student reads it: in his bubble beside a slide, and under a board.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BoardVoice } from "@/components/guide/board-voice";
import type { BoardStore } from "@/lib/client/board-store";
import type { TalkState } from "@/lib/client/talk";

const now = vi.hoisted(() => ({ on: false, starting: false, level: 0, words: "", over: false, late: false, problem: null, usedUp: null }) as TalkState);
// What is drawn without a browser is drawn from this state (useTalk).
vi.mock("@/lib/client/talk", async (real) => ({ ...(await real<object>()), SILENT: now }));

const { BoardGuide } = await import("@/components/guide/BoardGuide");
const { useProblem, You } = await import("@/components/guide/Listening");
const { words } = await import("@/components/guide/words");

const still = <T,>(state: T) => ({ getState: () => state, subscribe: () => () => {} });
const talk = { ...still(now), down: () => {}, up: () => {}, stop: () => {} };
const Bubble = () => { const toRead = useProblem(talk); return <You talk={talk} asked="Why is it 42 degrees?" isThinking={false} onProblemRead={toRead} under={false} />; };
const board = { ...still({ asked: null, writing: false, problem: null, said: [] }), player: still({ doing: "idle", line: null }) } as unknown as BoardStore;
const Board = () => <BoardGuide store={board} voice={{ ...still({ speaking: false }), timings: () => [] } as unknown as BoardVoice} talk={talk} rects={{}}
  pen={{ get: () => null, set: () => {}, subscribe: () => () => {} }} onTyping={() => {}} onDropped={() => {}} />;
const USED_UP = "You've talked with him as long as one person can today. It goes on tomorrow.";

describe.each([["beside a slide", Bubble], ["on a board", Board]])("why listening stopped, %s", (_, Place) => {
  const html = (state: Partial<TalkState>) => { Object.assign(now, { on: false, problem: null, usedUp: null }, state); return renderToStaticMarkup(<Place />).replaceAll("&#x27;", "'"); };
  it("is there in the server's own words when the minutes are used up", () => expect(html({ problem: "usedUp", usedUp: USED_UP })).toContain(USED_UP));
  it("is there for a microphone that isn't allowed", () => expect(html({ problem: "noMicrophone" })).toContain(words.problem.noMicrophone));
  it("is gone once he listens again, and nothing is said when nothing is wrong", () => {
    expect(html({ on: true, problem: "noMicrophone" })).not.toContain(words.problem.noMicrophone);
    expect(html({})).not.toContain('role="alert"');
  });
});

it("doesn't stand in the place of their next question once it has been read", () => {
  Object.assign(now, { on: false, problem: "noMicrophone" });
  expect(renderToStaticMarkup(<You talk={talk} asked="Why is it 42 degrees?" isThinking={false} onProblemRead={null} under={false} />)).toContain("Why is it 42 degrees?");
});
