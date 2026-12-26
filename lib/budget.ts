// What Lumen Lab may spend, and the one place that decides it. Every route that costs money asks here first.
//
// Everything is counted in cents, at what a call costs on average (PAID), because one sum can hold a question, a minute of
// listening and a course against each other, and because a bill is what this is for. Each payment is counted five times: for
// the person's day, for their address's hour and day (a new cookie makes a new person, not a new address), and for the whole
// app's hour and day. The amounts are in one line below; the environment variable LEARNEASE_BUDGET changes any of them, in dollars:
//
//   LEARNEASE_BUDGET="person.day=3 address.hour=12 address.day=25 app.hour=20 app.day=50"
//
// A lesson that has begun is always finished. So there are three ways to ask (PAID says which one a thing uses):
//   start   something new (a study session, a course): only while there's room for a whole lesson after it;
//   more    a question, a turn on a board, listening: up to the limit;
//   finish  the steps and his voice for a lesson they are in: also past the limit, out of a reserve half as large again.
// The reserve is what a lesson that began just under the limit needs, several times over. It ends too: a script could
// otherwise keep one session open for good, so the most a day can cost is the app's daily amount and its reserve.
//
// The counts are rows in Postgres (`spending`), so all servers share them. A payment is one statement, and routes send it
// beside their own first query: nothing waits for it that didn't wait before.
import { createHmac } from "node:crypto";
import { lt, sql } from "drizzle-orm";
import { db, limits, spending } from "./db";
import type { OwnerId } from "./account/owner";

type Asks = "start" | "more" | "finish";

/**
 * What one of each costs us, in cents, and how it may be asked for. The tokens are the averages of our own recorded calls
 * (Dec 25, 2026: a lesson, 14 questions, two boards and a small course on the real Claude), at Anthropic's list prices for the model each
 * role has (lib/providers/claude.ts), rounded up. Not measured yet: a slide made for one student.
 */
export const PAID = {
  /** Opening a session puts its prompt in the cache for an hour: less when others are in the same course. */
  session: { cents: 8, asks: "start" },
  /** Planning a course from a topic or a document, and its first unit, which is made at once. */
  course: { cents: 40, asks: "start" },
  /** One more unit's slides, written and read. */
  unit: { cents: 25, asks: "start" },
  /** One uploaded file, opened in our own browser. How many slides are in it isn't known before. */
  upload: { cents: 0.5, asks: "start" },
  /** Each slide in it, read and described by the model: one file may hold 300. */
  readSlide: { cents: 0.4, asks: "finish" },
  /** With the look that goes over the answer, and now and then a search of the web. */
  question: { cents: 1.5, asks: "more" },
  /** A slide made for them, made again, or made from an answer. */
  slide: { cents: 2.5, asks: "more" },
  boardTurn: { cents: 4, asks: "more" },
  /** What a turn put on the board, written by a call of its own or looked up on the web. */
  widget: { cents: 12, asks: "more" },
  /** A picture made for the board. Our image service's price isn't in this repo; this is a guess on the high side. */
  madePicture: { cents: 5, asks: "more" },
  /** A minute of the microphone. */
  listening: { cents: 0.8, asks: "more" },
  /** What they circled, drawn in our own browser: no provider's bill, but processor time. */
  picture: { cents: 0.05, asks: "more" },
  /** The steps on one slide, with their questions answered blind. */
  lesson: { cents: 2.2, asks: "finish" },
  /** 100 characters of his voice (Cole: Flux), with the times of its words. Only when they are recorded for this: lib/say.ts. */
  voice: { cents: 0.55, asks: "finish" },
} as const satisfies Record<string, { cents: number; asks: Asks }>;
export type Paid = keyof typeof PAID;

/** About what a lesson of ten slides with his voice, ten questions and ten minutes of the microphone comes to. */
export const LESSON_CENTS = 90;
/** How far past a limit a lesson that has begun may go. */
const RESERVE = 1.5;

export type Scope = "person" | "address" | "app";
type Span = "hour" | "day";
type LimitName = `${Scope}.${Span}`;
/** In cents. A name that is left out has no limit. */
export type Limits = Partial<Record<LimitName, number>>;

/** Ours to start with, in dollars; the owner decides (docs/design/safety.md, "Open"). */
const LIMITS = { "person.day": 3, "address.hour": 12, "address.day": 25, "app.hour": 20, "app.day": 50 } satisfies Limits;
const NAMES = Object.keys(LIMITS) as (keyof typeof LIMITS)[];

/** The limits in cents: ours, with what LEARNEASE_BUDGET says instead. A part of it that can't be read is said once and skipped. */
export function limitsNow(env = process.env.LEARNEASE_BUDGET): Limits {
  const dollars: Record<string, number> = { ...LIMITS };
  for (const part of env?.split(/[\s,;]+/).filter(Boolean) ?? []) {
    const [name, value] = part.split("=");
    if ((NAMES as string[]).includes(name) && value?.trim() && Number(value) >= 0) dollars[name] = Number(value);
    else complain(`LEARNEASE_BUDGET: "${part}" isn't one of ${NAMES.join(", ")} with an amount in dollars, so it's left out.`);
  }
  return Object.fromEntries(Object.entries(dollars).map(([name, d]) => [name, d * 100]));
}
const said = new Set<string>();
const complain = (line: string) => {
  if (said.has(line)) return;
  said.add(line);
  console.error(`[budget] ${line}`);
};

const MS = { hour: 3600_000, day: 24 * 3600_000 } as const;
/** The database keeps whole numbers: thousandths of a cent. */
const MILLI = 1000;

/* ---------- whose address ---------- */

/** An address is personal, so only this keyed hash of it is ever written down, and for two days at most. */
const hashed = (address: string) =>
  createHmac("sha256", `address:${process.env.SUPABASE_SECRET_KEY || process.env.DEEPGRAM_API_KEY || "local"}`).update(address).digest("base64url").slice(0, 22);

const PRIVATE = /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd]|fe80)/i;

/**
 * Where a request comes from, as a hash, or null when that isn't known: a computer on our own network (local dev), a script.
 * Vercel writes these headers itself, so nobody can send their own; anywhere else they are only a claim, but there is no
 * better one. Of an IPv6 address the first half counts: a home has all of the second half to itself.
 */
export const addressOf = (request: Request): string | null => addressIn(request.headers);
/** The same for a server page, which has only the headers. */
export function addressIn(headers: Pick<Headers, "get">): string | null {
  const from = (headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim().replace(/^::ffff:(?=\d+\.)/i, "");
  if (!from || PRIVATE.test(from)) return null;
  if (!from.includes(":")) return hashed(from);
  const [head, tail = ""] = from.toLowerCase().split("::");
  const groups = head ? head.split(":") : [];
  const rest = tail ? tail.split(":") : [];
  const full = from.includes("::") ? [...groups, ...Array(Math.max(0, 8 - groups.length - rest.length)).fill("0"), ...rest] : groups;
  return hashed(full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":"));
}

/* ---------- paying ---------- */

export interface Payer { who: OwnerId; address: string | null }
export const payerOf = (request: Request, who: OwnerId): Payer => ({ who, address: addressOf(request) });

/** Why something isn't started now, in words for the student, and when it can be. The same shape as NotToday (lib/roadmap/types.ts). */
export interface Refusal { error: string; opensAt: number; scope: Scope; asks: Asks }

interface Row { name: LimitName; scope: Scope; key: string; starts: number; until: number; limit: number }
function rowsFor({ who, address }: Payer, now: number, limits: Limits): Row[] {
  const whose: Record<Scope, string | null> = { person: who ?? "install", address, app: "" };
  return (Object.entries(limits) as [LimitName, number][]).flatMap(([name, limit]) => {
    const [scope, span] = name.split(".") as [Scope, Span];
    const id = whose[scope];
    if (id === null) return [];
    const starts = now - (now % MS[span]);
    return [{ name, scope, key: [scope, id, span].filter(Boolean).join(":"), starts, until: starts + MS[span], limit }];
  }).sort((a, b) => (a.key < b.key ? -1 : 1)); // always in the same order, so two payments at once can't wait for each other
}

/** The most a row may hold, in cents, for this way of asking. */
const mostFor = (asks: Asks, limit: number) => (asks === "start" ? Math.max(0, limit - LESSON_CENTS) : asks === "more" ? limit : limit * RESERVE);

/**
 * Counts `times` of `what` for whoever asks, or says why not and counts nothing. When the count itself can't be made (the
 * database is away), the work goes on: whatever comes next needs the database too, and says so better.
 */
export async function pay(payer: Payer, what: Paid, times = 1, now = Date.now()): Promise<Refusal | null> {
  const { cents, asks } = PAID[what];
  const cost = Math.ceil(cents * times * MILLI);
  const rows = rowsFor(payer, now, limitsNow());
  if (!rows.length) return null;
  try {
    const values = sql.join(rows.map((r) => sql`(${r.key}::text, ${r.starts}::bigint, ${r.until}::bigint, ${Math.round(mostFor(asks, r.limit) * MILLI)}::bigint)`), sql`, `);
    // A row that would hold too much isn't written. The row's own lock decides, so many at once can't slip past together.
    const { rows: took } = await db.execute(sql`
      WITH want (key, starts, until, most) AS (VALUES ${values}),
      paid AS (
        INSERT INTO lumen.spending AS s (key, starts, until, amount)
        SELECT key, starts, until, ${cost}::bigint FROM want WHERE most >= ${cost}::bigint ORDER BY key
        ON CONFLICT (key, starts) DO UPDATE SET amount = s.amount + ${cost}::bigint
          WHERE s.amount + ${cost}::bigint <= (SELECT most FROM want WHERE want.key = s.key)
        RETURNING s.key, s.amount)
      SELECT key, amount::float8 AS amount FROM paid`);
    const paid = new Map((took as { key: string; amount: number }[]).map((r) => [r.key, r.amount / MILLI]));
    const full = rows.filter((r) => !paid.has(r.key));
    if (!full.length) {
      watch(rows, paid, cost / MILLI);
      return null;
    }
    // It isn't done, so the rows that had room get it back.
    await takeOff(rows.filter((r) => paid.has(r.key)), cost);
    const longest = full.reduce((a, b) => (b.until > a.until ? b : a));
    if (longest.scope === "app") complain(`${longest.name} is used up (${dollars(longest.limit)}, from ${new Date(longest.starts).toISOString()}): "${what}" was refused.`);
    return { error: wordsFor(longest.scope, asks, longest.until - now), opensAt: longest.until, scope: longest.scope, asks };
  } catch (e) {
    console.error("[budget] couldn't count:", (e as Error).message);
    return null;
  }
}

/**
 * What was paid for and then cost nothing: it was refused for another reason, or it was there already. `now`: when it was paid,
 * so that it comes off the same hour and day. Never rejects.
 */
export async function giveBack(payer: Payer, what: Paid, times = 1, now = Date.now()): Promise<void> {
  await takeOff(rowsFor(payer, now, limitsNow()), Math.ceil(PAID[what].cents * times * MILLI));
}
/** The rows are held in the same order as when paying. */
async function takeOff(rows: Row[], cost: number) {
  if (!rows.length) return;
  await db.execute(sql`
    WITH held AS (SELECT key, starts FROM lumen.spending WHERE (key, starts) IN (${sql.join(rows.map((r) => sql`(${r.key}::text, ${r.starts}::bigint)`), sql`, `)}) ORDER BY key FOR UPDATE)
    UPDATE lumen.spending AS s SET amount = GREATEST(0, s.amount - ${cost}::bigint) FROM held WHERE s.key = held.key AND s.starts = held.starts`)
    .catch((e: unknown) => console.error("[budget] couldn't give back:", (e as Error).message));
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Tells us in the log, once a stretch, when the whole app has used four fifths of an amount; and now and then clears old rows. */
function watch(rows: Row[], paid: Map<string, number>, cost: number) {
  for (const r of rows) {
    const amount = paid.get(r.key)!;
    if (r.scope === "app" && amount >= r.limit * 0.8 && amount - cost < r.limit * 0.8) {
      complain(`${r.name} has reached ${dollars(amount)} of ${dollars(r.limit)}. Nothing new starts once it's used up (LEARNEASE_BUDGET).`);
    }
    if (r.name === "app.hour" && amount === cost) void dropOld().catch(() => {});
  }
}
/** Rows nobody needs any more: what was spent, a day after its stretch, and the tries of the rate limits, whose windows are minutes. */
export async function dropOld(now = Date.now()) {
  await db.delete(spending).where(lt(spending.until, now - MS.day));
  await db.delete(limits).where(sql`COALESCE((SELECT max(t) FROM unnest(${limits.times}) AS t), 0) < ${now - MS.day}`);
}

/* ---------- saying so ---------- */

// COPY: what a student reads when there's no more for now. It says why, what still works and when it goes on.
const WORDS = {
  start: {
    person: (wait: string) => `You've started as much today as one person can. You can start something new ${wait}, and the lessons you have open still work.`,
    address: (wait: string) => `Many people are learning from the same network as you, so nothing new can start there right now. You can try again ${wait}, and the lessons you have open still work.`,
    app: (wait: string) => `So many people are learning on Lumen Lab that it can't start anything new right now. You can try again ${wait}, and the lessons you have open still work.`,
  },
  more: {
    person: (wait: string) => `You've asked as much today as one person can. The lesson still goes on, and you can ask again ${wait}.`,
    address: (wait: string) => `Many people are asking from the same network as you, so this can't be answered right now. The lesson still goes on, and you can ask again ${wait}.`,
    app: (wait: string) => `So many people are asking right now that this can't be answered. The lesson still goes on, and you can ask again ${wait}.`,
  },
  last: (wait: string) => `You can start one more lesson today. After that one, the next can start ${wait}.`,
};

/** "in 20 minutes", "in about an hour", "in 5 hours". */
export function waitWords(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 50) return minutes === 1 ? "in a minute" : `in ${minutes} minutes`;
  return minutes <= 75 ? "in about an hour" : `in ${Math.round(minutes / 60)} hours`;
}
const wordsFor = (scope: Scope, asks: Asks, wait: number) => WORDS[asks === "start" ? "start" : "more"][scope](waitWords(wait));
const WAIT = /^in (?:a minute|\d\d? minutes|about an hour|\d\d? hours)$/;
/** Whether these are the words of a refusal, with any wait. */
export const isRefusalWords = (text: string): boolean => [WORDS.start, WORDS.more].flatMap((w) => Object.values(w)).some((say) => {
  const [before, after] = say("|").split("|");
  return text.startsWith(before) && text.endsWith(after) && WAIT.test(text.slice(before.length, text.length - after.length));
});

/** The answer to a request that can't be paid for: 429, with the words and when it opens again. */
export const notNow = (no: Refusal, now = Date.now()) => Response.json({ error: no.error, opensAt: no.opensAt }, {
  status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(Math.max(1, Math.ceil((no.opensAt - now) / 1000))) },
});

/* ---------- before they start ---------- */

export interface Room {
  /** fine: say nothing. last: one more lesson fits. none: nothing new can start until `opensAt`. */
  state: "fine" | "last" | "none";
  /** What to tell them before they start; null when it's fine. */
  words: string | null;
  opensAt: number | null;
}

/** Whether they can start something new, read without counting anything: for the pages, so that nobody learns it halfway. */
export async function roomFor(payer: Payer, now = Date.now()): Promise<Room> {
  const rows = rowsFor(payer, now, limitsNow());
  if (!rows.length) return { state: "fine", words: null, opensAt: null };
  const have = await db.select().from(spending).where(sql`(${spending.key}, ${spending.starts}) IN (${sql.join(rows.map((r) => sql`(${r.key}::text, ${r.starts}::bigint)`), sql`, `)})`);
  const amount = new Map(have.map((r) => [r.key, r.amount / MILLI]));
  const left = rows.map((r) => ({ ...r, lessons: (mostFor("start", r.limit) - (amount.get(r.key) ?? 0)) / LESSON_CENTS }));
  const shut = left.filter((r) => r.lessons * LESSON_CENTS < PAID.session.cents);
  if (shut.length) {
    const longest = shut.reduce((a, b) => (b.until > a.until ? b : a));
    return { state: "none", words: wordsFor(longest.scope, "start", longest.until - now), opensAt: longest.until };
  }
  // Only their own day can be foretold: how much others will use of a shared amount, nobody knows.
  const own = left.find((r) => r.name === "person.day");
  return own && own.lessons < 1 ? { state: "last", words: WORDS.last(waitWords(own.until - now)), opensAt: own.until } : { state: "fine", words: null, opensAt: null };
}
