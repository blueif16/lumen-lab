import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { askerId } from "@/lib/account";
import { boards, boardSaid, db } from "@/lib/db";
import { getNode, HttpError, ownSession, respond } from "@/lib/sessions";
import { languageOf, speak } from "@/lib/speech";

const voiceRequestSchema = z.object({ sayId: z.string().trim().min(1).max(20) });

// COPY: what the page is told when a board or one of its lines isn't there, or isn't theirs.
const NO_LINE = "This line isn't on this board.";

/**
 * His voice for one line he said on a board, with the time of each word: the same answer as play mode's speech route. The
 * words are read from `board_said` here, so nobody can have any other words spoken with our key.
 */
export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const parsed = voiceRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A line needs {sayId}.");
  const board = db.select({ sessionId: boards.sessionId, nodeId: boards.nodeId }).from(boards).where(eq(boards.id, id)).get();
  if (!board) throw new HttpError(404, NO_LINE);
  // Someone else's board is as if it didn't exist.
  try {
    ownSession(board.sessionId, askerId(req));
  } catch {
    throw new HttpError(404, NO_LINE);
  }
  const line = db.select({ text: boardSaid.text }).from(boardSaid).where(and(eq(boardSaid.boardId, id), eq(boardSaid.sayId, parsed.data.sayId))).get();
  if (!line) throw new HttpError(404, NO_LINE);
  const html = board.nodeId ? (() => { try { return getNode(board.nodeId!).html; } catch { return ""; } })() : "";
  const slideLang = html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;
  try {
    return await speak(line.text, languageOf(line.text, slideLang));
  } catch (e) {
    console.error("board voice:", e instanceof Error ? e.message : e);
    throw new HttpError(502, "His voice couldn't be made just now.");
  }
});
