import { and, asc, eq, gt, gte, inArray, isNotNull, notExists } from "drizzle-orm";
import { askerId } from "@/lib/account";
import { looksOn } from "@/lib/agents/checks-store";
import { checks, db, nodes } from "@/lib/db";
import { ownSession, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

/** A slide he made in this session that was wrong and isn't any more. */
export interface Correction { id: number; nodeId: string; label: string; title: string; /** What is so, for the student. "" when there's nothing to add. */ what: string; taken: boolean }
export interface Corrections {
  /** The last one of each slide, oldest first. */
  list: Correction[];
  /** A slide he has just made is still being looked at, or one they reported is being corrected, so it's worth asking again. */
  looking: boolean;
}

/** A look with its corrections takes about 6 s. One that isn't over after this was cut off. */
const LOOK_MS = 90_000;

/** Every slide of this session that was corrected. The page asks when it opens and after it has got a slide he made. */
const handleGET = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async (): Promise<Corrections> => {
  const id = (await params).id;
  await ownSession(id, await askerId(req));
  const looked = db.select({ id: checks.id }).from(checks).where(and(eq(checks.nodeId, nodes.id), eq(checks.kind, "slide"), gte(checks.createdAt, nodes.updatedAt)));
  const [rows, made, reported] = await Promise.all([
    db.select({ id: checks.id, nodeId: nodes.id, label: nodes.label, title: nodes.title, status: nodes.status, what: checks.reply, outcome: checks.outcome })
      .from(checks).innerJoin(nodes, eq(nodes.id, checks.nodeId))
      .where(and(eq(checks.sessionId, id), eq(checks.kind, "slide"), inArray(checks.outcome, ["fixed", "redrawn", "plain", "left_out"]))).orderBy(asc(checks.id)),
    looksOn() ? db.select({ id: nodes.id }).from(nodes).where(and(
      eq(nodes.sessionId, id), eq(nodes.kind, "branch"), eq(nodes.status, "ready"), eq(nodes.fallback, false), isNotNull(nodes.eventId),
      gt(nodes.updatedAt, Date.now() - LOOK_MS), notExists(looked),
    )).limit(1) : [],
    // He said it was wrong, and it's still the slide he said that about.
    db.select({ id: checks.id }).from(checks).innerJoin(nodes, eq(nodes.id, checks.nodeId)).where(and(
      eq(checks.sessionId, id), eq(checks.kind, "report"), eq(checks.verdict, "wrong"), gt(checks.createdAt, Date.now() - LOOK_MS),
      eq(checks.before, nodes.html), eq(nodes.status, "ready"),
    )).limit(1),
  ]);
  const last = new Map(rows.map((r) => [r.nodeId, r]));
  return {
    looking: made.length + reported.length > 0,
    // One that was taken away and made again since is another slide.
    list: [...last.values()].filter((r) => r.status === (r.outcome === "left_out" ? "failed" : "ready"))
      .map(({ outcome, what, status, ...r }) => { void status; return { ...r, what: what ?? "", taken: outcome === "left_out" }; }).sort((a, b) => a.id - b.id),
  };
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const GET = timed("GET /api/sessions/:id/corrections", handleGET);
