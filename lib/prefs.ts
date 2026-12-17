// The student's switches: teaching on or off, and the formats they don't want. Also how their companion looks, and how they
// want to be taught in their own words. One set for this computer, because there are no accounts.
import { eq } from "drizzle-orm";
import { db, prefs } from "./db";
import { DEFAULT_PREFS, FORMATS, mascotLookSchema, prefsSchema, type Prefs } from "./types";

const ROW = 1;

/** A format or a look that was taken out since then is left out: the page sends its prefs back, and they have to pass the check. */
export function getPrefs(): Prefs {
  const row = db.select().from(prefs).where(eq(prefs.id, ROW)).get();
  if (!row) return DEFAULT_PREFS;
  const look = mascotLookSchema.safeParse(row.look).data;
  return { teaching: row.teaching, off: FORMATS.filter((f) => row.off.includes(f)), ...(look && { look }), ...(row.wishes && { wishes: row.wishes }) };
}

/** Without `wishes`, they stay as they are: a page that only flips a switch must not lose what was remembered. "" clears them. */
export function savePrefs({ teaching, off, look, wishes = getPrefs().wishes }: Prefs): Prefs {
  const set = { teaching, off, look: look ?? null, wishes: wishes?.trim() || null };
  db.insert(prefs).values({ id: ROW, ...set }).onConflictDoUpdate({ target: prefs.id, set }).run();
  return getPrefs();
}

// COPY: how a line begins that the companion added to what the student wrote.
const REMEMBERED = "Remembered: ";
const MAX_WISHES = prefsSchema.shape.wishes.unwrap().maxLength!;
const remembered = (text: string) => REMEMBERED + text.replace(/\s+/g, " ").trim();

/** Adds a line. When there's no room, the oldest remembered ones go, and never a line the student wrote. */
export function remember(text: string) {
  const prefs = getPrefs(), line = remembered(text);
  const lines = [...(prefs.wishes?.split("\n") ?? []).filter((l) => l !== line), line];
  while (lines.join("\n").length > MAX_WISHES) {
    const oldest = lines.findIndex((l) => l.startsWith(REMEMBERED));
    lines.splice(oldest, 1);
    if (oldest === lines.length) return; // that was the new one: there's no room beside the student's own words
  }
  savePrefs({ ...prefs, wishes: lines.join("\n") });
}

export function unremember(text: string) {
  const prefs = getPrefs(), line = remembered(text);
  const lines = prefs.wishes?.split("\n") ?? [];
  if (lines.includes(line)) savePrefs({ ...prefs, wishes: lines.filter((l) => l !== line).join("\n") });
}
