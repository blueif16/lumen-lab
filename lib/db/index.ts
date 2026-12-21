/**
 * The app's database: Postgres everywhere, through Drizzle, with one schema (./schema.ts) and the migrations made from it
 * (drizzle/). Which Postgres is chosen once per process, and said once in the log:
 * - Tests (and scripts that ask for a database of their own): PGlite, a Postgres inside the process (./pglite.ts), migrated
 *   when it is made.
 * - On Vercel: SUPABASE_DB_URL, Supabase's transaction pooler. Its migrations are a step of production builds only
 *   (`pnpm db:migrate`, see vercel.json), never run here; previews share production's schema as it is.
 * - Anywhere else, so local dev and scripts: DATABASE_URL, our own Postgres (the docker container lumen-db, see .env.example).
 *   What is pending in drizzle/ is applied before its first query.
 *
 * For code that uses it: every query is awaited; an update or delete that needs to know what it changed says `.returning()`;
 * `db.execute(sql)` gives `{ rows }`; raw `sql` that returns bigint or numeric (count(*), sum) gives a string unless cast
 * (`::int`) or mapped with Number; `json` columns compare by their text. Work that must happen together goes in
 * `db.transaction`, and a function a transaction may call takes an `Executor` (the database or the transaction).
 */
import path from "node:path";
import { attachDatabasePool } from "@vercel/functions";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { migrateWith } from "./migrate";
import * as schema from "./schema";

/** Files this server keeps on its own disk. Tests set LEARNEASE_DATA_DIR to a temp folder. */
export const DATA_DIR = path.resolve(/* turbopackIgnore: true */ process.env.LEARNEASE_DATA_DIR ?? "data");

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** The database, or a transaction on it. */
export type Executor = Db | Tx;

export interface Chosen { db: Db; where: string }
const g = globalThis as unknown as { __lumenDb?: Chosen; __lumenOwnDb?: () => Chosen };

const hostOf = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || 5432}${u.pathname}`;
  } catch {
    return "an address that doesn't parse";
  }
};

type Done = (err: Error | undefined, client?: PoolClient, release?: () => void) => void;

/** Holds every query back until the migrations are in. A failed try is tried again by the next query. */
function migratedFirst(pool: Pool) {
  const original = pool.connect.bind(pool) as { (): Promise<PoolClient>; (cb: Done): void };
  const connect = () => original();
  const connectThen = (cb: Done) => original(cb);
  let ready: Promise<void> | null = null;
  const whenReady = () => (ready ??= (async () => {
    const client = await connect();
    try { await migrateWith(client); } finally { client.release(); }
  })().catch((e: unknown) => { ready = null; throw e; }));
  // Pool.query takes its connection through connect(cb), and Drizzle's transactions through connect().
  (pool as unknown as { connect: (cb?: Done) => Promise<PoolClient> | void }).connect = (cb?: Done) => {
    if (!cb) return whenReady().then(connect);
    whenReady().then(() => connectThen(cb), (e: Error) => cb(e));
  };
}

function choose(): Chosen {
  const own = g.__lumenOwnDb?.();
  if (own) return own;
  if (process.env.VERCEL) {
    const url = process.env.SUPABASE_DB_URL;
    if (!url) throw new Error("SUPABASE_DB_URL is not set (Supabase's transaction pooler, port 6543).");
    const pool = new Pool({
      connectionString: url,
      // Encrypted. The pooler's certificate is signed by Supabase's own CA, which isn't in Node's list; checking it needs
      // that CA (Database settings, "SSL configuration") passed as `ca`.
      ssl: { rejectUnauthorized: false },
      max: Number(process.env.SUPABASE_DB_POOL ?? 5),
      // A function waits this long after its last query before it may be put to sleep (attachDatabasePool), so it is short.
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 10_000,
      options: "-c search_path=lumen",
    });
    // Fluid compute keeps one instance for many requests: this closes idle connections before the instance is suspended.
    attachDatabasePool(pool);
    return { db: drizzle(pool, { schema }), where: `Supabase (SUPABASE_DB_URL, ${hostOf(url)})` };
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    // Only an error when a query is made: `next build` loads the routes without needing a database.
    const missing = () => { throw new Error("DATABASE_URL is not set: local dev runs on its own Postgres (see .env.example)."); };
    return { db: new Proxy({}, { get: missing }) as Db, where: "none (DATABASE_URL is not set)" };
  }
  const pool = new Pool({ connectionString: url, max: 10, idleTimeoutMillis: 20_000, connectionTimeoutMillis: 10_000, options: "-c search_path=lumen" });
  migratedFirst(pool);
  return { db: drizzle(pool, { schema }), where: `local Postgres (DATABASE_URL, ${hostOf(url)})` };
}

function chosen(): Chosen {
  if (g.__lumenDb) return g.__lumenDb;
  g.__lumenDb = choose();
  if (!process.env.VITEST) console.info(`[db] ${g.__lumenDb.where}`);
  return g.__lumenDb;
}

// One database across Next.js hot reloads and route bundles.
export const db: Db = chosen().db;
export * from "./schema";

/** A query's first row, or undefined when there is none. A select says `.limit(1)` itself. */
export async function first<T>(query: PromiseLike<T[]>): Promise<T | undefined> {
  return (await query)[0];
}
