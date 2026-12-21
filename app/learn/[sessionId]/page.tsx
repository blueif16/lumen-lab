import { notFound } from "next/navigation";
import { Deck } from "@/components/deck/Deck";
import { viewerId } from "@/lib/account";
import { HttpError, ownSession } from "@/lib/sessions";

export default async function LearnPage({ params }: { params: Promise<{ sessionId: string }> }) {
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
