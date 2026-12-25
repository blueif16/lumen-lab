import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-people-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { db, courses, logins, prefs, sessions, shelf, users } = await import("../../lib/db");
const people = await import("../../lib/account/people");
const { newToken } = await import("../../lib/account/cookie");
const { getPrefs, remember, savePrefs } = await import("../../lib/prefs");
const { createCourse, listCourses } = await import("../../lib/ingest/courses");

const wipe = async () => {
  for (const t of [users, logins, shelf, prefs, courses, sessions]) await db.delete(t);
};
beforeEach(wipe);

const session = async (courseId: string, ownerId: string | null) =>
  db.insert(sessions).values({ id: `s_${Math.random().toString(36).slice(2)}`, courseId, packVersion: 1, createdAt: Date.now(), ownerId });
const ownerOf = async (id: string) => (await db.select().from(courses).where(eq(courses.id, id)).limit(1))[0].ownerId;

describe("visitors", () => {
  it("are nobody in the database, and keep their id and colour while they look around", async () => {
    const token = newToken(), me = people.visitorOf(token);
    expect(me).toMatchObject({ guest: true, name: null, email: null });
    expect(me.id).toMatch(/^v_/);
    expect(people.visitorOf(token)).toEqual(me);
    expect(people.visitorOf(newToken()).id).not.toBe(me.id);
    expect(await db.select().from(users)).toHaveLength(0);
    const guest = await people.personFor(token);
    expect(guest.avatar).toEqual(me.avatar); // the same face once they are a guest
    expect(guest.id).toMatch(/^u_/);
  });

  it("can't become whoever used their token before", async () => {
    const token = newToken();
    await people.personFor(token);
    const out = await people.signUp({ name: "A", email: "a@x.io", password: "12345678" }, token);
    if (out === "taken") throw new Error("taken");
    expect(people.visitorOf(token).id).not.toBe(out.person.id);
    expect((await people.personFor(token)).id).not.toBe(out.person.id);
  });
});

describe("guests", () => {
  it("are made the first time a token is seen, once", async () => {
    const token = newToken();
    const a = await people.personFor(token);
    expect(a).toMatchObject({ guest: true, name: null, email: null, passwordHash: null });
    expect(a.avatar).toEqual({ color: expect.stringMatching(/^#[0-9a-f]{6}$/), preset: null });
    expect((await people.personFor(token)).id).toBe(a.id);
    expect((await people.personFor(newToken())).id).not.toBe(a.id);
    expect((await db.select().from(users))).toHaveLength(2);
  });

  it("keep only a hash of the token", async () => {
    const token = newToken();
    await people.personFor(token);
    const row = (await db.select().from(logins).limit(1))[0]!;
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify((await db.select().from(logins)))).not.toContain(token);
  });

  it("show what they are to the pages, and nothing more", async () => {
    const me = people.toMe(await people.personFor(newToken()));
    expect(Object.keys(me).sort()).toEqual(["avatar", "email", "guest", "id", "name"]);
  });
});

describe("signing up", () => {
  it("turns the guest into an account that keeps what it made, and gives the browser a new token", async () => {
    const token = newToken();
    const guest = await people.personFor(token);
    const course = await createCourse("Mine", null, guest.id);
    const out = await people.signUp({ name: " Ada ", email: " Ada@Example.com ", password: "a good password" }, token);
    if (out === "taken") throw new Error("taken");
    expect(out.person).toMatchObject({ id: guest.id, name: "Ada", email: "ada@example.com", guest: false });
    expect(out.token).not.toBe(token);
    expect((await people.findPerson(out.token))?.id).toBe(guest.id);
    expect(await people.findPerson(token)).toBeNull(); // the old token is gone
    expect((await listCourses(guest.id)).map((c) => c.id)).toEqual([course.id]);
    expect(out.person.passwordHash).toMatch(/^scrypt\$/);
  });

  it("refuses an email that is already signed up, in any case", async () => {
    expect(await people.signUp({ name: "A", email: "a@x.io", password: "12345678" }, null)).not.toBe("taken");
    expect(await people.signUp({ name: "B", email: "A@X.IO", password: "12345678" }, newToken())).toBe("taken");
  });

  it("from an account makes a new, empty one", async () => {
    const first = await people.signUp({ name: "A", email: "a@x.io", password: "12345678" }, newToken());
    if (first === "taken") throw new Error("taken");
    await createCourse("A's", null, first.person.id);
    const second = await people.signUp({ name: "B", email: "b@x.io", password: "12345678" }, first.token);
    if (second === "taken") throw new Error("taken");
    expect(second.person.id).not.toBe(first.person.id);
    expect(await listCourses(second.person.id)).toEqual([]);
  });
});

describe("the install's own rows", () => {
  it("are everyone's until the first account takes them all; catalog courses stay shared and only the shelf moves", async () => {
    const old = await createCourse("From before accounts");
    const catalogCourse = await createCourse("VLAs", "vlas");
    await db.insert(shelf).values({ userId: null, courseId: catalogCourse.id, addedAt: 1 });
    await session(old.id, null);
    await savePrefs({ teaching: false, off: ["gap"], wishes: "Go slowly." });

    const token = newToken();
    const guest = await people.personFor(token);
    const other = await people.personFor(newToken());
    // Before anyone has signed up: as before accounts, for everyone.
    for (const who of [guest.id, other.id]) {
      expect((await listCourses(who)).map((c) => c.title).sort()).toEqual(["From before accounts", "VLAs"]);
      expect(await getPrefs(who)).toMatchObject({ teaching: false, wishes: "Go slowly." });
    }
    // A guest who changes a setting then changes the install's own, as before accounts.
    await savePrefs({ teaching: true, off: [] }, guest.id);
    expect(await getPrefs(null)).toMatchObject({ teaching: true, wishes: "Go slowly." });

    const out = await people.signUp({ name: "Owner", email: "o@x.io", password: "12345678" }, token);
    if (out === "taken") throw new Error("taken");
    expect(out.claimed).toEqual({ courses: 1, sessions: 1, shelf: 1, prefs: "moved" });
    expect(await ownerOf(old.id)).toBe(guest.id);
    expect(await ownerOf(catalogCourse.id)).toBeNull();
    expect((await listCourses(guest.id)).map((c) => c.title).sort()).toEqual(["From before accounts", "VLAs"]);
    expect(await getPrefs(guest.id)).toMatchObject({ teaching: true, wishes: "Go slowly." });
    // Everyone else now sees none of it.
    expect(await listCourses(other.id)).toEqual([]);
    expect(await getPrefs(other.id)).toEqual({ teaching: true, off: [] });

    // The second account takes nothing.
    const later = await createCourse("Made by a script");
    const second = await people.signUp({ name: "B", email: "b@x.io", password: "12345678" }, newToken());
    if (second === "taken") throw new Error("taken");
    expect(second.claimed).toBeUndefined();
    expect(await ownerOf(later.id)).toBeNull();
  });

  it("merge the install's wishes into the first account's own when it has some", async () => {
    const token = newToken();
    const guest = await people.personFor(token);
    await savePrefs({ teaching: true, off: [], wishes: "Use numbers." }, guest.id); // no install row yet: the guest gets its own
    await remember("Has an exam on Friday."); // a session from before accounts remembers into the install's own
    const out = await people.signUp({ name: "A", email: "a@x.io", password: "12345678" }, token);
    if (out === "taken") throw new Error("taken");
    expect(out.claimed?.prefs).toBe("merged");
    expect((await getPrefs(guest.id)).wishes).toBe("Use numbers.\nRemembered: Has an exam on Friday.");
    expect((await db.select().from(prefs))).toHaveLength(1);
  });
});

describe("signing in", () => {
  async function account(email = "a@x.io") {
    const out = await people.signUp({ name: "A", email, password: "the password" }, newToken());
    if (out === "taken") throw new Error("taken");
    return out;
  }

  it("says no to a wrong password or an unknown email, the same way", async () => {
    await account();
    expect(await people.signIn("a@x.io", "not the password", null)).toBe("wrong");
    expect(await people.signIn("nobody@x.io", "the password", null)).toBe("wrong");
  });

  it("from a guest moves what the guest made to the account, and the guest goes", async () => {
    const { person: acct } = await account();
    const course = await createCourse("Account's", null, acct.id);
    const catalogCourse = await createCourse("VLAs", "vlas");
    await db.insert(shelf).values({ userId: acct.id, courseId: catalogCourse.id, addedAt: 1 });
    await savePrefs({ teaching: true, off: ["show"], wishes: "Short answers." }, acct.id);

    const token = newToken();
    const guest = await people.personFor(token);
    const made = await createCourse("Guest's", null, guest.id);
    await session(made.id, guest.id);
    await session(catalogCourse.id, guest.id);
    await db.insert(shelf).values({ userId: guest.id, courseId: catalogCourse.id, addedAt: 2 });
    await savePrefs({ teaching: false, off: [], wishes: "Short answers.\nRemembered: Likes drawings." }, guest.id);

    const out = await people.signIn(" A@x.io ", "the password", token);
    if (typeof out === "string") throw new Error(out);
    expect(out.person.id).toBe(acct.id);
    expect(out.moved).toEqual({ courses: 1, sessions: 2, shelf: 0, prefs: "merged" });
    expect((await listCourses(acct.id)).map((c) => c.id).sort()).toEqual([course.id, made.id, catalogCourse.id].sort());
    expect((await db.select().from(shelf).where(eq(shelf.courseId, catalogCourse.id)))).toHaveLength(1);
    expect(await getPrefs(acct.id)).toEqual({ teaching: true, off: ["show"], wishes: "Short answers.\nRemembered: Likes drawings." });
    expect((await db.select().from(users).where(eq(users.id, guest.id)).limit(1))[0]).toBeUndefined();
    expect(await people.findPerson(token)).toBeNull();
    expect((await people.findPerson(out.token))?.id).toBe(acct.id);
  });

  it("from another account only switches: nothing moves between accounts", async () => {
    const a = await account("a@x.io");
    const b = await account("b@x.io");
    const course = await createCourse("B's", null, b.person.id);
    const out = await people.signIn("a@x.io", "the password", b.token);
    if (typeof out === "string") throw new Error(out);
    expect(out.moved).toBeUndefined();
    expect(await ownerOf(course.id)).toBe(b.person.id);
    expect(await people.findPerson(b.token)).toBeNull();
    expect((await people.findPerson(out.token))?.id).toBe(a.person.id);
  });

  it("stops after ten tries in ten minutes for one email", async () => {
    await account("t@x.io");
    const now = Date.now();
    for (let i = 0; i < 10; i++) expect(await people.signIn("t@x.io", "wrong", null, now)).toBe("wrong");
    expect(await people.signIn("t@x.io", "the password", null, now)).toBe("tooMany");
    expect(typeof (await people.signIn("t@x.io", "the password", null, now + 11 * 60_000))).toBe("object");
  });

  it("ends after 90 days without a visit for an account, never for a guest", async () => {
    const { token, person } = await account();
    const now = Date.now();
    expect((await people.findPerson(token, now + 89 * 86_400_000))?.id).toBe(person.id); // a visit moves the clock on
    expect((await people.findPerson(token, now + 170 * 86_400_000))?.id).toBe(person.id);
    expect(await people.findPerson(token, now + 261 * 86_400_000)).toBeNull();
    const guestToken = newToken();
    const guest = await people.personFor(guestToken, now);
    expect((await people.findPerson(guestToken, now + 3000 * 86_400_000))?.id).toBe(guest.id);
  });
});

describe("signing out", () => {
  it("ends the account's sign-in on this browser, which is a visitor's again", async () => {
    const out = await people.signUp({ name: "A", email: "a@x.io", password: "12345678" }, newToken());
    if (out === "taken") throw new Error("taken");
    const next = await people.signOut(out.token);
    expect(await people.findPerson(out.token)).toBeNull();
    expect(next).not.toBe(out.token);
    expect(await people.findPerson(next!)).toBeNull(); // nobody is written down until they do something
    expect(await people.signOut(next)).toBeNull();
  });

  it("leaves a guest as it is, because it would lose what it made", async () => {
    const token = newToken();
    const guest = await people.personFor(token);
    expect(await people.signOut(token)).toBeNull();
    expect((await people.findPerson(token))?.id).toBe(guest.id);
  });
});

describe("name and avatar", () => {
  it("change only what is given", async () => {
    const guest = await people.personFor(newToken());
    expect(await people.updatePerson(guest.id, { name: "  Kim " })).toMatchObject({ name: "Kim", avatar: guest.avatar });
    expect(await people.updatePerson(guest.id, { avatar: { color: "#123456", preset: null } })).toMatchObject({ name: "Kim", avatar: { color: "#123456" } });
    expect(await people.updatePerson(guest.id, { name: null })).toMatchObject({ name: null });
  });
});
