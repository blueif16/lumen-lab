import { z } from "zod";
import { askerId } from "@/lib/account";
import { courseOpenTo } from "@/lib/ingest/courses";
import { latestPack } from "@/lib/ingest/pack";
import { eventStream, HttpError, respond } from "@/lib/sessions";
import type { VoiceEvent } from "@/lib/types";
import { listen } from "@/lib/voice";

const bodySchema = z.object({ courseId: z.string().max(60).nullable() });

/** Starts listening. The words come back on this response until the student stops. */
export const POST = (req: Request) => respond(async () => {
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "This needs {courseId}.");
  const { courseId } = body.data;
  // The course's words help the speech model, but only from a course the asker may open.
  const pack = courseId && (await courseOpenTo(courseId, await askerId(req))) ? await latestPack(courseId) : null;
  const terms = [...new Set(pack?.json.records.flatMap((r) => r.digest.concepts) ?? [])];
  return eventStream<VoiceEvent>((send) => listen({ terms, signal: req.signal, send }));
});
