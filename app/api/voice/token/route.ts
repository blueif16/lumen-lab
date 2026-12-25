import { z } from "zod";
import { askerId } from "@/lib/account";
import { tokenFrom } from "@/lib/account/cookie";
import { notNow, pay, payerOf } from "@/lib/budget";
import { takeTry } from "@/lib/db/shared";
import { courseOpenTo } from "@/lib/ingest/courses";
import { HttpError, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";
import { termsOf, voicePass } from "@/lib/voice";

const bodySchema = z.object({ courseId: z.string().max(60).nullable() });
/** A press of V takes one, and so does connecting again. */
const TICKETS_PER_MINUTE = 20;

/**
 * A ticket for the browser to be listened to, once, and where: `VoicePass`. Only for a browser that has our cookie already
 * (proxy.ts leaves this route out, so it doesn't make one here), and a few a minute for each person. Its first minute is
 * paid for here, the ones after it while it is used (lib/voice.ts).
 */
const handlePOST = (req: Request) => respond(async () => {
  if (!tokenFrom(req)) throw new HttpError(401, "This needs our cookie: open a page of ours first.");
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "This needs {courseId}.");
  const who = await askerId(req), payer = payerOf(req, who);
  // The course's words help the speech model, but only from a course the asker may open.
  const mayOpen = async (id: string | null) => (id && await courseOpenTo(id, who) ? id : null);
  const [free, courseId] = await Promise.all([takeTry(`listen:${who}`, TICKETS_PER_MINUTE, 60_000), mayOpen(body.data.courseId)]);
  if (!free) throw new HttpError(429, "Too many connections for listening in one minute.");
  const [no] = await Promise.all([pay(payer, "listening"), termsOf(courseId)]);
  if (no) return notNow(no);
  try {
    return await voicePass(req, payer, courseId);
  } catch (e) {
    console.error("voice:", e instanceof Error ? e.message : e);
    throw new HttpError(503, "Listening isn't available right now.");
  }
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/voice/token", handlePOST);
