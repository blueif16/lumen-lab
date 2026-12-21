// How a person likes to learn, kept with the rest of their settings: per person, guests too, and it moves with them when
// they sign in (lib/prefs.ts, docs/design/accounts.md).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-prefs-"));
vi.mock("../../lib/fireworks", () => import("../orchestrator/fake-model"));

const { db, courses, logins, prefs, sessions, shelf, users } = await import("../../lib/db");
const people = await import("../../lib/account/people");
const { newToken } = await import("../../lib/account/cookie");
const { getPrefs, remember, savePrefs } = await import("../../lib/prefs");
const { DEFAULT_LEARNING, KINDS, withTick } = await import("../../lib/learning");
type Learning = import("../../lib/learning").Learning;

beforeEach(async () => {
  for (const t of [users, logins, shelf, prefs, courses, sessions]) await db.delete(t);
});

const only = (ids: string[], over: Partial<Learning> = {}): Learning =>
  KINDS.reduce((l, k) => withTick(l, k, ids.includes(k.id)), { ...DEFAULT_LEARNING, ...over });
const mine = only(["flashcards", "lab"], { pace: "slower", visual: true });
const guest = () => people.personFor(newToken());

describe("kept with their settings", () => {
  it("isn't there until they set it, so the settings read as they did before", async () => {
    const who = (await guest()).id;
    expect(await getPrefs(who)).toEqual({ teaching: true, off: [] });
    await savePrefs({ teaching: true, off: [] }, who);
    expect(await getPrefs(who)).toEqual({ teaching: true, off: [] });
  });

  it("is saved and read back, for a guest as for an account, each their own", async () => {
    const a = (await guest()).id, b = (await guest()).id;
    await savePrefs({ teaching: true, off: [], learning: mine }, a);
    expect((await getPrefs(a)).learning).toEqual(mine);
    expect((await getPrefs(b)).learning).toBeUndefined();
    expect((await db.select().from(prefs))).toHaveLength(1);
  });

  it("stays when a page saves the other settings without it, and when he remembers something", async () => {
    const who = (await guest()).id;
    await savePrefs({ teaching: true, off: [], learning: mine, wishes: "Numbers first." }, who);
    await savePrefs({ teaching: false, off: ["gap"] }, who);
    await remember("Has an exam on Friday.", who);
    expect(await getPrefs(who)).toEqual({ teaching: false, off: ["gap"], learning: mine, wishes: "Numbers first.\nRemembered: Has an exam on Friday." });
  });

  it("changes when they change it", async () => {
    const who = (await guest()).id;
    await savePrefs({ teaching: true, off: [], learning: mine }, who);
    await savePrefs({ teaching: true, off: [], learning: { ...mine, pace: "faster" } }, who);
    expect((await getPrefs(who)).learning?.pace).toBe("faster");
  });
});

describe("signing in", () => {
  const account = async (email: string) => {
    const out = await people.signUp({ name: "A", email, password: "long enough" }, newToken());
    if (out === "taken") throw new Error("taken");
    return out.person.id;
  };
  /** A guest on a browser of its own, with how it likes to learn set. */
  const guestWith = async (learning: Learning) => {
    const token = newToken();
    await savePrefs({ teaching: true, off: [], learning }, (await people.personFor(token)).id);
    return token;
  };

  it("brings a guest's along to an account that never set it", async () => {
    const acct = await account("ann@x.io");
    await savePrefs({ teaching: true, off: [] }, acct);
    await people.signIn("ann@x.io", "long enough", await guestWith(mine));
    expect((await getPrefs(acct)).learning).toEqual(mine);
  });

  it("keeps the account's own when it has one, as it keeps its switches", async () => {
    const acct = await account("bob@x.io");
    const own = { ...DEFAULT_LEARNING, pace: "faster" as const };
    await savePrefs({ teaching: true, off: [], learning: own }, acct);
    await people.signIn("bob@x.io", "long enough", await guestWith(mine));
    expect((await getPrefs(acct)).learning).toEqual(own);
  });

  it("is the guest's as it was when the account had no settings at all", async () => {
    const acct = await account("cy@x.io");
    await people.signIn("cy@x.io", "long enough", await guestWith(mine));
    expect((await getPrefs(acct)).learning).toEqual(mine);
  });
});
