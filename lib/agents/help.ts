// The net under his answers. Somebody writes a clear sentence of danger (../danger.ts). While the model can read it, he answers
// in his own words, and nothing here is used. When it can't (it's away, it says no, it doesn't begin, or they've had all they
// may ask for now), the help words are his answer, at once, in place of "I can't think right now" or "You've asked as much
// today as one person can" (docs/design/safety.md, "Distress, danger and harm").
//
// They come as an answer of his does, so the page needs nothing new for them. Nothing of it is kept: not what they wrote and
// not that it was answered. So it isn't offered again, and nobody pays for it.
import { brokeOffLine, inputLine, takeFromLog } from "../board/log";
import { applyEvents, finishTurn, nextTurn } from "../board/store";
import type { BoardStreamEvent, BoardTurn } from "../board/types";
import type { Help } from "../danger";
import { newId } from "../ids";
import type { AskStreamEvent } from "../types";

/**
 * So long he has for a first word of his own, which comes after about 1.1 s. After 6 s the page says that he's away
 * (lib/lesson/loop.ts, LATE_MS), and the help words come before that. Tests shorten it.
 */
export const helpAfter = { ms: 5_000 };

/** The help words as his answer to what they asked on a slide. "here:" is a lesson that only the page knows, so nothing of it goes to the trail. */
export const helpAside = (eventId: string, nodeId: string, { words }: Help): AskStreamEvent => ({
  type: "lesson.started",
  lesson: {
    id: `here:${eventId}`, nodeId, aside: { eventId, after: null, help: true }, version: 1, status: "ready",
    steps: [{ id: `${eventId}.help`, detour: false, say: words, move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, anchors: [] }],
  },
});

/** The whole answer, for a question that no call is made for. */
export function answerWithHelp(nodeId: string, help: Help, emit: (e: AskStreamEvent) => void): { eventId: string } {
  const eventId = newId("e");
  for (const e of [{ type: "accepted", eventId }, helpAside(eventId, nodeId, help), { type: "done", eventId }] satisfies AskStreamEvent[]) emit(e);
  return { eventId };
}

const helpLine = (turn: number, { words }: Help): BoardStreamEvent =>
  ({ type: "item", item: { type: "say", turn, seq: 1, sayId: `t${turn}.1`, text: words, at: null, face: "attentive", help: true } });

/** The same on a board: one line of his, which isn't kept with the board. `events`: what they did there since the last turn. */
export async function turnWithHelp(boardId: string, events: BoardTurn["events"], help: Help, emit: (e: BoardStreamEvent) => void): Promise<void> {
  await applyEvents(boardId, events);
  const turn = await nextTurn(boardId);
  await finishTurn(boardId, turn);
  for (const e of [{ type: "accepted", turn }, helpLine(turn, help), { type: "done", turn }] satisfies BoardStreamEvent[]) emit(e);
}

/**
 * Passes on what comes of a turn. When it fails before he has said or put up anything, the help words go out instead of the
 * failure. `over`: once the turn has ended, it takes what they wrote out of the board's log again, and says whether help was given.
 */
export function helpUnder(boardId: string, input: BoardTurn["input"], help: Help, emit: (e: BoardStreamEvent) => void) {
  let turn = 0, begun = false, given = false;
  return {
    emit(e: BoardStreamEvent) {
      if (e.type === "accepted") turn = e.turn;
      if (e.type === "item") begun = true;
      if (e.type !== "error" || begun) return emit(e);
      given = true;
      emit(helpLine(turn, help));
    },
    async over(): Promise<boolean> {
      if (given) await takeFromLog(boardId, inputLine(turn, input), brokeOffLine(turn, false));
      return given;
    },
  };
}
