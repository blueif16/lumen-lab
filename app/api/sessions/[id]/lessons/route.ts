import { askerId } from "@/lib/account";
import { currentLesson } from "@/lib/agents/lesson-store";
import { isThere, teach } from "@/lib/agents/teacher";
import { giveBack, notNow, pay, payerOf } from "@/lib/budget";
import { withLearner } from "@/lib/recall/current";
import { learnerNote } from "@/lib/recall/learner";
import { takeUp, toTakeUp } from "@/lib/recall/opening";
import { checkedStream, HttpError, ownSession, readyNode, respond } from "@/lib/sessions";
import { lessonRequestSchema, type LessonStreamEvent } from "@/lib/types";
import { timed } from "@/lib/timing";

/** Doesn't count towards the questions a minute: nobody asked for it. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const sessionId = (await params).id;
  const parsed = lessonRequestSchema.safeParse(await req.json().catch(() => null));
  // Read while it's checked whose session this is, so it costs no time. A lesson can be written without any of it.
  const without = <T>(none: T) => (e: unknown) => { console.error("what the student knows couldn't be read:", e); return none; };
  const knows = learnerNote(sessionId).catch(without(""));
  // A lesson that is there already may still have to hear what they got wrong on the slide before (lib/recall/opening.ts).
  const missed = parsed.data?.reason === "open"
    ? readyNode(sessionId, parsed.data.nodeId).then(async (node) => ({ node, what: await toTakeUp(node).catch(without(null)) }), () => null) : null;
  const who = await askerId(req);
  const session = await ownSession(sessionId, who);
  if (!parsed.success) throw new HttpError(400, "A lesson needs {nodeId, targets, reason}.");
  // Counted, and refused only far past the limits (lib/budget.ts): what has begun is finished.
  const payer = payerOf(req, who), now = Date.now();
  const [note, up, no] = await Promise.all([knows, missed, pay(payer, "lesson", 1, now)]);
  // What costs nothing they have all the same: the lesson that is there, or the one that is kept for the slide.
  if (no && !(await isThere(session.id, parsed.data))) return notNow(no);
  return checkedStream<LessonStreamEvent>(async (send) => {
    // A lesson that was there already, theirs or the slide's own, has cost nothing, so it isn't counted after all.
    const begin = async () => {
      const { finished } = await withLearner(note, () => teach(session.id, parsed.data, send, { mayCall: !no }));
      return { finished: finished.then((hasCost) => (hasCost || no ? undefined : giveBack(payer, "lesson", 1, now))) };
    };
    // The slide's own lesson was put there just now, and it is the same for everyone: what they got wrong before goes in front.
    const hear = async () => {
      const what = up && !no ? await toTakeUp(up.node).catch(without(null)) : null;
      if (!what) return;
      await takeUp(session, up!.node, parsed.data.targets, what);
      const lesson = await currentLesson(up!.node.id);
      if (lesson && lesson.version > what.lesson.version) send({ type: "lesson.ready", lesson });
    };
    if (!up?.what || no) return begin().then((run) => ({ finished: run.finished.then(hear).catch(without(undefined)) }));
    // The lesson as it is goes first: whoever is waiting for it here begins at once, and the new step is only for someone
    // who isn't here yet.
    send({ type: "lesson.started", lesson: up.what.lesson });
    return { finished: takeUp(session, up.node, parsed.data.targets, up.what).then(begin).then((run) => run.finished) };
  });
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/sessions/:id/lessons", handlePOST);
