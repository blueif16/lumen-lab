// The student's switches: teaching on or off, and the formats they don't want. Also how their companion looks, how they like
// to learn (lib/learning.ts), and how they want to be taught in their own words, with what he remembered about them. One set
// for each person (docs/design/accounts.md, docs/design/prefs.md).
//
// `owner` is the person's id. null is the install's own set from before accounts, which is also what everyone has until the
// first account signs up and takes it; scripts and tests use it too.
import { asc, eq, isNull } from "drizzle-orm";
import { hasAccountsSync, type OwnerId } from "./account/owner";
import { courses, db, first, prefs, sessions } from "./db";
import { learningBlock, readLearning } from "./learning";
import { DEFAULT_PREFS, FORMATS, mascotLookSchema, prefsSchema, type Prefs } from "./types";

type Row = typeof prefs.$inferSelect;

// Reading and writing a person's set is synchronous underneath, with an async face for everyone else: transactions call it
// too (forgetting a question unremembers its lines, lib/orchestrator.ts; signing in moves the set, lib/account/people.ts),
// and better-sqlite3's transactions can't wait. The Postgres swap gives these the transaction instead.
const ownRow = (owner: string) => db.select().from(prefs).where(eq(prefs.ownerId, owner)).get();
const installRow = () => db.select().from(prefs).where(isNull(prefs.ownerId)).orderBy(asc(prefs.id)).get();

/** Their own; before anyone has signed up, the install's own when they have none, as it was before accounts. */
const rowOf = (owner: OwnerId): Row | undefined => (owner ? ownRow(owner) ?? (hasAccountsSync() ? undefined : installRow()) : installRow());

/** A format or a look that was taken out since then is left out: the page sends its prefs back, and they have to pass the check. */
function read(row: Row | undefined): Prefs {
  if (!row) return DEFAULT_PREFS;
  const look = mascotLookSchema.safeParse(row.look).data;
  return {
    teaching: row.teaching, off: FORMATS.filter((f) => row.off.includes(f)), ...(look && { look }),
    ...(row.learning !== null && { learning: readLearning(row.learning) }), ...(row.wishes && { wishes: row.wishes }),
  };
}

export const getPrefsSync = (owner: OwnerId = null): Prefs => read(rowOf(owner));
export const getPrefs = async (owner: OwnerId = null): Promise<Prefs> => getPrefsSync(owner);

/** What he reads about how this person likes to learn, at the start of every prompt in their study sessions. */
export const learningOf = async (owner: OwnerId): Promise<string> => learningBlock(await getPrefs(owner));
export const learningOfSync = (owner: OwnerId): string => learningBlock(getPrefsSync(owner));

/**
 * The same for the prompts that make a course's own slides and plan: its owner's, when the course is theirs alone. A course
 * from the library, or one of the install's own, is the same for everyone, so nobody's settings shape it.
 */
export async function courseLearning(courseId: string): Promise<string> {
  const course = await first(db.select({ ownerId: courses.ownerId, catalog: courses.catalog }).from(courses).where(eq(courses.id, courseId)).limit(1));
  return course?.ownerId && !course.catalog ? learningBlock(await getPrefs(course.ownerId), "course") : "";
}

const sessionOwner = (sessionId: string) => db.select({ owner: sessions.ownerId }).from(sessions).where(eq(sessions.id, sessionId)).limit(1);
/** Whose settings count in a study session: its owner's. */
export const ownerOfSession = async (sessionId: string): Promise<OwnerId> => (await first(sessionOwner(sessionId)))?.owner ?? null;
/** The same, inside a transaction. */
export const ownerOfSessionSync = (sessionId: string): OwnerId => sessionOwner(sessionId).get()?.owner ?? null;

/**
 * Without `wishes`, they stay as they are: a page that only flips a switch must not lose what was remembered. "" clears them.
 * Without `learning`, it stays as it is too.
 */
function savePrefsSync(next: Prefs, owner: OwnerId = null): Prefs {
  const before = getPrefsSync(owner);
  const { teaching, off, look, wishes = before.wishes, learning = before.learning } = next;
  const set = { teaching, off, look: look ?? null, wishes: wishes?.trim() || null, learning: learning ? readLearning(learning) : null };
  const row = rowOf(owner);
  if (row) db.update(prefs).set(set).where(eq(prefs.id, row.id)).run();
  else db.insert(prefs).values({ ...set, ownerId: owner }).run();
  return getPrefsSync(owner);
}
export const savePrefs = async (next: Prefs, owner: OwnerId = null): Promise<Prefs> => savePrefsSync(next, owner);

// COPY: how a line begins that the companion added to what the student wrote.
const REMEMBERED = "Remembered: ";
const MAX_WISHES = prefsSchema.shape.wishes.unwrap().maxLength!;
const remembered = (text: string) => REMEMBERED + text.replace(/\s+/g, " ").trim();

/** Adds lines at the end. When there's no room, the oldest remembered ones go, and never a line the student wrote. */
function withLines(wishes: string | undefined, added: string[]): string {
  let lines = wishes?.split("\n") ?? [];
  for (const line of added) {
    const next = [...lines.filter((l) => l !== line), line];
    while (next.join("\n").length > MAX_WISHES) {
      const oldest = next.findIndex((l) => l.startsWith(REMEMBERED));
      next.splice(oldest, 1);
      if (oldest === next.length || oldest < 0) break; // that was the new one: there's no room beside the student's own words
    }
    if (next.includes(line) && next.join("\n").length <= MAX_WISHES) lines = next;
  }
  return lines.join("\n");
}

/** Adds a line. When there's no room, the oldest remembered ones go, and never a line the student wrote. */
export function rememberSync(text: string, owner: OwnerId = null) {
  const prefs = getPrefsSync(owner), wishes = withLines(prefs.wishes, [remembered(text)]);
  if (wishes !== (prefs.wishes ?? "")) savePrefsSync({ ...prefs, wishes }, owner);
}
export const remember = async (text: string, owner: OwnerId = null) => rememberSync(text, owner);

/** Takes a remembered line out again. Synchronous, for forgetting a question inside its transaction (lib/orchestrator.ts). */
export function unrememberSync(text: string, owner: OwnerId = null) {
  const prefs = getPrefsSync(owner), line = remembered(text);
  const lines = prefs.wishes?.split("\n") ?? [];
  if (lines.includes(line)) savePrefsSync({ ...prefs, wishes: lines.filter((l) => l !== line).join("\n") }, owner);
}
export const unremember = async (text: string, owner: OwnerId = null) => unrememberSync(text, owner);

/**
 * When a guest signs in, or the first account takes the install's own settings. If `to` has none, `from`'s become theirs.
 * If both have some, `to`'s switches and look stay, and the lines of `from`'s wishes that `to` doesn't have are added where
 * there's room. How `to` likes to learn stays too, and is `from`'s if `to` never set it. Says what happened.
 */
export function movePrefs(from: OwnerId, to: string): "none" | "moved" | "merged" {
  const source = from ? ownRow(from) : installRow();
  if (!source) return "none";
  const target = ownRow(to);
  if (!target) {
    db.update(prefs).set({ ownerId: to }).where(eq(prefs.id, source.id)).run();
    return "moved";
  }
  const have = new Set(target.wishes?.split("\n") ?? []);
  const wishes = withLines(target.wishes ?? undefined, (source.wishes?.split("\n") ?? []).filter((l) => l.trim() && !have.has(l)));
  db.update(prefs).set({ wishes: wishes.trim() || null, learning: target.learning ?? source.learning }).where(eq(prefs.id, target.id)).run();
  db.delete(prefs).where(eq(prefs.id, source.id)).run();
  return "merged";
}
