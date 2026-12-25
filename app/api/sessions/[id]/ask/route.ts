import { and, eq, gt } from "drizzle-orm";
import { askerId } from "@/lib/account";
import { answerWithHelp } from "@/lib/agents/help";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { copy } from "@/lib/copy";
import { helpFor } from "@/lib/danger";
import { db, events, first } from "@/lib/db";
import { startAsk } from "@/lib/orchestrator";
import { checkedStream, HttpError, ownSession, respond, takeAskSlot } from "@/lib/sessions";
import { askEventSchema, type AskStreamEvent } from "@/lib/types";
import { timed } from "@/lib/timing";

/** Somebody who goes on talking takes their question back within this time. */
const JUST_NOW_MS = 60_000;
/** Whether it takes the place of a question they really asked here just now. */
const takesBack = async (sessionId: string, eventId: string | undefined): Promise<boolean> => !!eventId
  && !!(await first(db.select({ id: events.id }).from(events).where(and(eq(events.id, eventId), eq(events.sessionId, sessionId), gt(events.createdAt, Date.now() - JUST_NOW_MS))).limit(1)));

const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await params;
  const ask = askEventSchema.safeParse(await req.json().catch(() => null));
  if (!ask.success) throw new HttpError(400, ask.error.issues[0]?.message ?? "This question isn't complete.");
  const who = await askerId(req);
  await ownSession(id, who);
  // One that takes the place of another has its slot too: somebody who goes on talking hasn't asked twice. It's still paid for,
  // because it's another call.
  const payer = payerOf(req, who), now = Date.now();
  const [mayAsk, no] = await Promise.all([takesBack(id, ask.data.replaces).then((back) => back || takeAskSlot(id)), pay(payer, "question", 1, now)]);
  // Nobody pays for a question that isn't answered, or asking in a loop would use up what is there for everybody.
  if (!mayAsk && !no) await giveBack(payer, "question", 1, now);
  if (!mayAsk || no) {
    // Whoever writes that they're in danger isn't told that they've asked too much: they read where help is (lib/agents/help.ts).
    const help = helpFor(ask.data.question ?? "");
    if (help) return checkedStream<AskStreamEvent>(async (send) => { answerWithHelp(ask.data.nodeId, help, send); return { finished: Promise.resolve() }; });
  }
  if (!mayAsk) throw new HttpError(429, copy.error.tooMany);
  if (no) return notNow(no);
  return checkedStream<AskStreamEvent>(async (send) => {
    const { finished } = await startAsk(id, ask.data, send);
    // Nobody pays for an answer that never came because the model was away.
    return { finished: finished.then(({ away }) => (away ? giveBack(payer, "question", 1, now) : undefined)) };
  });
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/ask", handlePOST);
