import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { askerId } from "@/lib/account";
import { db, nodes } from "@/lib/db";
import { getNode, HttpError, ownSession, respond } from "@/lib/sessions";
import { timed } from "@/lib/timing";

const body = z.object({ ms: z.number().int().min(0).max(600_000) });

/** The first time counts. Another tab, or the same slide made again, changes nothing. */
const handlePOST = (req: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "This needs {ms}.");
  const { id, sessionId } = await getNode((await params).id);
  await ownSession(sessionId, await askerId(req));
  await db.update(nodes).set({ shownMs: parsed.data.ms }).where(and(eq(nodes.id, id), isNull(nodes.shownMs)));
  return { ok: true };
});

// Where its time goes, in a Server-Timing header and the log (lib/timing.ts).
export const POST = timed("POST /api/nodes/:id/shown", handlePOST);
