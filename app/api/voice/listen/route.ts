import { upgradeWebSocket } from "@vercel/functions";
import { listen, MAX_PIECE, ticketIn } from "@/lib/voice";

/** A connection ends by itself before this (lib/voice.ts, `listening`). */
export const maxDuration = 300;

/**
 * The student's sound in, Deepgram's words out, over a WebSocket, with a ticket from POST /api/voice/token as its protocol.
 * Only on Vercel: Next.js itself takes no WebSockets, so anywhere else the ticket names another door (lib/voice.ts).
 */
export async function GET(request: Request) {
  const ticket = ticketIn(request.headers.get("sec-websocket-protocol"));
  if (!ticket) return new Response(null, { status: 401 });
  if (!process.env.VERCEL) return new Response(null, { status: 426 });
  return upgradeWebSocket((ws) => listen(ws, ticket), { maxPayload: MAX_PIECE });
}
