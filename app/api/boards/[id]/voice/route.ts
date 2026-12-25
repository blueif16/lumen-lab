import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { askerId } from "@/lib/account";
import { ownBoard } from "@/lib/board/store";
import { notNow, pay, payerOf } from "@/lib/budget";
import { boardSaid, db, first, nodes } from "@/lib/db";
import { eventStream, HttpError, respond } from "@/lib/sessions";
import { DEFAULT_VOICE, languageOf, speak, VOICE_IDS, voiceIdOf } from "@/lib/speech";
import { timed } from "@/lib/timing";
import type { SpeechStreamEvent } from "@/lib/types";

/** voice: the one the student chose in Play (lib/voices.ts); one we don't know is the default one. */
const voiceRequestSchema = z.object({ sayId: z.string().trim().min(1).max(20), voice: z.enum(VOICE_IDS).catch(DEFAULT_VOICE).optional() });

/**
 * His voice for one line he said on a board, in the voice the student chose, sent while it is recorded, with the time of each
 * word: the same answer as play mode's speech route. The words are read from `board_said` here, so nobody can have any other words spoken with our key.
 */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const who = await askerId(req);
  const board = await ownBoard((await params).id, who);
  const parsed = voiceRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A line needs {sayId}.");
  const line = await first(db.select({ text: boardSaid.text }).from(boardSaid)
    .where(and(eq(boardSaid.boardId, board.id), eq(boardSaid.sayId, parsed.data.sayId))).limit(1));
  if (!line) throw new HttpError(404, "This line isn't on this board.");
  const [html, no] = await Promise.all([
    board.nodeId ? first(db.select({ html: nodes.html }).from(nodes).where(eq(nodes.id, board.nodeId)).limit(1)).then((n) => n?.html ?? "") : "",
    pay(payerOf(req, who), "voice", line.text.length / 100),
  ]);
  if (no) return notNow(no); // his line stays in words
  const slideLang = html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;
  return eventStream<SpeechStreamEvent>((send) => speak(line.text, languageOf(line.text, slideLang), send, voiceIdOf(parsed.data.voice)));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/boards/:id/voice", handlePOST);
