import { z } from "zod";
import { latestPack } from "@/lib/ingest/pack";
import { eventStream, HttpError, respond } from "@/lib/sessions";
import type { VoiceEvent } from "@/lib/types";
import { listen } from "@/lib/voice";

const bodySchema = z.object({ courseId: z.string().max(60).nullable() });

/** Starts listening. The words come back on this response until the student stops. */
export const POST = (req: Request) => respond(async () => {
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "This needs {courseId}.");
  const pack = body.data.courseId ? latestPack(body.data.courseId) : null;
  const terms = [...new Set(pack?.json.records.flatMap((r) => r.digest.concepts) ?? [])];
  return eventStream<VoiceEvent>((send) => listen({ terms, signal: req.signal, send }));
});
