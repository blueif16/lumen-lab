import { z } from "zod";
import { askerId } from "@/lib/account";
import { courseOpenTo } from "@/lib/ingest/courses";
import { latestPack } from "@/lib/ingest/pack";
import { HttpError, respond } from "@/lib/sessions";
import { takePass, voicePass } from "@/lib/voice";

const bodySchema = z.object({ courseId: z.string().max(60).nullable() });

/**
 * A pass for the browser to listen at Deepgram itself, once: `VoicePass`. Only for a browser that has our cookie already
 * (proxy.ts leaves this route out, so it doesn't make one here), and a few a minute for each person.
 */
export const POST = (req: Request) => respond(async () => {
  const who = await askerId(req);
  if (!who) throw new HttpError(401, "This needs our cookie: open a page of ours first.");
  if (!takePass(who)) throw new HttpError(429, "Too many connections for listening in one minute.");
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "This needs {courseId}.");
  const { courseId } = body.data;
  // The course's words help the speech model, but only from a course the asker may open.
  const pack = courseId && await courseOpenTo(courseId, who) ? await latestPack(courseId) : null;
  const terms = [...new Set(pack?.json.records.flatMap((r) => r.digest.concepts) ?? [])];
  try {
    return await voicePass(terms);
  } catch (e) {
    console.error("voice:", e instanceof Error ? e.message : e);
    throw new HttpError(503, "Listening isn't available right now.");
  }
});
