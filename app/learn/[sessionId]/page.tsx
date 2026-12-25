import { notFound } from "next/navigation";
import { Deck } from "@/components/deck/Deck";
import { Opened } from "@/components/deck/opened";
import { viewerId } from "@/lib/account";
import { HttpError, ownSession } from "@/lib/sessions";
import { timedPage } from "@/lib/timing";
import { openUnit } from "./unit";

/** ?unit=2: they pressed "Study unit 2", so the session takes in that unit's slides and opens there (./unit.ts). */
export default async function LearnPage({ params, searchParams }: PageProps<"/learn/[sessionId]">) {
  await timedPage("/learn/:sessionId"); // where its time goes, in the log (lib/timing.ts)
  const { sessionId } = await params;
  const unit = Number((await searchParams).unit);
  const session = await ownSession(sessionId, await viewerId()).catch((e: unknown) => {
    // Someone else's study session is a 404, as if it didn't exist.
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  });
  // Not being able to find the unit's place is no reason to keep them from the lesson.
  const at = Number.isInteger(unit) && unit > 0
    ? await openUnit(session, unit).catch((e: unknown) => { console.error(`[learn] unit ${unit} of ${session.courseId} couldn't be opened:`, e); return null; }) : null;
  return <Opened key={sessionId} sessionId={sessionId} at={at}><Deck sessionId={sessionId} /></Opened>;
}
