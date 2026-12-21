/**
 * Copies every row of a LearnEase SQLite file (the database before Postgres) into schema `lumen`, replacing what `lumen`
 * held: the tables are emptied and filled in one transaction, so a failure leaves them as they were. Nothing outside `lumen`
 * is touched. Migrations are applied first.
 *
 *   pnpm db:copy [path/to/learnease.db]              our own Postgres (DATABASE_URL)
 *   pnpm db:copy [path/to/learnease.db] --supabase   Supabase (SUPABASE_DB_SESSION_URL)
 *   default file: data-light next to this worktree, as scripts/deploy-fly.sh
 *
 * The SQLite file is first copied with SQLite's backup API, so a server using it can keep running. What each column is comes
 * from lib/db/schema.ts. Values go over as SQLite holds them: ids are kept, JSON text is sent as written, the boolean
 * integers become booleans, `seq` is the row's rowid and the identity columns count on from the highest value. A column
 * SQLite never had gets its default (a board's turns are all over: turn_done is its turns). Then it reads Postgres back
 * through Drizzle and checks every row against SQLite's, except that double precision values come back from Supabase
 * rounded to 15 significant digits (see below).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import Database from "better-sqlite3";
import { getTableColumns, getTableName, is } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import { migrateWith } from "../lib/db/migrate";
import * as schema from "../lib/db/schema";
import { connectTo, dbTarget } from "./db-target";

const SCHEMA = "lumen";
/** Parents before the rows that point at them (nothing is enforced yet, but a later foreign key would need it). */
const ORDER: string[] = [
  "users", "logins", "courses", "shelf", "prefs", "slides", "packs", "maps", "map_units", "sessions", "events", "nodes",
  "answers", "lessons", "places", "trail", "calls", "boards", "board_things", "board_said", "board_jobs", "library", "images",
  "limits", "leases",
];
/** Columns SQLite never had that are worked out from the row. */
const FILL: Record<string, Record<string, (row: Row) => unknown>> = { boards: { turn_done: (r) => r.turns } };
/** At most this many values, and about this many bytes, in one INSERT. */
const MAX_PARAMS = 20_000;
const MAX_BYTES = 8 * 1024 * 1024;

type Row = Record<string, unknown>;
type Col = ReturnType<typeof getTableColumns<PgTable>>[string];
interface Table { name: string; pg: PgTable; cols: [string, Col][]; inSqlite: Set<string> | null }

function tablesOf(sqlite: Database.Database): Table[] {
  const pg = new Map<string, PgTable>(Object.values(schema).filter((t) => is(t, PgTable)).map((t) => [getTableName(t as PgTable), t as PgTable]));
  const missing = [...[...pg.keys()].filter((n) => !ORDER.includes(n)), ...ORDER.filter((n) => !pg.has(n))];
  if (missing.length) throw new Error(`schema.ts and ORDER don't name the same tables: ${missing.join(", ")}`);
  return ORDER.map((name) => {
    const there = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    const inSqlite = there ? new Set((sqlite.pragma(`table_info("${name}")`) as { name: string }[]).map((c) => c.name)) : null;
    return { name, pg: pg.get(name)!, cols: Object.entries(getTableColumns(pg.get(name)!)), inSqlite };
  });
}

/** The primary key's columns, to match rows across the two sides by property (Drizzle rows) or by name (raw rows). */
function keyOf(table: PgTable) {
  const composite = getTableConfig(table).primaryKeys[0]?.columns.map((c) => c.name);
  const pk = Object.entries(getTableColumns(table)).filter(([, c]) => (composite ? composite.includes(c.name) : c.primary)).map(([prop, c]) => ({ prop, name: c.name }));
  if (!pk.length) throw new Error(`${getTableName(table)} has no primary key`);
  return { byProp: (row: Row) => JSON.stringify(pk.map((c) => row[c.prop])), byName: (row: Row) => JSON.stringify(pk.map((c) => row[c.name])), pk };
}

/** SQLite's rows as Postgres takes them: by column name, booleans as booleans, JSON as its text. */
function rawRows(sqlite: Database.Database, t: Table): { columns: string[]; rows: Row[]; raw: Row[] } {
  if (!t.inSqlite) return { columns: [], rows: [], raw: [] };
  const fill = FILL[t.name] ?? {};
  const cols = t.cols.map(([, c]) => c).filter((c) => t.inSqlite!.has(c.name) || c.name in fill || (c.name === "seq" && !t.inSqlite!.has("seq")));
  const raw = sqlite.prepare(`SELECT rowid AS "__rowid", * FROM "${t.name}" ORDER BY rowid`).all() as Row[];
  const rows = raw.map((r) => {
    const out: Row = {};
    for (const c of cols) {
      if (c.name === "seq" && !t.inSqlite!.has("seq")) { out.seq = r.__rowid; continue; }
      if (!t.inSqlite!.has(c.name)) { out[c.name] = fill[c.name](r); continue; }
      const v = r[c.name];
      out[c.name] = v === null || v === undefined ? null : c.dataType === "boolean" ? v === 1 || v === true : v;
    }
    return out;
  });
  return { columns: cols.map((c) => c.name), rows, raw };
}

/** A SQLite row as Drizzle reads the Postgres one: by property, booleans and JSON parsed. Only the columns copied. */
function expectedOf(t: Table, copied: Row): Row {
  const out: Row = {};
  for (const [prop, c] of t.cols) {
    if (!(c.name in copied)) continue;
    const v = copied[c.name];
    out[prop] = v === null ? null : c.dataType === "json" ? JSON.parse(v as string) : v;
  }
  return out;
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
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const from = path.resolve(file ?? path.join(root, "../data-light/learnease.db"));
  const target = dbTarget();
  if (!fs.existsSync(from)) throw new Error(`No SQLite file at ${from}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-copy-"));
  const copy = path.join(tmp, "learnease.db");
  const source = new Database(from, { readonly: true, fileMustExist: true });
  await source.backup(copy);
  source.close();
  const sqlite = new Database(copy, { readonly: true });
  const client = await connectTo(target);
  console.log(`from ${from} (copied to ${copy})\nto ${target.name}`);

  try {
    await migrateWith(client);
    const tables = tablesOf(sqlite);
    const data = new Map(tables.map((t) => [t.name, rawRows(sqlite, t)]));

    const started = Date.now();
    await client.query("BEGIN");
    try {
      await client.query(`TRUNCATE ${tables.map((t) => `"${SCHEMA}"."${t.name}"`).join(", ")} RESTART IDENTITY`);
      for (const t of tables) {
        const { columns, rows } = data.get(t.name)!;
        for (const batch of batches(rows, columns.length)) {
          const values = batch.map((_, r) => `(${columns.map((_, c) => `$${r * columns.length + c + 1}`).join(", ")})`);
          await client.query(
            `INSERT INTO "${SCHEMA}"."${t.name}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES ${values.join(", ")}`,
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

    // Postgres read back as the app reads it, row by row.
    const pgDb = drizzle(client);
    const report: string[] = [];
    let bad = 0, jsonSame = 0;
    console.log(`${"table".padEnd(14)} ${"sqlite".padStart(7)} ${"postgres".padStart(9)}  rows the same`);
    for (const t of tables) {
      const { rows } = data.get(t.name)!;
      const have = (await pgDb.select().from(t.pg)) as Row[];
      const key = keyOf(t.pg);
      const got = new Map(have.map((r) => [key.byProp(r), r]));
      // Supabase's server prints double precision with 15 significant digits (extra_float_digits = 0 in its configuration,
      // which a client can't change through the pooler). The value stored is exact; what comes back is it to 15 digits.
      // Our own Postgres gives them back exactly.
      const doubles = target.ssl ? t.cols.filter(([, c]) => c.getSQLType() === "double precision").map(([k]) => k) : [];
      let same = 0, rounded = 0;
      for (const copied of rows) {
        const expected = expectedOf(t, copied);
        for (const k of doubles) {
          const v = expected[k];
          if (typeof v !== "number" || Number(v.toPrecision(15)) === v) continue;
          expected[k] = Number(v.toPrecision(15));
          rounded++;
        }
        const row = got.get(key.byProp(expected));
        const picked = row && Object.fromEntries(Object.keys(expected).map((k) => [k, row[k]]));
        if (isDeepStrictEqual(picked, expected)) same++;
        else if (report.length < 10) report.push(`${t.name} ${key.byProp(expected)}: differs`);
      }
      // JSON is kept as written, byte for byte.
      const jsonCols = t.cols.filter(([, c]) => c.dataType === "json" && rows[0] && c.name in rows[0]).map(([, c]) => c.name);
      if (jsonCols.length) {
        const cols = [...key.pk.map((c) => `"${c.name}"`), ...jsonCols.map((n) => `"${n}"::text AS "${n}"`)].join(", ");
        const texts = new Map((await client.query<Row>(`SELECT ${cols} FROM "${SCHEMA}"."${t.name}"`)).rows.map((r) => [key.byName(r), r]));
        for (const r of rows) {
          const there = texts.get(key.byName(r));
          for (const n of jsonCols) {
            if ((there?.[n] ?? null) === r[n]) { jsonSame++; continue; }
            bad++;
            if (report.length < 10) report.push(`${t.name}.${n} ${key.byName(r)}: JSON text changed`);
          }
        }
      }
      const ok = rows.length === have.length && same === rows.length;
      if (!ok) bad++;
      const note = t.inSqlite ? (rounded ? `, ${rounded} double values back at 15 digits` : "") : " (not in the SQLite file)";
      console.log(`${t.name.padEnd(14)} ${String(rows.length).padStart(7)} ${String(have.length).padStart(9)}  ${ok ? "yes" : `NO (${same} of ${rows.length})`}${note}`);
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
