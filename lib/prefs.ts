// The student's switches: teaching on or off, and the formats they don't want. One set for this computer, because there are
// no accounts.
import { eq } from "drizzle-orm";
import { db, prefs } from "./db";
import { DEFAULT_PREFS, FORMATS, type Prefs } from "./types";

const ROW = 1;

export function getPrefs(): Prefs {
  const row = db.select().from(prefs).where(eq(prefs.id, ROW)).get();
  if (!row) return DEFAULT_PREFS;
  // A format that was renamed or taken out since then would fail the check when the page sends its prefs back.
  return { teaching: row.teaching, off: FORMATS.filter((f) => row.off.includes(f)) };
}

export function savePrefs({ teaching, off }: Prefs): Prefs {
  const set = { teaching, off: FORMATS.filter((f) => off.includes(f)) };
  db.insert(prefs).values({ id: ROW, ...set }).onConflictDoUpdate({ target: prefs.id, set }).run();
  return getPrefs();
}
