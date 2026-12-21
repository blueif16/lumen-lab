import { notFound } from "next/navigation";
import { Deck } from "@/components/deck/Deck";
import { viewerId } from "@/lib/account";
import { HttpError, ownSession } from "@/lib/sessions";
import { timedPage } from "@/lib/timing";

export default async function LearnPage({ params }: { params: Promise<{ sessionId: string }> }) {
  await timedPage("/learn/:sessionId"); // where its time goes, in the log (lib/timing.ts)
  const { sessionId } = await params;
  // Someone else's study session is a 404, as if it didn't exist.
  try {
    await ownSession(sessionId, await viewerId());
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) notFound();
    throw e;
  }
  return <Deck key={sessionId} sessionId={sessionId} />;
}
