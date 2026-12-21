/**
 * The app's Postgres: Lumen Lab's schema `lumen` in the Supabase project `vas`, through Drizzle and node-postgres. Not used
 * by the app yet; lib/db/index.ts still opens SQLite. When the calls are async, index.ts can become `export * from "./pg"`.
 *
 * SUPABASE_DB_URL is Supabase's transaction pooler (port 6543), made for many short-lived serverless connections: each
 * query or transaction borrows a server connection and gives it back, so nothing set with SET lasts past its transaction
 * and no prepared statements are kept (node-postgres prepares only queries given a name, and we never name them). Drizzle
 * names every table with its schema ("lumen"."courses"); search_path is set as well, for raw SQL.
 *
 * Why node-postgres and not postgres-js (tested on this project, Dec 20): postgres-js sends a query while another is still
 * running on the same connection (pipelining), and the transaction pooler then never answers some of them (9 selects on one
 * connection: 2 answers, then nothing); turning pipelining off breaks its transactions. And with prepared statements off,
 * postgres-js asks the server for the parameter types before each query with parameters, two round trips where
 * node-postgres takes one (161 ms against 83 ms from here). node-postgres sends one query at a time per connection.
 *
 * What differs from SQLite for the code that uses it: every query is awaited (no .all(), .get() or .run()); an update's or
 * delete's result has `rowCount` where SQLite had `changes`; `db.execute(sql)` gives `{ rows }`; raw `sql` that returns
 * bigint or numeric (count(*), sum) gives a string unless cast to int or mapped with Number; double precision comes back
 * rounded to 15 significant digits (Supabase's server sets extra_float_digits = 0); ordering by rowid becomes ordering by
 * `seq` (see pg-schema.ts). Scripts that change the schema or copy data use SUPABASE_DB_SESSION_URL instead.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./pg-schema";

function connect() {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) throw new Error("SUPABASE_DB_URL is not set (the Supabase transaction pooler, port 6543).");
  return new Pool({
    connectionString: url,
    // Encrypted. The pooler's certificate is signed by Supabase's own CA, which isn't in Node's list; checking it needs
    // that CA (Database settings, "SSL configuration") passed as `ca`.
    ssl: { rejectUnauthorized: false },
    max: Number(process.env.SUPABASE_DB_POOL ?? 5),
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
    options: "-c search_path=lumen",
  });
}

// One pool across Next.js hot reloads, as for SQLite in index.ts.
const g = globalThis as unknown as { __lumenPg?: Pool };
export const pool = (g.__lumenPg ??= connect());
export const db = drizzle(pool, { schema });
export type Db = typeof db;
export * from "./pg-schema";
