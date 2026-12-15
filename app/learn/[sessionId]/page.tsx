import { Deck } from "@/components/deck/Deck";

export default async function LearnPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return <Deck key={sessionId} sessionId={sessionId} />;
}
