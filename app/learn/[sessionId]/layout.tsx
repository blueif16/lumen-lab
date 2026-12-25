import type { ReactNode } from "react";
import { Doubt } from "@/components/check/Doubt";

/** The lesson, and in its free corner the one place to say that something in it is wrong. */
export default async function LearnLayout({ children, params }: { children: ReactNode; params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return <>{children}<Doubt key={sessionId} sessionId={sessionId} /></>;
}
