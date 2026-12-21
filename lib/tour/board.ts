// The board every tour session starts with (docs/design/tour.md, "Your board"): on slide 2 of the heart course, "Inside the
// heart", with a heading, the 3D heart lab and a note beside it, written as one turn of his so he is told it's there
// (boardsOn) and can open it when they ask. Made once per session, when /tour makes the session.
import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { boardsOn, createBoardOnce, findBoard, finishTurn, nextTurn, saveItem } from "../board/store";
import type { Board, Place, StreamItem, WidgetSpec } from "../board/types";
import { db, first, nodes } from "../db";
import { sleep } from "../db/shared";
import heartLab from "@/tests/lab3d/fixtures/heart-dissection.json";

/** The heart course's "Four chambers": the slide whose board it is. */
export const BOARD_SLIDE = 2;
export const BOARD_TITLE = "Inside the heart";

const place = (p: Partial<Place> & Pick<Place, "where">): Place => ({ of: null, col: null, row: null, w: 12, h: null, ...p });

/** What is on it when it opens: a heading and a note that says what to ask him for. */
export const BOARD_ITEMS: Extract<StreamItem, { type: "write" | "widget" }>[] = [
  { type: "write", id: "hh", kind: "heading", text: BOARD_TITLE, place: place({ where: "next", w: 12 }), turn: 0, seq: 0 },
  { type: "write", id: "hn", kind: "note", place: place({ where: "next", w: 12 }), turn: 0, seq: 0, text: "Ask me for the heart in **3D**, or for a **picture** of it." },
];

/** The 3D heart and its note: what he places when they ask for it in 3D. The same lab as the board demo's ?case=heart. */
export const LAB_ITEMS: Extract<StreamItem, { type: "write" | "widget" }>[] = [
  { type: "widget", id: "heart", widget: heartLab as WidgetSpec, place: place({ where: "next", w: 8, h: 13 }), turn: 0, seq: 0 },
  {
    type: "write", id: "hl", kind: "note", place: place({ where: "right", of: "heart", w: 4 }), turn: 0, seq: 0,
    text: "Drag **Cut open** to look inside. Tap a part to see its name, and press **Listen** to hear a heart beat.",
  },
];

/** A labelled drawing of the heart from Wikimedia Commons ("Diagram of the human heart", CC BY-SA 3.0). */
export const PICTURE_ITEMS: Extract<StreamItem, { type: "widget" }>[] = [{
  type: "widget", id: "pic", place: place({ where: "next", w: 6, h: 12 }), turn: 0, seq: 0,
  widget: {
    kind: "image", title: "The heart's four chambers",
    data: {
      source: "web", url: "https://commons.wikimedia.org/wiki/Special:FilePath/Diagram_of_the_human_heart_(cropped).svg?width=1200",
      link: "https://commons.wikimedia.org/wiki/File:Diagram_of_the_human_heart_(cropped).svg",
      alt: "A labelled drawing of the heart cut open, showing its four chambers, valves and the big blood vessels",
      caption: "Wikimedia Commons, CC BY-SA 3.0",
    },
  } as WidgetSpec,
}];

type Said = Extract<StreamItem, { type: "say" }>;
const say = (text: string, at: string | null): Said => ({ type: "say", text, at, face: "pleased", turn: 0, seq: 0 } as Said);

/**
 * On the tour's board, asking for the heart in 3D or for a picture of it is answered at once with what is prepared, so the
 * tour shows the board placing a 3D lab or a picture without waiting for the model (user, Dec 20: "Both should be prepared by
 * the agent and just placed onto the canvas"). null for every other board and every other question: those go to him.
 */
export function preparedTurn(title: string, text: string | null): StreamItem[] | null {
  if (title !== BOARD_TITLE || !text) return null;
  if (/\b3\s?-?d\b|three[- ]d|\bmodel\b|\blab\b/i.test(text)) {
    // What he places comes first, so it is there at once; he talks about it after (the board shows items in order).
    return [...LAB_ITEMS, say("Here's the heart in 3D. Turn it round, then drag Cut open to look inside.", "heart")];
  }
  if (/picture|image|photo|drawing|diagram/i.test(text)) return [...PICTURE_ITEMS, say("Here's a drawing of it, with the four chambers labelled.", "pic")];
  return null;
}

/** The tour board's id, the same for every request about this session: two at once make one board. */
const tourBoardId = (sessionId: string) =>
  `b_${[...createHash("sha256").update(`tour:${sessionId}`).digest()].slice(0, 12).map((b) => "0123456789abcdefghijkmnpqrstuvwxyz"[b % 34]).join("")}`;

/**
 * The board on the session's slide 2, made the first time and found after that. null when the session has no slide 2. It
 * counts as there (boardsOn) once its first turn is saved, so a request that finds it made by another one waits for that.
 */
export async function tourBoard(sessionId: string): Promise<Board | null> {
  const slide = await first(db.select({ id: nodes.id }).from(nodes)
    .where(and(eq(nodes.sessionId, sessionId), eq(nodes.kind, "trunk"), isNull(nodes.parentId), eq(nodes.order, BOARD_SLIDE))).limit(1));
  if (!slide) return null;
  const there = (await boardsOn(sessionId, slide.id)).find((b) => b.title === BOARD_TITLE);
  if (there) return there;
  const id = tourBoardId(sessionId);
  const board = await createBoardOnce(id, { sessionId, nodeId: slide.id, title: BOARD_TITLE });
  if (!board) {
    for (let waited = 0; waited < 10_000; waited += 200) {
      const made = await findBoard(id);
      if (made && made.turns > 0) return (await boardsOn(sessionId, slide.id)).find((b) => b.id === id) ?? null;
      await sleep(200);
    }
    return null;
  }
  // Its first turn: the items go in before the turn is counted, which is when the board is there for everyone.
  const turn = board.turns + 1;
  for (const [i, item] of BOARD_ITEMS.entries()) await saveItem(board.id, { ...item, turn, seq: i + 1 });
  await nextTurn(board.id);
  await finishTurn(board.id, turn);
  return { ...board, turns: turn };
}
