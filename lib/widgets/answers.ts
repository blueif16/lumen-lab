// A try at a widget's question, on a board or in the library: written into what this person knows (lib/recall), so that he
// remembers it and asks it again on a later day (docs/design/memory.md, "Boards and widgets"). Server only.
import { eq } from "drizzle-orm";
import type { Try, WidgetSpec } from "../board/types";
import { boards, db, first, sessions } from "../db";
import { findAsset } from "../assets/store";
import { recordBoardAnswer } from "../recall/store";
import { questionOf } from "./asked";
import { partLike } from "./lab3d";
import { plainText } from "./plain";

/** What the parts of a 3D lab's model are called. They are in the model's parts file; the lab names a part only where it says it otherwise. */
async function labels(widget: WidgetSpec, boardId: string): Promise<(part: string) => string | null> {
  const model = (widget.data.explore as { model?: unknown } | null | undefined)?.model;
  if (widget.kind !== "lab" || typeof model !== "string") return () => null;
  const board = await first(db.select({ ownerId: sessions.ownerId }).from(boards).innerJoin(sessions, eq(sessions.id, boards.sessionId)).where(eq(boards.id, boardId)).limit(1));
  const points = Object.entries((await findAsset(model, board?.ownerId ?? null).catch(() => null))?.info.parts?.points ?? {}).map(([name, p]) => ({ name, label: p.label }));
  return (part) => partLike(part, points)?.label ?? null;
}

/**
 * `again`: it was opened by itself, away from the lesson that taught it (the library). Gives whether it is kept: a question
 * that can't be asked in words, such as one about a graph, isn't.
 */
export async function recordTry(widget: WidgetSpec, { at, answer }: { at: number; answer: Try }, { boardId, thingId, again }: { boardId: string; thingId: string; again?: boolean }): Promise<boolean> {
  const question = questionOf(widget, answer, await labels(widget, boardId));
  if (!question) return false;
  const { picked, right, nth, sure, helped } = answer;
  return !!(await recordBoardAnswer(boardId, thingId, {
    question, picked: picked && (plainText(picked) ?? picked), right, nth, at,
    ...(sure !== undefined && { sure }), ...(helped && { helped }), ...(again && { again }),
  }));
}
