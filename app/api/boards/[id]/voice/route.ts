import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { askerId } from "@/lib/account";
import { ownBoard } from "@/lib/board/store";
import { boardSaid, db, first, nodes } from "@/lib/db";
import { HttpError, respond } from "@/lib/sessions";
import { DEFAULT_VOICE, languageOf, speak, VOICE_IDS, voiceIdOf } from "@/lib/speech";
import { timed } from "@/lib/timing";

/** voice: the one the student chose in Play (lib/voices.ts); one we don't know is the default one. */
const voiceRequestSchema = z.object({ sayId: z.string().trim().min(1).max(20), voice: z.enum(VOICE_IDS).catch(DEFAULT_VOICE).optional() });

/**
 * His voice for one line he said on a board, in the voice the student chose, with the time of each word: the same answer as
 * play mode's speech route. The
 * words are read from `board_said` here, so nobody can have any other words spoken with our key.
 */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const board = await ownBoard((await params).id, await askerId(req));
  const parsed = voiceRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A line needs {sayId}.");
  const line = await first(db.select({ text: boardSaid.text }).from(boardSaid)
    .where(and(eq(boardSaid.boardId, board.id), eq(boardSaid.sayId, parsed.data.sayId))).limit(1));
  if (!line) throw new HttpError(404, "This line isn't on this board.");
  const html = board.nodeId ? (await first(db.select({ html: nodes.html }).from(nodes).where(eq(nodes.id, board.nodeId)).limit(1)))?.html ?? "" : "";
  const slideLang = html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;
  try {
    return await speak(line.text, languageOf(line.text, slideLang), voiceIdOf(parsed.data.voice));
  } catch (e) {
    console.error("board voice:", e instanceof Error ? e.message : e);
    throw new HttpError(502, "His voice couldn't be made just now.");
  }
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/boards/:id/voice", handlePOST);
