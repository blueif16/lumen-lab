// What every server running the app has to agree on, kept in Postgres: locks around a few read-then-write steps, rate
// limits, and leases on work that one server at a time does. In memory each server would only know its own.
import { randomBytes } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import { db, leases, type Executor, type Tx } from "./index";

/**
 * Holds `key` until the transaction ends: whoever takes the same key in another transaction waits for this one. Keys are
 * namespaced ("lumen:...") because other apps share the database.
 */
export async function lock(tx: Tx, key: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`lumen:${key}`}, 0))`);
}

/** Runs `work` in a transaction (a savepoint inside one) holding `key`. */
export const locked = <T>(key: string, work: (tx: Tx) => Promise<T>, ex: Executor = db): Promise<T> =>
  ex.transaction(async (tx) => {
    await lock(tx, key);
    return work(tx);
  });

/**
 * Counts a try under `key`, or says no when there were `max` in the last `windowMs`. One statement: the row lock makes two
 * tries at once count one after the other, so `max` holds across servers.
 */
export async function takeTry(key: string, max: number, windowMs: number, now = Date.now()): Promise<boolean> {
  const since = now - windowMs;
  const { rows } = await db.execute(sql`
    INSERT INTO lumen.limits AS l (key, times) VALUES (${key}, ARRAY[${now}::bigint])
    ON CONFLICT (key) DO UPDATE SET times = array_append(ARRAY(SELECT t FROM unnest(l.times) AS t WHERE t > ${since}), ${now}::bigint)
    WHERE cardinality(ARRAY(SELECT t FROM unnest(l.times) AS t WHERE t > ${since})) < ${max}
    RETURNING 1 AS took`);
  return rows.length === 1;
}

/** Forgets the tries under `key`. */
export async function clearTries(key: string) {
  await db.execute(sql`DELETE FROM lumen.limits WHERE key = ${key}`);
}

/** This server, as a lease holder. */
export const SERVER = `${process.env.VERCEL_REGION ?? "local"}:${process.pid}:${randomBytes(4).toString("hex")}`;

/** Takes `key` for `ms` when nobody holds it, or when its holder let it run out. Says whether it is ours now. */
export async function takeLease(key: string, ms: number, holder = SERVER, now = Date.now()): Promise<boolean> {
  const taken = await db.insert(leases).values({ key, holder, until: now + ms })
    .onConflictDoUpdate({ target: leases.key, set: { holder, until: now + ms }, setWhere: sql`${leases.until} < ${now} OR ${leases.holder} = ${holder}` })
    .returning({ key: leases.key });
  return taken.length === 1;
}

export async function dropLease(key: string, holder = SERVER) {
  await db.delete(leases).where(and(eq(leases.key, key), eq(leases.holder, holder)));
}

/** Whether someone holds `key` now. */
export const isLeased = async (key: string, now = Date.now()): Promise<boolean> =>
  (await db.select({ key: leases.key }).from(leases).where(and(eq(leases.key, key), sql`${leases.until} >= ${now}`)).limit(1)).length === 1;

/**
 * Runs `work` holding `key`, renewed while it runs, and lets go after. null without running it when someone else holds it.
 * A server that stops mid-way holds it at most `ms` longer.
 */
export async function withLease<T>(key: string, work: () => Promise<T>, ms = 60_000): Promise<{ value: T } | null> {
  const holder = `${SERVER}:${randomBytes(3).toString("hex")}`;
  if (!(await takeLease(key, ms, holder))) return null;
  const renew = setInterval(() => takeLease(key, ms, holder).catch((e: unknown) => console.error(`[lease] ${key}:`, e)), ms / 3);
  try {
    return { value: await work() };
  } finally {
    clearInterval(renew);
    await dropLease(key, holder).catch((e: unknown) => console.error(`[lease] ${key}:`, e));
  }
}

/** Clears out leases that ran out long ago, now and then. */
export async function dropOldLeases(now = Date.now()) {
  await db.delete(leases).where(lt(leases.until, now - 3600_000));
}

export const sleep = (ms: number) => new Promise((go) => setTimeout(go, ms));
