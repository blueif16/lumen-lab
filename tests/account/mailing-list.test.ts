import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-mail-"));
process.env.LEARNEASE_DATA_DIR = dir;
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const { db, limits, mailingList } = await import("../../lib/db");
const { POST } = await import("../../app/api/mailing-list/route");
const { copy } = await import("../../lib/copy");

beforeEach(async () => { await db.delete(mailingList); await db.delete(limits); });
const send = (body: unknown, site = "same-origin") =>
  POST(new Request("http://localhost/api/mailing-list", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": site }, body: JSON.stringify(body) }));
const list = async () => (await db.select().from(mailingList)).map((r) => r.email);

it("keeps an address once, and answers the same the second time", async () => {
  const first = await send({ email: " Ada@Example.com " });
  expect(first.status).toBe(200);
  const again = await send({ email: "ada@example.com" });
  expect([again.status, await again.json()]).toEqual([200, await first.json()]);
  expect(await list()).toEqual(["ada@example.com"]);
});

it("says so when it isn't an address, and keeps nothing", async () => {
  for (const body of [{ email: "ada@" }, { email: "" }, {}, null]) {
    const res = await send(body);
    expect([res.status, await res.json()]).toEqual([400, { error: copy.account.badEmail }]);
  }
  expect(await list()).toEqual([]);
});

it("takes addresses only from this app's pages, and not without end", async () => {
  expect((await send({ email: "ada@example.com" }, "cross-site")).status).toBe(403);
  for (let i = 0; i < 60; i++) expect((await send({ email: `p${i}@example.com` })).status).toBe(200);
  expect((await send({ email: "one-more@example.com" })).status).toBe(429);
  expect(await list()).toHaveLength(60);
});
