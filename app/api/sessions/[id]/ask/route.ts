import { startAsk } from "@/lib/orchestrator";
import { getSession, HttpError, respond, takeAskSlot } from "@/lib/sessions";
import { askEventSchema, type AskStreamEvent } from "@/lib/types";

export const POST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const ask = askEventSchema.safeParse(await req.json().catch(() => null));
  if (!ask.success) throw new HttpError(400, ask.error.issues[0]?.message ?? "This question isn't complete.");
  getSession(id);
  if (!takeAskSlot(id)) throw new HttpError(429, "At most 10 questions a minute. Wait a few seconds and ask again."); // COPY:

  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { controller = c; } });
  // If the student leaves, enqueue throws, startAsk ignores it, and the work is still finished and saved.
  const send = (e: AskStreamEvent) => controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
  startAsk(id, ask.data, send).finished.then(() => controller.close()).catch(() => {});

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform", // no-transform: compression would hold the events back
      "X-Accel-Buffering": "no",
    },
  });
});
