import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { askerId } from "@/lib/account";
import { keepReport, recheck, reportWithHelp } from "@/lib/agents/report";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { helpFor } from "@/lib/danger";
import { db, first, nodes } from "@/lib/db";
import { takeTry } from "@/lib/db/shared";
import { modelAway } from "@/lib/service";
import { HttpError, ownSession, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** `slide`: the label of the slide in front of them ("4.a"), as the page shows it. */
const body = z.object({ slide: z.string().trim().min(1).max(60), said: z.string().trim().max(1200).default("") });

/** Notes kept for nothing, when they've used up what they may ask. */
const KEPT_A_MINUTE = 5;

/** "I think this is wrong": he works the slide out again and says what came of it (lib/agents/report.ts). Costs what a question costs. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "This needs {slide, said}: a slide's label, and up to 1200 characters.");
  const { slide, said } = parsed.data;
  const who = await askerId(req);
  const session = await ownSession((await params).id, who);
  const node = await first(db.select().from(nodes).where(and(eq(nodes.sessionId, session.id), eq(nodes.label, slide), eq(nodes.status, "ready"))).limit(1));
  if (!node) throw new HttpError(404, "This slide isn't there any more, or it's still being made."); // COPY:
  const payer = payerOf(req, who), now = Date.now();
  const no = await pay(payer, "question", 1, now);
  // Whoever writes that they're in danger reads where help is when he can't look into it, and what they wrote isn't kept.
  const help = helpFor(said);
  if (help && (no || (await modelAway()))) {
    if (!no) await giveBack(payer, "question", 1, now);
    return reportWithHelp(help);
  }
  if (!no) return recheck(session, node, said);
  // What they noticed counts also on a day when he can't look into it.
  return await takeTry(`report:${session.id}`, KEPT_A_MINUTE, 60_000) ? keepReport(session, node, said, no.error) : notNow(no);
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/reports", handlePOST);
