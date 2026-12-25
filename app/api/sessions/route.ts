import { z } from "zod";
import { askerId } from "@/lib/account";
import { notNow, pay, payerOf } from "@/lib/budget";
import { createSession, HttpError, listSessions, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

const body = z.object({ courseId: z.string().min(1) });

const handlePOST = (req: Request) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Say which course to study: {courseId}.");
  const who = await askerId(req);
  // Only while there's room for a whole lesson: one that has begun is always finished.
  const no = await pay(payerOf(req, who), "session");
  return no ? notNow(no) : createSession(parsed.data.courseId, who);
});

const handleGET = (req: Request) => respond(async () => {
  const courseId = new URL(req.url).searchParams.get("courseId");
  if (!courseId) throw new HttpError(400, "Say which course: ?courseId=");
  return listSessions(courseId, await askerId(req));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions", handlePOST);
export const GET = timed("GET /api/sessions", handleGET);
