import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { getTableColumns, getTableName } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "./schema";

/** Everything local lives here. Tests set LEARNEASE_DATA_DIR to a temp folder. */
export const DATA_DIR = path.resolve(/* turbopackIgnore: true */ process.env.LEARNEASE_DATA_DIR ?? "data");

/**
 * Run once, right after a table is made, to carry over what the database had before it. The shelf: catalog courses added
 * before accounts are the install's own collection (docs/design/accounts.md, "The data that was there before").
 */
const FILL: Record<string, string> = {
  shelf: `INSERT INTO "shelf" ("user_id", "course_id", "added_at") SELECT NULL, "id", "created_at" FROM "courses" WHERE "catalog" IS NOT NULL`,
};

function connect() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const sqlite = new Database(path.join(DATA_DIR, "learnease.db"));
  sqlite.pragma("journal_mode = WAL");
  return sqlite;
}

/** Prototype setup: create missing tables, columns and indexes from schema.ts, no migration files. */
function shape(sqlite: Database.Database) {
  for (const table of Object.values(schema) as SQLiteTable[]) {
    const name = getTableName(table);
    const config = getTableConfig(table);
    const isNew = !sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    const pk = config.primaryKeys[0]?.columns.map((c) => `"${c.name}"`);
    const cols = Object.values(getTableColumns(table));
    const def = (c: (typeof cols)[number]) => {
      const d = c.default as unknown;
      const value = d === undefined ? null : typeof d === "object" ? JSON.stringify(d) : typeof d === "boolean" ? Number(d) : d;
      const lit = value === null ? "" : ` DEFAULT ${typeof value === "number" ? value : `'${String(value).replace(/'/g, "''")}'`}`;
      return `"${c.name}" ${c.getSQLType()}${c.primary ? " PRIMARY KEY" : ""}${c.notNull && !c.primary ? " NOT NULL" : ""}${lit}`;
    };
    sqlite.exec(`CREATE TABLE IF NOT EXISTS "${name}" (${[...cols.map(def), ...(pk ? [`PRIMARY KEY (${pk.join(", ")})`] : [])].join(", ")})`);
    const have = new Set((sqlite.pragma(`table_info("${name}")`) as { name: string }[]).map((r) => r.name));
    for (const c of cols) if (!have.has(c.name)) sqlite.exec(`ALTER TABLE "${name}" ADD COLUMN ${def(c)}`);
    for (const { config: ix } of config.indexes) {
      const on = ix.columns.map((c) => `"${(c as (typeof cols)[number]).name}"`).join(", ");
      sqlite.exec(`CREATE ${ix.unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS "${ix.name}" ON "${name}" (${on})`);
    }
    if (isNew && FILL[name]) sqlite.exec(FILL[name]);
  }
}

// One connection across Next.js hot reloads, but its shape is checked on every load: a reload after schema.ts changed (a
// merge that adds a table or a column) makes them on the open database, which before kept its old shape until the server
// restarted (Dec 20: /library answered 500, "no such table: library"). With nothing missing it changes nothing.
const g = globalThis as unknown as { __learneaseSqlite?: Database.Database };
const sqlite = (g.__learneaseSqlite ??= connect());
shape(sqlite);
export const db = drizzle(sqlite, { schema });
export * from "./schema";

/**
 * A query's first row, or undefined when there is none: what better-sqlite3's `.get()` gave, on any driver. A select says
 * `.limit(1)` itself.
 */
export async function first<T>(query: PromiseLike<T[]>): Promise<T | undefined> {
  return (await query)[0];
}
