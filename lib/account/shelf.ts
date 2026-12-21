// The catalog courses in each person's collection (docs/design/accounts.md, "Catalog courses").
import { and, eq, isNull } from "drizzle-orm";
import { db, first, shelf } from "../db";
import type { OwnerId } from "./owner";

/** Puts a catalog course in `who`'s collection (null: the install's own). Says whether it wasn't there yet. */
export async function shelve(courseId: string, who: OwnerId): Promise<boolean> {
  const there = await first(db.select({ id: shelf.id }).from(shelf)
    .where(and(eq(shelf.courseId, courseId), who ? eq(shelf.userId, who) : isNull(shelf.userId))).limit(1));
  if (!there) await db.insert(shelf).values({ userId: who, courseId, addedAt: Date.now() });
  return !there;
}
