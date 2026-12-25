import { askerId } from "@/lib/account";
import { notNow, pay, payerOf } from "@/lib/budget";
import { stepIn } from "@/lib/agents/lesson-store";
import { eventStream, getNode, HttpError, ownSession, respond } from "@/lib/sessions";
import { isOwnLine } from "@/lib/own-lines";
import { languageOf, speak } from "@/lib/speech";
import { speechRequestSchema, type LessonStep, type SpeechRequest, type SpeechStreamEvent } from "@/lib/types";
import { timed } from "@/lib/timing";

/** The words of one line, as the server has them. Nobody can have any other words spoken with our key. */
function textOf(step: LessonStep, part: Extract<SpeechRequest, { part: unknown }>["part"]): string | null {
  if (part === "say") return step.say;
  if (typeof part === "number") return step.act?.type === "choose" ? step.act.options[part]?.reply ?? null : null;
  return step.check?.[part] ?? null;
}

/** His voice for one line of a lesson or an answer, in the voice the student chose, sent while it is recorded, with the time of each word. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const who = await askerId(req);
  const { id } = await ownSession((await params).id, who);
  const parsed = speechRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "A line needs {lessonId, stepId, part}.");
  if ("own" in parsed.data) {
    const { own, voice } = parsed.data;
    if (!isOwnLine(own)) throw new HttpError(404, "This isn't a line of his.");
    // Not counted: he often says it because they've used up their day, and it's recorded only once.
    return eventStream<SpeechStreamEvent>((send) => speak(own, languageOf(own, null), send, voice));
  }
  const { lessonId, stepId, part, voice } = parsed.data;
  const found = await stepIn(id, lessonId, stepId);
  const text = found && textOf(found.step, part);
  if (!found || !text) throw new HttpError(404, "This step isn't part of this study session.");
  const [node, no] = await Promise.all([getNode(found.nodeId), pay(payerOf(req, who), "voice", text.length / 100)]);
  if (no) return notNow(no); // the page goes on in words, at reading pace
  const slideLang = node.html.match(/<section\b[^>]*\slang=["']?([\w-]+)/i)?.[1] ?? null;
  return eventStream<SpeechStreamEvent>((send) => speak(text, languageOf(text, slideLang), send, voice));
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/speech", handlePOST);
