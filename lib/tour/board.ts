// The board every tour session starts with (docs/design/tour.md, "Your board"): on slide 2 of the heart course, "Inside the
// heart", with a heading, the 3D heart lab and a note beside it, written as one turn of his so he is told it's there
// (boardsOn) and can open it when they ask. Made once per session, when /tour makes the session.
import { and, eq, isNull } from "drizzle-orm";
import { boardsOn, createBoard, nextTurn, saveItem } from "../board/store";
import type { Board, Place, StreamItem, WidgetSpec } from "../board/types";
import { db, nodes } from "../db";
import heartLab from "@/tests/lab3d/fixtures/heart-dissection.json";

/** The heart course's "Four chambers": the slide whose board it is. */
export const BOARD_SLIDE = 2;
export const BOARD_TITLE = "Inside the heart";

const place = (p: Partial<Place> & Pick<Place, "where">): Place => ({ of: null, col: null, row: null, w: 12, h: null, ...p });

/** What is on it, as he would have written it. The same things as the board demo's ?case=heart (app/dev/board/script.ts). */
export const BOARD_ITEMS: Extract<StreamItem, { type: "write" | "widget" }>[] = [
  { type: "write", id: "hh", kind: "heading", text: BOARD_TITLE, place: place({ where: "next", w: 12 }), turn: 0, seq: 0 },
  { type: "widget", id: "heart", widget: heartLab as WidgetSpec, place: place({ where: "next", w: 8, h: 13 }), turn: 0, seq: 0 },
  {
    type: "write", id: "hn", kind: "note", place: place({ where: "right", of: "heart", w: 4 }), turn: 0, seq: 0,
    text: "Drag **Cut open** to look inside. Tap a part to see its name, and press **Listen** to hear a heart beat.",
  },
];

/** The board on the session's slide 2, made the first time and found after that. null when the session has no slide 2. */
export function tourBoard(sessionId: string): Board | null {
  const slide = db.select({ id: nodes.id }).from(nodes)
    .where(and(eq(nodes.sessionId, sessionId), eq(nodes.kind, "trunk"), isNull(nodes.parentId), eq(nodes.order, BOARD_SLIDE))).get();
  if (!slide) return null;
  const there = boardsOn(sessionId, slide.id).find((b) => b.title === BOARD_TITLE);
  if (there) return there;
  const board = createBoard({ sessionId, nodeId: slide.id, title: BOARD_TITLE });
  const turn = nextTurn(board.id);
  BOARD_ITEMS.forEach((item, i) => saveItem(board.id, { ...item, turn, seq: i + 1 }));
  return { ...board, turns: turn };
}
