// The pictures of slides a student marked (lib/picture.ts) are files named by a random id, and only a question that was really
// asked names one. So that one they marked and then left alone can be found when their session is deleted (./erase.ts), its name
// is written down with the session in `leases`, whose keys go by the ids in them.
import { and, inArray, like, sql } from "drizzle-orm";
import { db, leases } from "../db";
import { takeLease } from "../db/shared";

const YEARS_MS = 10 * 365 * 24 * 3600_000;

export const noteMarked = async (sessionId: string, picture: string): Promise<void> => {
  await takeLease(`marked:${sessionId}:${picture}`, YEARS_MS, "kept")
    .catch((e: unknown) => console.error(`[pictures] ${picture} couldn't be noted with its session:`, (e as Error).message));
};

export async function markedIn(sessionIds: string[]): Promise<string[]> {
  if (!sessionIds.length) return [];
  const rows = await db.select({ key: leases.key }).from(leases).where(and(like(leases.key, "marked:%"), inArray(sql`split_part(${leases.key}, ':', 2)`, sessionIds)));
  return rows.map((r) => r.key.split(":")[2]);
}
