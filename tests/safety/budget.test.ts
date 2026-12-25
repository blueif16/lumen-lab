// The budget (lib/budget.ts) on a real Postgres: what is counted for whom, what is refused, and that a lesson goes on.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addressOf, dropOld, giveBack, LESSON_CENTS, limitsNow, PAID, pay, roomFor, waitWords, type Payer } from "../../lib/budget";
import { db, spending } from "../../lib/db";

const HOUR = 3600_000, DAY = 24 * HOUR;
/** Ten in the morning, UTC. */
const NOW = Date.UTC(2027, 0, 5, 10);
const kim: Payer = { who: "u_kim", address: "home" }, lee: Payer = { who: "u_lee", address: "home" }, far: Payer = { who: "u_far", address: "away" };
const set = (amounts: string) => vi.stubEnv("LEARNEASE_BUDGET", amounts);
/** What a question costs, in cents, and the limit in dollars that lets just this many be asked. */
const Q = PAID.question.cents, questions = (n: number) => (n * Q) / 100;
const amounts = async () => Object.fromEntries((await db.select().from(spending)).map((r) => [r.key, r.amount / 1000]));

beforeEach(async () => {
  await db.delete(spending);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("the amounts", () => {
  it("are ours until LEARNEASE_BUDGET says otherwise, one by one", () => {
    expect(limitsNow(undefined)["person.day"]).toBe(300);
    expect(limitsNow("person.day=1.5, app.day=0")).toMatchObject({ "person.day": 150, "app.day": 0, "app.hour": limitsNow(undefined)["app.hour"] });
    expect(limitsNow("person.week=4 app.day=lots")).toEqual(limitsNow(undefined)); // what can't be read changes nothing
  });
});

describe("paying", () => {
  it("counts for the person, their address and the whole app", async () => {
    expect(await pay(kim, "question", 1, NOW)).toBeNull();
    expect(await pay(lee, "question", 2, NOW)).toBeNull();
    expect(await pay({ who: "u_kim", address: null }, "question", 1, NOW)).toBeNull();
    expect(await amounts()).toEqual({
      "person:u_kim:day": 2 * Q, "person:u_lee:day": 2 * Q, "address:home:hour": expect.closeTo(3 * Q), "address:home:day": expect.closeTo(3 * Q), "app:hour": 4 * Q, "app:day": 4 * Q,
    });
  });

  it("refuses a question past the person's day, says when it opens, and counts nothing for it", async () => {
    set(`person.day=${questions(5)}`);
    for (let i = 0; i < 5; i++) expect(await pay(kim, "question", 1, NOW)).toBeNull();
    const no = await pay(kim, "question", 1, NOW);
    expect(no).toMatchObject({ scope: "person", opensAt: Date.UTC(2027, 0, 6) });
    expect(no!.error).toContain("in 14 hours");
    expect(await amounts()).toMatchObject({ "person:u_kim:day": 5 * Q, "app:day": 5 * Q, "address:home:hour": 5 * Q });
    expect(await pay(lee, "question", 1, NOW)).toBeNull(); // only theirs is used up
    expect(await pay(kim, "question", 1, NOW + DAY)).toBeNull(); // and it opens again
  });

  it("holds when many ask at once", async () => {
    set(`person.day=${questions(5)}`);
    const got = await Promise.all(Array.from({ length: 20 }, () => pay(kim, "question", 1, NOW)));
    expect(got.filter((r) => r === null)).toHaveLength(5);
    expect(await amounts()).toMatchObject({ "person:u_kim:day": 5 * Q, "app:day": 5 * Q });
  });

  it("isn't reset by a new cookie: the address counts on", async () => {
    set(`address.hour=${questions(5)}`);
    const visitors = Array.from({ length: 8 }, (_, i) => ({ who: `u_new${i}`, address: "home" }));
    const got = [];
    for (const v of visitors) got.push(await pay(v, "question", 1, NOW));
    expect(got.map((r) => r?.scope ?? "ok")).toEqual(["ok", "ok", "ok", "ok", "ok", "address", "address", "address"]);
    expect(await pay(far, "question", 1, NOW)).toBeNull();
    expect(await pay(kim, "question", 1, NOW + HOUR)).toBeNull();
  });

  it("stops everyone when the whole app's amount is used, and tells us in the log before and then", async () => {
    set(`app.hour=${questions(5)}`);
    const log = vi.mocked(console.error);
    for (let i = 0; i < 4; i++) await pay(kim, "question", 1, NOW);
    expect(log.mock.calls.flat().join(" ")).toContain(`app.hour has reached $${questions(4).toFixed(2)} of $${questions(5).toFixed(2)}`);
    await pay(kim, "question", 1, NOW);
    expect((await pay(far, "question", 1, NOW))?.scope).toBe("app");
    expect(log.mock.calls.flat().join(" ")).toMatch(/app\.hour is used up/);
  });
});

describe("what was paid for and then not done", () => {
  it("comes off everywhere it was counted, and never below nothing", async () => {
    await pay(kim, "question", 1, NOW);
    await pay(lee, "course", 1, NOW);
    await giveBack(lee, "course", 1, NOW);
    expect(await amounts()).toMatchObject({ "person:u_kim:day": Q, "person:u_lee:day": 0, "address:home:hour": Q, "app:day": Q });
    await giveBack(kim, "course", 1, NOW);
    expect(Object.values(await amounts())).toEqual(Object.values(await amounts()).map(() => 0));
  });
});

describe("a lesson that has begun", () => {
  it("isn't begun without room for all of it, and then goes on past the limit", async () => {
    const day = LESSON_CENTS + PAID.session.cents + 1;
    set(`person.day=${day / 100}`);
    expect(await pay(kim, "session", 1, NOW)).toBeNull();
    expect((await pay(kim, "session", 1, NOW))?.asks).toBe("start"); // a second one wouldn't fit
    while (!(await pay(kim, "question", 10, NOW))); // they ask until there's no more
    expect(await pay(kim, "question", 10, NOW)).not.toBeNull();
    expect(await pay(kim, "lesson", 1, NOW)).toBeNull();
    expect(await pay(kim, "voice", 5, NOW)).toBeNull();
  });

  it("has a reserve that ends, so one open session can't cost without end", async () => {
    set("person.day=1");
    let steps = 0;
    while (steps < 2000 && !(await pay(kim, "lesson", 10, NOW))) steps++;
    expect(steps).toBe(Math.floor(150 / (10 * PAID.lesson.cents))); // half as much again as the limit
  });
});

describe("before they start", () => {
  it("says nothing while there is room, then that one more fits, then when it opens", async () => {
    set(`person.day=${(3 * LESSON_CENTS) / 100}`);
    expect(await roomFor(kim, NOW)).toEqual({ state: "fine", words: null, opensAt: null });
    await pay(kim, "lesson", (1.5 * LESSON_CENTS) / PAID.lesson.cents, NOW);
    expect(await roomFor(kim, NOW)).toMatchObject({ state: "last", words: expect.stringContaining("one more lesson today") });
    await pay(kim, "lesson", (0.5 * LESSON_CENTS) / PAID.lesson.cents, NOW);
    expect(await roomFor(kim, NOW)).toMatchObject({ state: "none", opensAt: Date.UTC(2027, 0, 6) });
    expect(await pay(kim, "session", 1, NOW)).not.toBeNull(); // and what it says is so
    expect(await amounts()).toMatchObject({ "app:day": 2 * LESSON_CENTS }); // reading counts nothing
  });

  it("gives waits in words", () => {
    expect([30_000, 20 * 60_000, 65 * 60_000, 5 * HOUR].map(waitWords)).toEqual(["in a minute", "in 20 minutes", "in about an hour", "in 5 hours"]);
  });
});

describe("an address", () => {
  const from = (headers: Record<string, string>) => addressOf(new Request("http://x/", { headers }));
  it("is kept as a hash, and is null for a computer on our own network", () => {
    expect(from({ "x-real-ip": "203.0.113.7" })).toMatch(/^[\w-]{22}$/);
    expect(from({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })).toBe(from({ "x-real-ip": "203.0.113.7" }));
    expect(from({ "x-real-ip": "::ffff:203.0.113.7" })).toBe(from({ "x-real-ip": "203.0.113.7" }));
    for (const own of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "192.168.1.4", "172.20.0.3"]) expect(from({ "x-forwarded-for": own })).toBeNull();
    expect(from({})).toBeNull();
  });
  it("counts a home's IPv6 addresses as one", () => {
    expect(from({ "x-real-ip": "2001:db8:1:2:aaaa::1" })).toBe(from({ "x-real-ip": "2001:0db8:0001:0002:bbbb:cccc:dddd:eeee" }));
    expect(from({ "x-real-ip": "2001:db8:1:3::1" })).not.toBe(from({ "x-real-ip": "2001:db8:1:2::1" }));
    expect(from({ "x-real-ip": "2001:db8::1" })).toBe(from({ "x-real-ip": "2001:db8:0:0:5::9" }));
  });
});

it("old rows go", async () => {
  await pay(kim, "question", 1, NOW);
  await dropOld(NOW + 5 * HOUR);
  expect(Object.keys(await amounts())).toHaveLength(5);
  await dropOld(NOW + 3 * DAY);
  expect(await amounts()).toEqual({});
});
