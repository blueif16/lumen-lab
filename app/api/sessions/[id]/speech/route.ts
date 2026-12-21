import { askerId } from "@/lib/account";
import { stepIn } from "@/lib/agents/lesson-store";
import { getNode, HttpError, ownSession, respond } from "@/lib/sessions";
import { languageOf, speak } from "@/lib/speech";
import { speechRequestSchema, type LessonStep, type SpeechRequest } from "@/lib/types";
import { timed } from "@/lib/timing";

/** The words of one line, as the server has them. Nobody can have any other words spoken with our key. */
function textOf(step: LessonStep, part: SpeechRequest["part"]): string | null {
  if (part === "say") return step.say;
  if (typeof part === "number") return step.act?.type === "choose" ? step.act.options[part]?.reply ?? null : null;
  return step.check?.[part] ?? null;
}

/** His voice for one line of a lesson or an answer, in the voice the student chose, with the time of each word. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { id } = await ownSession((await params).id, await askerId(req));
  const parsed = speechRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A line needs {lessonId, stepId, part}.");
  const { lessonId, stepId, part, voice } = parsed.data;
  const found = await stepIn(id, lessonId, stepId);
  const text = found && textOf(found.step, part);
  if (!found || !text) throw new HttpError(404, "This step isn't part of this study session.");
  const slideLang = (await getNode(found.nodeId)).html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;
  try {
    return await speak(text, languageOf(text, slideLang), voice);
  } catch (e) {
    console.error("speech:", e instanceof Error ? e.message : e);
    throw new HttpError(502, "His voice couldn't be made just now.");
  }
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/speech", handlePOST);
