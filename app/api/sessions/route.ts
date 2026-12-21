import { z } from "zod";
import { askerId } from "@/lib/account";
import { createSession, HttpError, listSessions, respond } from "@/lib/sessions";

const body = z.object({ courseId: z.string().min(1) });

export const POST = (req: Request) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "Say which course to study: {courseId}.");
  return createSession(parsed.data.courseId, await askerId(req));
});

export const GET = (req: Request) => respond(async () => {
  const courseId = new URL(req.url).searchParams.get("courseId");
  if (!courseId) throw new HttpError(400, "Say which course: ?courseId=");
  return listSessions(courseId, await askerId(req));
});
