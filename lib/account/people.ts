// People: guests, accounts and who is signed in where (docs/design/accounts.md).
//
// Every browser has a token in its cookie (lib/account/cookie.ts). The first time a token is seen, a guest is made for it,
// so there is always someone. Signing up turns that guest into an account and keeps everything it made. Signing in from a
// guest moves what the guest made to the account. Both give the browser a new token. Signing in with Google does whichever
// of the two fits (signInWithGoogle, at the end).
import { createHash, randomInt } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { courses, db, first, logins, maps, sessions, shelf, users } from "../db";
import { INSTALL } from "../roadmap/visitor";
import { newId } from "../ids";
import { movePrefs } from "../prefs";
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

// What runs inside this file's transactions stays synchronous (addLogin, insertGuest, findPersonSync, moveAll): better-sqlite3's
// transactions can't wait. The Postgres swap gives them the transaction instead.

function addLogin(userId: string, now: number): string {
  const token = newToken();
  db.insert(logins).values({ tokenHash: hashOf(token), userId, createdAt: now, seenAt: now }).run();
  return token;
}

function insertGuest(now: number): Person {
  const avatar: Avatar = { color: AVATAR_COLORS[randomInt(AVATAR_COLORS.length)], preset: null };
  return db.insert(users).values({ id: newId("u"), name: null, email: null, passwordHash: null, avatar, guest: true, createdAt: now }).returning().get();
}

function findPersonSync(token: string, now = Date.now()): Person | null {
  const tokenHash = hashOf(token);
  const login = db.select().from(logins).where(eq(logins.tokenHash, tokenHash)).get();
  if (!login) return null;
  const person = db.select().from(users).where(eq(users.id, login.userId)).get();
  if (!person || (!person.guest && now - login.seenAt > ACCOUNT_IDLE_MS)) {
    db.delete(logins).where(eq(logins.tokenHash, tokenHash)).run();
    return null;
  }
  if (now - login.seenAt > DAY_MS) db.update(logins).set({ seenAt: now }).where(eq(logins.tokenHash, tokenHash)).run();
  return person;
}

/** Whose this token is, without making anyone. Ends an account's sign-in that has been idle too long. */
export const findPerson = async (token: string, now = Date.now()): Promise<Person | null> => findPersonSync(token, now);

/**
 * Whose this token is. A token seen for the first time gets a new guest: that is how a first visit makes one (proxy.ts sets
 * the cookie). better-sqlite3 is synchronous, so two requests with the same new token can't both make one.
 */
export async function personFor(token: string, now = Date.now()): Promise<Person> {
  return db.transaction(() => {
    const known = findPersonSync(token, now);
    if (known) return known;
    const guest = insertGuest(now);
    db.insert(logins).values({ tokenHash: hashOf(token), userId: guest.id, createdAt: now, seenAt: now }).run();
    return guest;
  }, { behavior: "immediate" });
}

/** A new guest with a new token: after signing out, or for a request that came without a cookie. */
export async function makeGuest(now = Date.now()): Promise<{ person: Person; token: string }> {
  return db.transaction(() => {
    const person = insertGuest(now);
    return { person, token: addLogin(person.id, now) };
  }, { behavior: "immediate" });
}

/* ---------- what moves when ---------- */

/** What changed hands, for the report and the tests. */
export interface Moved { courses: number; sessions: number; shelf: number; prefs: "none" | "moved" | "merged" }

/**
 * Gives `to` what belongs to `from`: their courses, study sessions, catalog courses on their shelf and their settings.
 * `from` null is the install's own rows from before accounts; its catalog courses stay shared, only the shelf moves.
 * Call it inside a transaction.
 */
function moveAll(from: OwnerId, to: string): Moved {
  const owned = <C extends typeof courses.ownerId | typeof sessions.ownerId>(c: C) => (from ? eq(c, from) : isNull(c));
  const moved: Moved = {
    courses: db.update(courses).set({ ownerId: to }).where(and(owned(courses.ownerId), isNull(courses.catalog))).run().changes,
    sessions: db.update(sessions).set({ ownerId: to }).where(owned(sessions.ownerId)).run().changes,
    shelf: 0,
    prefs: movePrefs(from, to),
  };
  // Their course maps, so the daily limits and the maps follow them.
  db.update(maps).set({ owner: to }).where(eq(maps.owner, from ?? INSTALL)).run();
  const have = new Set(db.select({ courseId: shelf.courseId }).from(shelf).where(eq(shelf.userId, to)).all().map((r) => r.courseId));
  for (const row of db.select().from(shelf).where(from ? eq(shelf.userId, from) : isNull(shelf.userId)).all()) {
    if (have.has(row.courseId)) db.delete(shelf).where(eq(shelf.id, row.id)).run();
    else {
      db.update(shelf).set({ userId: to }).where(eq(shelf.id, row.id)).run();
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
 * empty one. The first account on this install also takes the install's own rows (see `moveAll`). Call it inside a
 * transaction.
 */
function become({ picture, ...fields }: AccountFields, token: string | null, now: number): Outcome {
  const isFirst = !db.select({ id: users.id }).from(users).where(eq(users.guest, false)).limit(1).get();
  const current = token ? findPersonSync(token, now) : null;
  const account = { ...fields, guest: false };
  let person: Person;
  if (current?.guest) {
    person = db.update(users).set({ ...account, ...(picture && { avatar: { ...current.avatar, picture } }) }).where(eq(users.id, current.id)).returning().get();
  } else {
    const avatar: Avatar = { color: AVATAR_COLORS[randomInt(AVATAR_COLORS.length)], preset: null, ...(picture && { picture }) };
    person = db.insert(users).values({ id: newId("u"), avatar, createdAt: now, ...account }).returning().get();
  }
  if (token) db.delete(logins).where(eq(logins.tokenHash, hashOf(token))).run();
  const claimed = isFirst ? moveAll(null, person.id) : undefined;
  return { person, token: addLogin(person.id, now), ...(claimed && { claimed }) };
}

/**
 * Signs this browser in to `found`. A guest that was here gives it everything it made, and goes. Someone signed in to
 * another account just switches; nothing moves between two accounts. Call it inside a transaction.
 */
function enter(found: Person, token: string | null, now: number): Outcome {
  const current = token ? findPersonSync(token, now) : null;
  let moved: Moved | undefined;
  if (current?.guest && current.id !== found.id) {
    moved = moveAll(current.id, found.id);
    db.delete(logins).where(eq(logins.userId, current.id)).run();
    db.delete(users).where(eq(users.id, current.id)).run();
  }
  if (token) db.delete(logins).where(eq(logins.tokenHash, hashOf(token))).run();
  return { person: found, token: addLogin(found.id, now), ...(moved && { moved }) };
}

/**
 * Turns the guest on this browser into an account, keeping everything it made. Someone already signed in to an account
 * gets a new, empty one. The first account on this install also takes the install's own rows (see `moveAll`).
 */
export async function signUp({ name, email, password }: SignUp, token: string | null, now = Date.now()): Promise<Outcome | "taken"> {
  const passwordHash = await hashPassword(password);
  const address = normalEmail(email);
  return db.transaction(() => {
    if (db.select({ id: users.id }).from(users).where(eq(users.email, address)).get()) return "taken" as const;
    return become({ name: name.trim(), email: address, passwordHash }, token, now);
  }, { behavior: "immediate" });
}

// Tries a minute for each email, across route bundles and hot reloads.
const tries = ((globalThis as unknown as { __learneaseSignIns?: Map<string, number[]> }).__learneaseSignIns ??= new Map<string, number[]>());
const TRIES = 10, TRY_WINDOW_MS = 10 * 60_000;

/** Counts a try, or says there were too many lately. */
export function takeTry(email: string, now = Date.now()): boolean {
  const recent = (tries.get(email) ?? []).filter((t) => now - t < TRY_WINDOW_MS);
  const free = recent.length < TRIES;
  if (free) recent.push(now);
  tries.set(email, recent);
  return free;
}

/**
 * Signs this browser in to an account. A guest that was here gives the account everything it made, and goes. Someone
 * signed in to another account just switches; nothing moves between two accounts.
 */
export async function signIn(email: string, password: string, token: string | null, now = Date.now()): Promise<Outcome | "wrong" | "tooMany"> {
  const address = normalEmail(email);
  if (!takeTry(address, now)) return "tooMany";
  const found = await first(db.select().from(users).where(and(eq(users.email, address), eq(users.guest, false))).limit(1));
  if (!(await checkPassword(password, found?.passwordHash ?? null)) || !found) return "wrong";
  tries.delete(address);
  return db.transaction(() => enter(found, token, now), { behavior: "immediate" });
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
  return db.transaction(() => {
    const linked = db.select().from(users).where(eq(users.googleSub, g.sub)).get();
    if (linked) return enter(linked, token, now);
    const sameEmail = email ? db.select().from(users).where(and(eq(users.email, email), eq(users.guest, false))).get() : undefined;
    if (sameEmail?.googleSub) return "conflict" as const;
    if (sameEmail) {
      const avatar = sameEmail.avatar.picture || !g.picture ? sameEmail.avatar : { ...sameEmail.avatar, picture: g.picture };
      return enter(db.update(users).set({ googleSub: g.sub, passwordHash: null, avatar }).where(eq(users.id, sameEmail.id)).returning().get(), token, now);
    }
    return become({ name: g.name ?? email?.split("@")[0] ?? null, email, passwordHash: null, googleSub: g.sub, picture: g.picture }, token, now);
  }, { behavior: "immediate" });
}
