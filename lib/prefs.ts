// The student's switches: teaching on or off, and the formats they don't want. Also how their companion looks, how they like
// to learn (lib/learning.ts), and how they want to be taught in their own words, with what he remembered about them. One set
// for each person (docs/design/accounts.md, docs/design/prefs.md).
//
// `owner` is the person's id. null is the install's own set from before accounts, which is also what everyone has until the
// first account signs up and takes it; scripts and tests use it too.
import { asc, eq, isNull } from "drizzle-orm";
import { hasAccounts, type OwnerId } from "./account/owner";
import { courses, db, first, prefs, sessions, type Executor } from "./db";
import { locked } from "./db/shared";
import { DEFAULT_LEARNING, learningBlock, readLearning } from "./learning";
import { DEFAULT_PREFS, FORMATS, mascotLookSchema, prefsSchema, type Prefs } from "./types";

type Row = typeof prefs.$inferSelect;

// A transaction (signing in moves the set, lib/account/people.ts; forgetting a question unremembers its lines,
// lib/orchestrator.ts) passes itself as `ex`, so what is read and written here is part of it.
const ownRow = (owner: string, ex: Executor) => first(ex.select().from(prefs).where(eq(prefs.ownerId, owner)).limit(1));
const installRow = (ex: Executor) => first(ex.select().from(prefs).where(isNull(prefs.ownerId)).orderBy(asc(prefs.id)).limit(1));

/** Their own; before anyone has signed up, the install's own when they have none, as it was before accounts. */
async function rowOf(owner: OwnerId, ex: Executor): Promise<Row | undefined> {
  if (!owner) return installRow(ex);
  return (await ownRow(owner, ex)) ?? ((await hasAccounts(ex)) ? undefined : installRow(ex));
}

/** A format or a look that was taken out since then is left out: the page sends its prefs back, and they have to pass the check. */
function read(row: Row | undefined): Prefs {
  if (!row) return DEFAULT_PREFS;
  const look = mascotLookSchema.safeParse(row.look).data;
  return {
    teaching: row.teaching, off: FORMATS.filter((f) => row.off.includes(f)), ...(look && { look }),
    ...(row.learning !== null && { learning: readLearning(row.learning) }), ...(row.wishes && { wishes: row.wishes }),
  };
}

export const getPrefs = async (owner: OwnerId = null, ex: Executor = db): Promise<Prefs> => read(await rowOf(owner, ex));

/** What he reads about how this person likes to learn, at the start of every prompt in their study sessions. */
export const learningOf = async (owner: OwnerId): Promise<string> => learningBlock(await getPrefs(owner));

/**
 * The same for the prompts that make a course's own slides and plan: its owner's, when the course is theirs alone. A course
 * from the library, or one of the install's own, is the same for everyone, so nobody's settings shape it.
 */
export async function courseLearning(courseId: string): Promise<string> {
  const course = await first(db.select({ ownerId: courses.ownerId, catalog: courses.catalog }).from(courses).where(eq(courses.id, courseId)).limit(1));
  return course?.ownerId && !course.catalog ? learningBlock(await getPrefs(course.ownerId), "course") : "";
}

/** Whose settings count in a study session: its owner's. */
export const ownerOfSession = async (sessionId: string, ex: Executor = db): Promise<OwnerId> =>
  (await first(ex.select({ owner: sessions.ownerId }).from(sessions).where(eq(sessions.id, sessionId)).limit(1)))?.owner ?? null;

/** Reading a person's set and writing it back is one step: two at once (two remembered lines) take turns. */
const changing = <T>(owner: OwnerId, ex: Executor, work: (tx: Executor) => Promise<T>) => locked(`prefs:${owner ?? ""}`, work, ex);

/**
 * Without `wishes`, they stay as they are: a page that only flips a switch must not lose what was remembered. "" clears them.
 * Without `learning`, it stays as it is too.
 */
export const savePrefs = (next: Prefs, owner: OwnerId = null, ex: Executor = db): Promise<Prefs> =>
  changing(owner, ex, (tx) => write(next, owner, tx));

async function write(next: Prefs, owner: OwnerId, tx: Executor): Promise<Prefs> {
  const row = await rowOf(owner, tx);
  const before = read(row);
  const { teaching, off, look, wishes = before.wishes, learning = before.learning } = next;
  const set = { teaching, off, look: look ?? null, wishes: wishes?.trim() || null, learning: learning ? readLearning(learning) : null };
  if (row) await tx.update(prefs).set(set).where(eq(prefs.id, row.id));
  else await tx.insert(prefs).values({ ...set, ownerId: owner });
  return getPrefs(owner, tx);
}

// COPY: how a line begins that the companion added to what the student wrote: what he noted about them, and what they asked for.
const REMEMBERED = "Remembered: ", ASKED = "You asked: ";
const MAX_WISHES = prefsSchema.shape.wishes.unwrap().maxLength!;
const remembered = (text: string, asked = false) => (asked ? ASKED : REMEMBERED) + text.replace(/\s+/g, " ").trim();

/**
 * Whether they want to be taught another way than everyone: words of their own in the settings, something they asked him for,
 * or another pace. Then their lessons are written for them. Everyone else hears the lesson a slide has (lib/teaching/prepared.ts).
 * What he noted about them himself doesn't change that: it goes with his answers, his boards and what he puts before a lesson.
 */
export const hasOwnWay = ({ wishes, learning }: Prefs): boolean =>
  (!!learning && learning.pace !== DEFAULT_LEARNING.pace) || !!wishes?.split("\n").some((l) => l.trim() && !l.startsWith(REMEMBERED));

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
export const remember = (text: string, owner: OwnerId = null, ex: Executor = db, asked = false) => changing(owner, ex, async (tx) => {
  const prefs = await getPrefs(owner, tx), wishes = withLines(prefs.wishes, [remembered(text, asked)]);
  if (wishes !== (prefs.wishes ?? "")) await write({ ...prefs, wishes }, owner, tx);
});

/** Takes a remembered line out again: forgetting a question does, inside its transaction (lib/orchestrator.ts). */
export const unremember = (text: string, owner: OwnerId = null, ex: Executor = db, asked = false) => changing(owner, ex, async (tx) => {
  const prefs = await getPrefs(owner, tx), line = remembered(text, asked);
  const lines = prefs.wishes?.split("\n") ?? [];
  if (lines.includes(line)) await write({ ...prefs, wishes: lines.filter((l) => l !== line).join("\n") }, owner, tx);
});

/**
 * When a guest signs in, or the first account takes the install's own settings. If `to` has none, `from`'s become theirs.
 * If both have some, `to`'s switches and look stay, and the lines of `from`'s wishes that `to` doesn't have are added where
 * there's room. How `to` likes to learn stays too, and is `from`'s if `to` never set it. Says what happened. Part of the
 * sign-in's transaction.
 */
export async function movePrefs(from: OwnerId, to: string, tx: Executor): Promise<"none" | "moved" | "merged"> {
  const source = from ? await ownRow(from, tx) : await installRow(tx);
  if (!source) return "none";
  const target = await ownRow(to, tx);
  if (!target) {
    await tx.update(prefs).set({ ownerId: to }).where(eq(prefs.id, source.id));
    return "moved";
  }
  const have = new Set(target.wishes?.split("\n") ?? []);
  const wishes = withLines(target.wishes ?? undefined, (source.wishes?.split("\n") ?? []).filter((l) => l.trim() && !have.has(l)));
  await tx.update(prefs).set({ wishes: wishes.trim() || null, learning: target.learning ?? source.learning }).where(eq(prefs.id, target.id));
  await tx.delete(prefs).where(eq(prefs.id, source.id));
  return "merged";
}
