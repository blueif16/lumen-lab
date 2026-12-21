// The catalog courses in each person's collection (docs/design/accounts.md, "Catalog courses").
import { db, shelf } from "../db";
import type { OwnerId } from "./owner";

/** Puts a catalog course in `who`'s collection (null: the install's own). Says whether it wasn't there yet. */
export async function shelve(courseId: string, who: OwnerId): Promise<boolean> {
  // A course is in a collection once (shelf_once), so two requests at once add it once.
  const added = await db.insert(shelf).values({ userId: who, courseId, addedAt: Date.now() }).onConflictDoNothing().returning({ id: shelf.id });
  return added.length === 1;
}
