import { and, asc, eq, inArray } from "drizzle-orm";
import { askerId } from "@/lib/account";
import { checks, db, nodes } from "@/lib/db";
import { HttpError, ownSession, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** A slide he made in this session that was wrong and isn't any more. */
export interface Correction { id: number; nodeId: string; label: string; title: string; /** What is so, for the student. "" when there's nothing to add. */ what: string; taken: boolean }
export interface Corrections { list: Correction[] }

/** ?node=<id>: every time this slide was corrected, oldest first. The page asks after it has shown a slide he made. */
const handleGET = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async (): Promise<Corrections> => {
  const id = (await params).id;
  await ownSession(id, await askerId(req));
  const nodeId = new URL(req.url).searchParams.get("node");
  if (!nodeId) throw new HttpError(400, "This needs ?node=, a slide of this session.");
  const rows = await db.select({ id: checks.id, nodeId: nodes.id, label: nodes.label, title: nodes.title, what: checks.reply, outcome: checks.outcome })
    .from(checks).innerJoin(nodes, eq(nodes.id, checks.nodeId))
    .where(and(eq(checks.sessionId, id), eq(checks.nodeId, nodeId), eq(checks.kind, "slide"), inArray(checks.outcome, ["fixed", "redrawn", "plain", "left_out"]))).orderBy(asc(checks.id));
  return { list: rows.map(({ outcome, what, ...r }) => ({ ...r, what: what ?? "", taken: outcome === "left_out" })) };
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/sessions/:id/corrections", handleGET);
