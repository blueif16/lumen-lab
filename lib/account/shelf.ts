// The catalog courses in each person's collection (docs/design/accounts.md, "Catalog courses").
import { and, eq, isNull } from "drizzle-orm";
import { db, shelf } from "../db";
import type { OwnerId } from "./owner";

/** Puts a catalog course in `who`'s collection (null: the install's own). Says whether it wasn't there yet. */
export function shelve(courseId: string, who: OwnerId): boolean {
  const there = db.select({ id: shelf.id }).from(shelf)
    .where(and(eq(shelf.courseId, courseId), who ? eq(shelf.userId, who) : isNull(shelf.userId))).get();
  if (!there) db.insert(shelf).values({ userId: who, courseId, addedAt: Date.now() }).run();
  return !there;
}
