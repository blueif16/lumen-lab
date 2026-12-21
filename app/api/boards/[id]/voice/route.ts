import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { askerId } from "@/lib/account";
import { ownBoard } from "@/lib/board/store";
import { boardSaid, db, nodes } from "@/lib/db";
import { HttpError, respond } from "@/lib/sessions";
import { languageOf, speak } from "@/lib/speech";

const voiceRequestSchema = z.object({ sayId: z.string().trim().min(1).max(20) });

/**
 * His voice for one line he said on a board, with the time of each word: the same answer as play mode's speech route. The
 * words are read from `board_said` here, so nobody can have any other words spoken with our key.
 */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const board = ownBoard((await params).id, askerId(req));
  const parsed = voiceRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A line needs {sayId}.");
  const line = db.select({ text: boardSaid.text }).from(boardSaid)
    .where(and(eq(boardSaid.boardId, board.id), eq(boardSaid.sayId, parsed.data.sayId))).get();
  if (!line) throw new HttpError(404, "This line isn't on this board.");
  const html = board.nodeId ? db.select({ html: nodes.html }).from(nodes).where(eq(nodes.id, board.nodeId)).get()?.html ?? "" : "";
  const slideLang = html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;
  try {
    return await speak(line.text, languageOf(line.text, slideLang));
  } catch (e) {
    console.error("board voice:", e instanceof Error ? e.message : e);
    throw new HttpError(502, "His voice couldn't be made just now.");
  }
});
