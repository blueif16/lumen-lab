/**
 * Copies every row of a LearnEase SQLite file into Postgres schema `lumen` (plan step 8), replacing what `lumen` held:
 * the tables are emptied and filled in one transaction, so a failure leaves them as they were. Nothing outside `lumen` is
 * touched. Run `pnpm db:migrate` first.
 *
 *   pnpm db:copy [path/to/learnease.db]     default: data-light next to this worktree, as scripts/deploy-fly.sh
 *
 * Postgres is SUPABASE_DB_SESSION_URL (or DATABASE_URL). The SQLite file is first copied with SQLite's backup API, so a
 * server using it can keep running. Values go over as SQLite holds them: ids are kept, JSON text is sent as written, the
 * boolean integers become booleans, `seq` is the row's rowid and the identity columns count on from the highest value.
 * Then it reads both sides back through Drizzle (schema.ts and pg-schema.ts) and checks that every row is the same, except
 * that REAL values come back from Supabase rounded to 15 significant digits (see below).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import Database from "better-sqlite3";
import { getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { PgTable, getTableConfig as pgTableConfig } from "drizzle-orm/pg-core";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { Client } from "pg";
import * as lite from "../lib/db/schema";
import * as pgs from "../lib/db/pg-schema";

const SCHEMA = "lumen";
/** Parents before the rows that point at them (nothing is enforced yet, but a later foreign key would need it). */
const ORDER: string[] = [
  "users", "logins", "courses", "shelf", "prefs", "slides", "packs", "maps", "map_units", "sessions", "events", "nodes",
  "answers", "lessons", "places", "trail", "calls", "boards", "board_things", "board_said", "board_jobs", "library", "images",
];
/** At most this many values, and about this many bytes, in one INSERT. */
const MAX_PARAMS = 20_000;
const MAX_BYTES = 8 * 1024 * 1024;

type Row = Record<string, unknown>;
type Pair = { name: string; lite: SQLiteTable; pg: PgTable; hasSeq: boolean };

function pairs(): Pair[] {
  const liteTables = new Map<string, SQLiteTable>(Object.values(lite).filter((t) => is(t, SQLiteTable)).map((t) => [getTableName(t), t as SQLiteTable]));
  const pgTables = new Map<string, PgTable>(Object.values(pgs).filter((t) => is(t, PgTable)).map((t) => [getTableName(t), t as PgTable]));
  const names = [...liteTables.keys()];
  const missing = [...names.filter((n) => !pgTables.has(n) || !ORDER.includes(n)), ...[...pgTables.keys()].filter((n) => !liteTables.has(n))];
  if (missing.length) throw new Error(`schema.ts, pg-schema.ts and ORDER don't name the same tables: ${missing.join(", ")}`);
  return ORDER.map((name) => {
    const l = liteTables.get(name)!, p = pgTables.get(name)!;
    const lc = Object.keys(getTableColumns(l)), pc = Object.keys(getTableColumns(p));
    const extra = pc.filter((k) => !lc.includes(k)), gone = lc.filter((k) => !pc.includes(k));
    if (gone.length || extra.some((k) => k !== "seq")) throw new Error(`${name}: columns differ (only in SQLite: ${gone}; only in Postgres: ${extra})`);
    return { name, lite: l, pg: p, hasSeq: extra.includes("seq") };
  });
}

/** The primary key's columns, to match rows across the two sides by property (Drizzle rows) or by name (raw rows). */
function keyOf(table: PgTable) {
  const composite = pgTableConfig(table).primaryKeys[0]?.columns.map((c) => c.name);
  const pk = Object.entries(getTableColumns(table)).filter(([, c]) => (composite ? composite.includes(c.name) : c.primary)).map(([prop, c]) => ({ prop, name: c.name }));
  if (!pk.length) throw new Error(`${getTableName(table)} has no primary key`);
  return { byProp: (row: Row) => JSON.stringify(pk.map((c) => row[c.prop])), byName: (row: Row) => JSON.stringify(pk.map((c) => row[c.name])), pk };
}

/** SQLite's raw rows as Postgres takes them: by column name, booleans as booleans, JSON as its text. */
function rawRows(sqlite: Database.Database, p: Pair): { columns: string[]; rows: Row[] } {
  const cols = Object.values(getTableColumns(p.lite));
  const columns = [...cols.map((c) => c.name), ...(p.hasSeq ? ["seq"] : [])];
  const raw = sqlite.prepare(`SELECT rowid AS "__rowid", * FROM "${p.name}" ORDER BY rowid`).all() as Row[];
  const rows = raw.map((r) => {
    const out: Row = {};
    for (const c of cols) {
      const v = r[c.name];
      out[c.name] = v === null || v === undefined ? null : c.dataType === "boolean" ? v === 1 || v === true : v;
    }
    if (p.hasSeq) out.seq = r.__rowid;
    return out;
  });
  return { columns, rows };
}

function batches(rows: Row[], width: number): Row[][] {
  const out: Row[][] = [];
  let cur: Row[] = [], bytes = 0;
  for (const row of rows) {
    const size = Object.values(row).reduce<number>((n, v) => n + (typeof v === "string" ? v.length : 8), 0);
    if (cur.length && ((cur.length + 1) * width > MAX_PARAMS || bytes + size > MAX_BYTES)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(row);
    bytes += size;
  }
  if (cur.length) out.push(cur);
  return out;
}

async function main() {
  const root = path.resolve(import.meta.dirname, "..");
  const from = path.resolve(process.argv[2] ?? path.join(root, "../data-light/learnease.db"));
  const url = process.env.DATABASE_URL ?? process.env.SUPABASE_DB_SESSION_URL;
  if (!url) throw new Error("Set SUPABASE_DB_SESSION_URL (or DATABASE_URL).");
  if (!fs.existsSync(from)) throw new Error(`No SQLite file at ${from}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-copy-"));
  const copy = path.join(tmp, "learnease.db");
  const source = new Database(from, { readonly: true, fileMustExist: true });
  await source.backup(copy);
  source.close();
  const sqlite = new Database(copy, { readonly: true });
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  console.log(`from ${from} (copied to ${copy})`);

  try {
    const tables = pairs();
    const data = new Map(tables.map((p) => [p.name, rawRows(sqlite, p)]));

    const started = Date.now();
    await client.query("BEGIN");
    try {
      await client.query(`TRUNCATE ${tables.map((p) => `"${SCHEMA}"."${p.name}"`).join(", ")} RESTART IDENTITY`);
      for (const p of tables) {
        const { columns, rows } = data.get(p.name)!;
        for (const batch of batches(rows, columns.length)) {
          const values = batch.map((_, r) => `(${columns.map((_, c) => `$${r * columns.length + c + 1}`).join(", ")})`);
          await client.query(
            `INSERT INTO "${SCHEMA}"."${p.name}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES ${values.join(", ")}`,
            batch.flatMap((row) => columns.map((c) => row[c])),
          );
        }
      }
      // The identity columns go on after the highest value copied, as SQLite's rowid would.
      const identity = await client.query<{ t: string; c: string }>(
        `SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = $1 AND is_identity = 'YES'`,
        [SCHEMA],
      );
      for (const { t, c } of identity.rows) {
        await client.query(`SELECT setval(pg_get_serial_sequence('"${SCHEMA}"."${t}"', '${c}'), COALESCE((SELECT max("${c}") FROM "${SCHEMA}"."${t}"), 0) + 1, false)`);
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    }
    console.log(`copied in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);

    // Both sides read back as the app reads them, row by row.
    const liteDb = drizzleSqlite(sqlite);
    const pgDb = drizzlePg(client);
    const report: string[] = [];
    let bad = 0, jsonSame = 0;
    console.log(`${"table".padEnd(14)} ${"sqlite".padStart(7)} ${"postgres".padStart(9)}  rows the same`);
    for (const p of tables) {
      const want = liteDb.select({ ...getTableColumns(p.lite), __rowid: sql<number>`rowid` }).from(p.lite).all() as Row[];
      const have = (await pgDb.select().from(p.pg)) as Row[];
      const key = keyOf(p.pg);
      const got = new Map(have.map((r) => [key.byProp(r), r]));
      // Supabase's server prints double precision with 15 significant digits (extra_float_digits = 0 in its configuration,
      // which a client can't change through the pooler). The value stored is exact; what comes back is it to 15 digits.
      const reals = Object.entries(getTableColumns(p.lite)).filter(([, c]) => c.getSQLType() === "real").map(([k]) => k);
      let same = 0, rounded = 0;
      for (const { __rowid, ...row } of want) {
        const expected: Row = p.hasSeq ? { ...row, seq: __rowid } : { ...row };
        for (const k of reals) {
          const v = expected[k];
          if (typeof v !== "number" || Number(v.toPrecision(15)) === v) continue;
          expected[k] = Number(v.toPrecision(15));
          rounded++;
        }
        if (isDeepStrictEqual(got.get(key.byProp(expected)), expected)) same++;
        else if (report.length < 10) report.push(`${p.name} ${key.byProp(expected)}: differs`);
      }
      // JSON is kept as written, byte for byte.
      const jsonCols = Object.values(getTableColumns(p.lite)).filter((c) => c.dataType === "json").map((c) => c.name);
      if (jsonCols.length) {
        const cols = [...key.pk.map((c) => `"${c.name}"`), ...jsonCols.map((n) => `"${n}"::text AS "${n}"`)].join(", ");
        const texts = new Map((await client.query<Row>(`SELECT ${cols} FROM "${SCHEMA}"."${p.name}"`)).rows.map((r) => [key.byName(r), r]));
        for (const r of data.get(p.name)!.rows) {
          const there = texts.get(key.byName(r));
          for (const n of jsonCols) {
            if ((there?.[n] ?? null) === r[n]) { jsonSame++; continue; }
            bad++;
            if (report.length < 10) report.push(`${p.name}.${n} ${key.byName(r)}: JSON text changed`);
          }
        }
      }
      const ok = want.length === have.length && same === want.length;
      if (!ok) bad++;
      console.log(`${p.name.padEnd(14)} ${String(want.length).padStart(7)} ${String(have.length).padStart(9)}  ${ok ? "yes" : `NO (${same} of ${want.length})`}${rounded ? `, ${rounded} REAL values back at 15 digits` : ""}`);
    }
    if (report.length) console.log(`\n${report.join("\n")}`);
    console.log(bad ? `\n${bad} problem(s)` : `\nevery row is the same on both sides; ${jsonSame} JSON values the same byte for byte`);
    if (bad) process.exitCode = 1;
  } finally {
    await client.end();
    sqlite.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
