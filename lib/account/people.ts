// People: guests, accounts and who is signed in where (docs/design/accounts.md).
//
// Every browser has a token in its cookie (lib/account/cookie.ts). The first time a token is seen, a guest is made for it,
// so there is always someone. Signing up turns that guest into an account and keeps everything it made. Signing in from a
// guest moves what the guest made to the account. Both give the browser a new token. Signing in with Google does whichever
// of the two fits (signInWithGoogle, at the end).
import { createHash, randomInt } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { courses, db, first, logins, maps, sessions, shelf, users, type Executor, type Tx } from "../db";
import { clearTries, lock, takeTry as takeLimited } from "../db/shared";
import { INSTALL } from "../roadmap/visitor";
import { newId } from "../ids";
import { movePrefs } from "../prefs";
import { checkLabel, checkRunOfRequest } from "./check";
import { checkPassword, hashPassword } from "./password";
import { newToken } from "./cookie";
import type { GoogleProfile } from "./google";
import type { OwnerId } from "./owner";
import type { Avatar, Me } from "./types";

export type Person = typeof users.$inferSelect;

/** The colours a new person gets one of at random. The pages may offer more: any #rrggbb is accepted. */
export const AVATAR_COLORS = ["#7c5cff", "#ff7a59", "#1fb5a8", "#f2b705", "#e2557a", "#3d8bfd", "#5bb74b", "#b06fd8"] as const;
/** The preset pictures, later. None yet, so `preset` is always null. */
export const AVATAR_PRESETS: readonly string[] = [];

/** An account's sign-in ends after this long without a visit. A guest's never does: it would lose what it made. */
const ACCOUNT_IDLE_MS = 90 * 24 * 3600_000;
const DAY_MS = 24 * 3600_000;

export const toMe = ({ id, name, email, avatar, guest }: Person): Me => ({ id, name, email, avatar, guest });
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
export const normalEmail = (email: string) => email.trim().toLowerCase();

// The functions a transaction calls take it as `ex`, so what they read and write is part of it.

async function addLogin(userId: string, now: number, ex: Executor): Promise<string> {
  const token = newToken();
  await ex.insert(logins).values({ tokenHash: hashOf(token), userId, createdAt: now, seenAt: now });
  return token;
}

/** `checkRun`: the label of the check making it (./check.ts), null for a real person. */
async function insertGuest(now: number, checkRun: string | null, ex: Executor): Promise<Person> {
  const avatar: Avatar = { color: AVATAR_COLORS[randomInt(AVATAR_COLORS.length)], preset: null };
  const [guest] = await ex.insert(users).values({ id: newId("u"), name: null, email: null, passwordHash: null, avatar, guest: true, createdAt: now, checkRun }).returning();
  return guest;
}

/** The label a new guest gets: the one given, or else the one on the request being handled (none outside a request). */
const markOf = async (checkRun: string | null | undefined) => (checkRun === undefined ? checkRunOfRequest() : checkLabel(checkRun));

/** Whose this token is, without making anyone. Ends an account's sign-in that has been idle too long. */
export async function findPerson(token: string, now = Date.now(), ex: Executor = db): Promise<Person | null> {
  const tokenHash = hashOf(token);
  const login = await first(ex.select().from(logins).where(eq(logins.tokenHash, tokenHash)).limit(1));
  if (!login) return null;
  const person = await first(ex.select().from(users).where(eq(users.id, login.userId)).limit(1));
  if (!person || (!person.guest && now - login.seenAt > ACCOUNT_IDLE_MS)) {
    await ex.delete(logins).where(eq(logins.tokenHash, tokenHash));
    return null;
  }
  if (now - login.seenAt > DAY_MS) await ex.update(logins).set({ seenAt: now }).where(eq(logins.tokenHash, tokenHash));
  return person;
}

/**
 * Whose this token is. A token seen for the first time gets a new guest: that is how a first visit makes one (proxy.ts sets
 * the cookie). Requests with the same token take turns, so two at once can't both make one. A new guest made for one of our
 * checks keeps its run label (`checkRun`, or the request's x-lumen-check header when left out; ./check.ts).
 */
export async function personFor(token: string, now = Date.now(), checkRun?: string | null): Promise<Person> {
  const known = await findPerson(token, now);
  if (known) return known;
  const mark = await markOf(checkRun);
  return db.transaction(async (tx) => {
    await lock(tx, `login:${hashOf(token)}`);
    const there = await findPerson(token, now, tx);
    if (there) return there;
    const guest = await insertGuest(now, mark, tx);
    await tx.insert(logins).values({ tokenHash: hashOf(token), userId: guest.id, createdAt: now, seenAt: now });
    return guest;
  });
}

/** A new guest with a new token: after signing out, or for a request that came without a cookie. `checkRun` as in personFor. */
export async function makeGuest(now = Date.now(), checkRun?: string | null): Promise<{ person: Person; token: string }> {
  const mark = await markOf(checkRun);
  return db.transaction(async (tx) => {
    const person = await insertGuest(now, mark, tx);
    return { person, token: await addLogin(person.id, now, tx) };
  });
}

/** Signing up and signing in take turns, across servers: they move rows between people and decide who is the first account. */
const takingTurns = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => db.transaction(async (tx) => {
  await lock(tx, "people");
  return work(tx);
});

/* ---------- what moves when ---------- */

/** What changed hands, for the report and the tests. */
export interface Moved { courses: number; sessions: number; shelf: number; prefs: "none" | "moved" | "merged" }

/**
 * Gives `to` what belongs to `from`: their courses, study sessions, catalog courses on their shelf and their settings.
 * `from` null is the install's own rows from before accounts; its catalog courses stay shared, only the shelf moves.
 * Part of a sign-in's transaction.
 */
async function moveAll(from: OwnerId, to: string, tx: Tx): Promise<Moved> {
  const owned = <C extends typeof courses.ownerId | typeof sessions.ownerId>(c: C) => (from ? eq(c, from) : isNull(c));
  const moved: Moved = {
    courses: (await tx.update(courses).set({ ownerId: to }).where(and(owned(courses.ownerId), isNull(courses.catalog))).returning({ id: courses.id })).length,
    sessions: (await tx.update(sessions).set({ ownerId: to }).where(owned(sessions.ownerId)).returning({ id: sessions.id })).length,
    shelf: 0,
    prefs: await movePrefs(from, to, tx),
  };
  // Their course maps, so the daily limits and the maps follow them.
  await tx.update(maps).set({ owner: to }).where(eq(maps.owner, from ?? INSTALL));
  const have = new Set((await tx.select({ courseId: shelf.courseId }).from(shelf).where(eq(shelf.userId, to))).map((r) => r.courseId));
  for (const row of await tx.select().from(shelf).where(from ? eq(shelf.userId, from) : isNull(shelf.userId)).orderBy(shelf.id)) {
    if (have.has(row.courseId)) await tx.delete(shelf).where(eq(shelf.id, row.id));
    else {
      await tx.update(shelf).set({ userId: to }).where(eq(shelf.id, row.id));
      have.add(row.courseId);
      moved.shelf++;
    }
  }
  return moved;
}

/* ---------- sign up, sign in, sign out ---------- */

export type SignUp = { name: string; email: string; password: string };
export type Outcome = { person: Person; token: string; moved?: Moved; claimed?: Moved };

/** What makes a person an account. `picture` goes into the avatar. */
type AccountFields = { name: string | null; email: string | null; passwordHash: string | null; googleSub?: string; picture?: string | null };

/**
 * The guest on this browser becomes an account and keeps everything it made; someone signed in to an account gets a new,
 * empty one. The first account on this install also takes the install's own rows (see `moveAll`). Part of a sign-up's
 * transaction.
 */
async function become({ picture, ...fields }: AccountFields, token: string | null, now: number, tx: Tx): Promise<Outcome> {
  const isFirst = !(await first(tx.select({ id: users.id }).from(users).where(eq(users.guest, false)).limit(1)));
  const current = token ? await findPerson(token, now, tx) : null;
  const account = { ...fields, guest: false };
  let person: Person;
  if (current?.guest) {
    [person] = await tx.update(users).set({ ...account, ...(picture && { avatar: { ...current.avatar, picture } }) }).where(eq(users.id, current.id)).returning();
  } else {
    const avatar: Avatar = { color: AVATAR_COLORS[randomInt(AVATAR_COLORS.length)], preset: null, ...(picture && { picture }) };
    [person] = await tx.insert(users).values({ id: newId("u"), avatar, createdAt: now, ...account }).returning();
  }
  if (token) await tx.delete(logins).where(eq(logins.tokenHash, hashOf(token)));
  const claimed = isFirst ? await moveAll(null, person.id, tx) : undefined;
  return { person, token: await addLogin(person.id, now, tx), ...(claimed && { claimed }) };
}

/**
 * Signs this browser in to `found`. A guest that was here gives it everything it made, and goes. Someone signed in to
 * another account just switches; nothing moves between two accounts. Part of a sign-in's transaction.
 */
async function enter(found: Person, token: string | null, now: number, tx: Tx): Promise<Outcome> {
  const current = token ? await findPerson(token, now, tx) : null;
  let moved: Moved | undefined;
  if (current?.guest && current.id !== found.id) {
    moved = await moveAll(current.id, found.id, tx);
    await tx.delete(logins).where(eq(logins.userId, current.id));
    await tx.delete(users).where(eq(users.id, current.id));
  }
  if (token) await tx.delete(logins).where(eq(logins.tokenHash, hashOf(token)));
  return { person: found, token: await addLogin(found.id, now, tx), ...(moved && { moved }) };
}

/**
 * Turns the guest on this browser into an account, keeping everything it made. Someone already signed in to an account
 * gets a new, empty one. The first account on this install also takes the install's own rows (see `moveAll`).
 */
export async function signUp({ name, email, password }: SignUp, token: string | null, now = Date.now()): Promise<Outcome | "taken"> {
  const passwordHash = await hashPassword(password);
  const address = normalEmail(email);
  return takingTurns(async (tx) => {
    if (await first(tx.select({ id: users.id }).from(users).where(eq(users.email, address)).limit(1))) return "taken" as const;
    return become({ name: name.trim(), email: address, passwordHash }, token, now, tx);
  });
}

// Tries for each email, counted in Postgres so every server counts the same ones (lib/db/shared.ts).
const TRIES = 10, TRY_WINDOW_MS = 10 * 60_000;
const triesKey = (email: string) => `sign-in:${email}`;

/** Counts a try, or says there were too many lately. */
export const takeTry = (email: string, now = Date.now()): Promise<boolean> => takeLimited(triesKey(email), TRIES, TRY_WINDOW_MS, now);

/**
 * Signs this browser in to an account. A guest that was here gives the account everything it made, and goes. Someone
 * signed in to another account just switches; nothing moves between two accounts.
 */
export async function signIn(email: string, password: string, token: string | null, now = Date.now()): Promise<Outcome | "wrong" | "tooMany"> {
  const address = normalEmail(email);
  if (!(await takeTry(address, now))) return "tooMany";
  const found = await first(db.select().from(users).where(and(eq(users.email, address), eq(users.guest, false))).limit(1));
  if (!(await checkPassword(password, found?.passwordHash ?? null)) || !found) return "wrong";
  await clearTries(triesKey(address));
  return takingTurns((tx) => enter(found, token, now, tx));
}

/**
 * Ends this browser's sign-in, and a new guest takes over. A guest can't sign out (it would lose what it made), so a guest
 * stays as it is and null comes back.
 */
export async function signOut(token: string | null, now = Date.now()): Promise<{ person: Person; token: string } | null> {
  const current = token ? await findPerson(token, now) : null;
  if (current?.guest) return null;
  if (token) await db.delete(logins).where(eq(logins.tokenHash, hashOf(token)));
  return makeGuest(now);
}

export async function updatePerson(id: string, change: { name?: string | null; avatar?: Avatar }): Promise<Person> {
  // A new colour keeps their Google picture: the pages can't set or drop one (http.ts lets only colour and preset through).
  const picture = change.avatar && (await first(db.select({ avatar: users.avatar }).from(users).where(eq(users.id, id)).limit(1)))?.avatar.picture;
  const avatar = change.avatar && { ...change.avatar, ...(picture && { picture }) };
  const set = { ...(change.name !== undefined && { name: change.name?.trim() || null }), ...(avatar && { avatar }) };
  if (!Object.keys(set).length) return (await first(db.select().from(users).where(eq(users.id, id)).limit(1)))!;
  return (await db.update(users).set(set).where(eq(users.id, id)).returning())[0];
}

/* ---------- signing in with Google (./google.ts) ---------- */

/**
 * Signs this browser in with what a checked Google ID token says. The account with their Google id is signed in to; failing
 * that, the account with the same email, if Google has verified it, which is linked to their Google id from now on. Either
 * way a guest on this browser gives the account what it made, as signIn does. With no such account, the guest here becomes
 * one, named from Google with their Google picture, and keeps what it made, as signUp does. "conflict": the email's account
 * is linked to another Google account already.
 *
 * Linking by email ends the account's password. Nobody checked the address when the password was set, so someone else may
 * have signed up with it to wait for its owner; Google's verified email shows that this is the owner.
 */
export async function signInWithGoogle(g: GoogleProfile, token: string | null, now = Date.now()): Promise<Outcome | "conflict"> {
  const email = g.email && g.emailVerified ? normalEmail(g.email) : null;
  return takingTurns(async (tx) => {
    const linked = await first(tx.select().from(users).where(eq(users.googleSub, g.sub)).limit(1));
    if (linked) return enter(linked, token, now, tx);
    const sameEmail = email ? await first(tx.select().from(users).where(and(eq(users.email, email), eq(users.guest, false))).limit(1)) : undefined;
    if (sameEmail?.googleSub) return "conflict" as const;
    if (sameEmail) {
      const avatar = sameEmail.avatar.picture || !g.picture ? sameEmail.avatar : { ...sameEmail.avatar, picture: g.picture };
      const [linkedNow] = await tx.update(users).set({ googleSub: g.sub, passwordHash: null, avatar }).where(eq(users.id, sameEmail.id)).returning();
      return enter(linkedNow, token, now, tx);
    }
    return become({ name: g.name ?? email?.split("@")[0] ?? null, email, passwordHash: null, googleSub: g.sub, picture: g.picture }, token, now, tx);
  });
}
