import { notFound } from "next/navigation";
import { Deck } from "@/components/deck/Deck";
import { Opened } from "@/components/deck/opened";
import { viewerId } from "@/lib/account";
import { HttpError, ownSession } from "@/lib/sessions";
import { timedPage } from "@/lib/timing";
import { openSlide, openUnit } from "./unit";

/** ?unit=2: they pressed "Study unit 2", so the session takes in that unit's slides and opens there. ?slide=sl_x: they pressed that slide (./unit.ts). */
export default async function LearnPage({ params, searchParams }: PageProps<"/learn/[sessionId]">) {
  await timedPage("/learn/:sessionId"); // where its time goes, in the log (lib/timing.ts)
  const { sessionId } = await params;
  const { unit: n, slide } = await searchParams;
  const unit = Number(n);
  const session = await ownSession(sessionId, await viewerId()).catch((e: unknown) => {
    // Someone else's study session is a 404, as if it didn't exist.
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  // Not being able to find the place is no reason to keep them from the lesson.
  const opens = typeof slide === "string" ? openSlide(session, slide) : Number.isInteger(unit) && unit > 0 ? openUnit(session, unit) : null;
  const at = opens && await opens.catch((e: unknown) => { console.error(`[learn] ${slide ?? `unit ${unit}`} of ${session.courseId} couldn't be opened:`, e); return null; });
  return <Opened key={sessionId} at={at}><Deck sessionId={sessionId} /></Opened>;
}
