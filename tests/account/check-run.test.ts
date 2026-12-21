// The mark on the guests our checks make (lib/account/check.ts): the label of a request's x-lumen-check header is kept on the
// guest made for it, and nothing else changes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-check-run-"));

// The request being handled, as next/headers gives it. null: no request at all, where headers() throws.
let request: Headers | null = null;
vi.mock("next/headers", () => ({
  headers: async () => {
    if (!request) throw new Error("`headers` was called outside a request scope.");
    return request;
  },
}));

const { db, logins, users } = await import("../../lib/db");
const people = await import("../../lib/account/people");
const { CHECK_HEADER, CHECK_LABEL_MAX, checkLabel } = await import("../../lib/account/check");
const { newToken } = await import("../../lib/account/cookie");

const RUN = "scripts/check-deployed 2026-12-21T10:00:00Z";
const fromCheck = (label = RUN) => new Headers({ [CHECK_HEADER]: label, "user-agent": "HeadlessChrome" });
const rowOf = async (id: string) => (await db.select().from(users).where(eq(users.id, id)).limit(1))[0];

beforeEach(async () => {
  request = null;
  for (const t of [logins, users]) await db.delete(t);
});

describe("a check's guest", () => {
  it("keeps the run's label, made on a first visit or for a request without a cookie", async () => {
    request = fromCheck();
    const visit = await people.personFor(newToken());
    const bare = await people.makeGuest();
    expect((await rowOf(visit.id)).checkRun).toBe(RUN);
    expect((await rowOf(bare.person.id)).checkRun).toBe(RUN);
    expect(visit).toMatchObject({ guest: true, checkRun: RUN, beforeMark: false });
  });

  it("is only a label: the pages see the same as for anyone", async () => {
    request = fromCheck();
    const theirs = people.toMe(await people.personFor(newToken()));
    request = new Headers();
    const anyone = people.toMe(await people.personFor(newToken()));
    expect(Object.keys(theirs).sort()).toEqual(Object.keys(anyone).sort());
    expect(JSON.stringify(theirs)).not.toContain("check");
  });

  it("is given only when the guest is made: a later request with the header changes nobody", async () => {
    const token = newToken();
    request = new Headers();
    const person = await people.personFor(token);
    request = fromCheck();
    expect((await people.personFor(token)).id).toBe(person.id);
    expect((await rowOf(person.id)).checkRun).toBeNull();
  });

  it("follows a label given by the caller over the header, and null gives none", async () => {
    request = fromCheck();
    expect((await people.personFor(newToken(), Date.now(), "tests/player/drive 2026-12-21T11:00:00Z")).checkRun).toBe("tests/player/drive 2026-12-21T11:00:00Z");
    expect((await people.personFor(newToken(), Date.now(), null)).checkRun).toBeNull();
  });
});

describe("a real person", () => {
  it("has no label: no header, or no request at all (a Workflow step, a script)", async () => {
    request = new Headers({ "user-agent": "Mozilla/5.0" });
    const visitor = await people.personFor(newToken());
    request = null;
    const outside = await people.personFor(newToken());
    const bare = await people.makeGuest();
    for (const id of [visitor.id, outside.id, bare.person.id]) expect(await rowOf(id)).toMatchObject({ checkRun: null, beforeMark: false });
  });
});

describe("the label", () => {
  it("is cut to its length and keeps printable ASCII only", async () => {
    expect(checkLabel("x".repeat(500))).toHaveLength(CHECK_LABEL_MAX);
    expect(checkLabel("  run\u0007 1\n ")).toBe("run 1");
    expect(checkLabel("été")).toBe("t");
    for (const nothing of ["", "   ", "\n\t", null, undefined]) expect(checkLabel(nothing)).toBeNull();
    request = fromCheck("y".repeat(5000));
    expect((await people.personFor(newToken())).checkRun).toBe("y".repeat(CHECK_LABEL_MAX));
    request = fromCheck("   ");
    expect((await people.personFor(newToken())).checkRun).toBeNull();
  });
});
