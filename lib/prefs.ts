// The student's switches: teaching on or off, and the formats they don't want. Also how their companion looks, and how they
// want to be taught in their own words. One set for
// this computer, because there are no accounts.
import { eq } from "drizzle-orm";
import { db, prefs } from "./db";
import { DEFAULT_PREFS, FORMATS, mascotLookSchema, type Prefs } from "./types";

const ROW = 1;

/** A format or a look that was taken out since then is left out: the page sends its prefs back, and they have to pass the check. */
export function getPrefs(): Prefs {
  const row = db.select().from(prefs).where(eq(prefs.id, ROW)).get();
  if (!row) return DEFAULT_PREFS;
  const look = mascotLookSchema.safeParse(row.look).data;
  return { teaching: row.teaching, off: FORMATS.filter((f) => row.off.includes(f)), ...(look && { look }), ...(row.wishes && { wishes: row.wishes }) };
}

export function savePrefs({ teaching, off, look, wishes }: Prefs): Prefs {
  const set = { teaching, off, look: look ?? null, wishes: wishes?.trim() || null };
  db.insert(prefs).values({ id: ROW, ...set }).onConflictDoUpdate({ target: prefs.id, set }).run();
  return getPrefs();
}
