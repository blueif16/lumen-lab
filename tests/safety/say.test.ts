// What his voice costs a student: a sentence is recorded once for everybody, so only who hears it first is counted for it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-say-"));
const { db, spending } = await import("../../lib/db");
const { limitsNow, PAID } = await import("../../lib/budget");
const { sayFor } = await import("../../lib/say");

let spoken: string[] = [], isAway = false;
beforeEach(async () => {
  await db.delete(spending);
  [spoken, isAway] = [[], false];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("DEEPGRAM_API_KEY", "x");
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    if (!url.includes("/speak")) return Response.json({ metadata: { duration: 1 }, results: { channels: [{ alternatives: [{ words: [] }] }] } });
    if (isAway) return new Response("away", { status: 500 });
    spoken.push((JSON.parse(init.body) as { text: string }).text);
    return new Response(new Uint8Array(6000));
  });
});
const say = async (who: string, text: string) => {
  const res = await sayFor({ who: who as never, address: null }, text, Promise.resolve(""));
  return { status: res.status, told: await res.text() };
};
/** Thousandths of a cent, as they're kept. */
const spent = async (who: string) => (await db.select().from(spending)).find((s) => s.key === `person:${who}:day`)?.amount ?? 0;
const costOf = (text: string) => Math.ceil((text.length / 100) * PAID.voice.cents * 1000);
/** Giving back rounds in thousandths of a cent. */
const about = (n: number) => ({ from: n - 3, to: n + 3 });
const expectAbout = (n: number, wanted: number) => { expect(n).toBeGreaterThanOrEqual(about(wanted).from); expect(n).toBeLessThanOrEqual(about(wanted).to); };

it("counts a line for who hears it first, and nothing for whoever comes after", async () => {
  const line = "Water moves to where the salt is.";
  await say("u_ann", line);
  await say("u_bob", line);
  await say("u_ann", line);
  expect(spoken).toEqual([line]);
  expect(await spent("u_ann")).toBe(costOf(line));
  expectAbout(await spent("u_bob"), 0);
});

it("counts only the sentence that is new", async () => {
  const known = "A cell has a thin wall around it.", fresh = "Nothing gets through without a door.";
  await say("u_ann", known);
  await say("u_bob", `${known} ${fresh}`);
  expect(spoken).toEqual([known, fresh]);
  expectAbout(await spent("u_bob"), costOf(fresh));
});

it("counts a sentence once when two ask for it at the same time, and not at all when it couldn't be made", async () => {
  const line = "Both of them hear this at once.";
  await Promise.all([say("u_ann", line), say("u_bob", line)]);
  expect(spoken).toEqual([line]);
  expectAbout((await spent("u_ann")) + (await spent("u_bob")), costOf(line));
  isAway = true;
  await say("u_cat", "This one never comes.");
  expectAbout(await spent("u_cat"), 0);
});

it("past their limit they still hear what is kept, and anything else stays in words", async () => {
  const line = "This was said to somebody before.";
  await say("u_ann", line);
  const day = 24 * 3600_000, starts = Math.floor(Date.now() / day) * day, full = limitsNow(undefined)["person.day"]! * 10 * 1000;
  await db.insert(spending).values({ key: "person:u_dan:day", starts, until: starts + day, amount: full });
  const heard = await say("u_dan", line);
  expect([heard.status, heard.told.includes("event: sound")]).toEqual([200, true]);
  expect((await say("u_dan", "Nobody has heard this one.")).status).toBe(429);
  expect(await spent("u_dan")).toBe(full);
  expect(spoken).toEqual([line]);
});
