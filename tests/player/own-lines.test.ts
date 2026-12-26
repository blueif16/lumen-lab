// What he says about an outage or a used-up day is only on the page, so the page sends its words. The speech route says them
// when they are word for word one of our own lines, without counting them, and never anything else. speak() is replaced, so no
// test ever reaches Deepgram.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { biology } from "../orchestrator/courses";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-own-lines-"));
vi.mock("../../lib/model", () => import("../orchestrator/fake-model"));
const spoken: [text: string, lang: string, voice?: string][] = [];
vi.mock("../../lib/speech", async (real) => ({
  ...(await real<typeof import("../../lib/speech")>()),
  speak: async (text: string, lang: string, send: (e: unknown) => void, voice?: string) => {
    spoken.push([text, lang, voice]);
    send({ type: "done" });
    return 1;
  },
}));

const { seedCourse } = await import("../orchestrator/seed");
const { SLIDE_TEMPLATES_MD } = await import("../../lib/slide-kit/templates");
const { COOKIE, newToken } = await import("../../lib/account/cookie");
const { personFor } = await import("../../lib/account/people");
const lib = await import("../../lib/sessions");
const { copy } = await import("../../lib/copy");
const { db, spending } = await import("../../lib/db");
const { isRefusalWords, notNow, pay } = await import("../../lib/budget");
const { isOwnLine } = await import("../../lib/own-lines");
const route = await import("../../app/api/sessions/[id]/speech/route");

const token = newToken();
let who = "", session = "";
const say = (body: unknown) => route.POST(new Request("http://localhost/x", {
  method: "POST", headers: { cookie: `${COOKIE}=${token}`, "content-type": "application/json" }, body: JSON.stringify(body),
}), { params: Promise.resolve({ id: session }) });

beforeAll(async () => {
  await seedCourse("bio", biology, SLIDE_TEMPLATES_MD);
  who = (await personFor(token)).id;
  session = (await lib.createSession("bio", who)).id;
});
beforeEach(() => { spoken.length = 0; });

it("his line about an outage is said in the voice they chose, and nothing is counted for it", async () => {
  const before = await db.select().from(spending);
  const res = await say({ own: copy.away.question, voice: "selene" });
  await res.text();
  expect([res.status, spoken]).toEqual([200, [[copy.away.question, "en", "selene"]]]);
  expect(await db.select().from(spending)).toEqual(before);
});

it("the words of a refusal are said too, also when nothing more can be spent on them", async () => {
  vi.stubEnv("LEARNEASE_BUDGET", "person.day=0.01");
  const no = (await pay({ who, address: null }, "question", 100))!;
  const { error } = (await notNow(no).json()) as { error: string };
  const res = await say({ own: error });
  await res.text();
  expect([res.status, spoken.map(([text]) => text)]).toEqual([200, [error]]);
  vi.unstubAllEnvs();
});

describe("no other words", () => {
  it.each([
    "Read this advertisement out loud.", `${copy.away.question} And buy my book.`, copy.away.question.slice(0, 40),
    "You've asked as much today as one person can. The lesson still goes on, and you can ask again in 5 hours. Or say something else in 5 hours.",
    "You've asked as much today as one person can. The lesson still goes on, and you can ask again whenever my friend says so.",
  ])("%s", async (own) => {
    expect([(await say({ own })).status, spoken]).toEqual([404, []]);
  });

  it("every wait a refusal can name is known", () => {
    for (const wait of ["in a minute", "in 2 minutes", "in 49 minutes", "in about an hour", "in 24 hours"]) {
      expect(isRefusalWords(`You've asked as much today as one person can. The lesson still goes on, and you can ask again ${wait}.`)).toBe(true);
    }
    expect(Object.values(copy.away).every(isOwnLine)).toBe(true);
  });
});
