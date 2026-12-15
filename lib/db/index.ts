import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { getTableColumns, getTableName } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "./schema";

/** Everything local lives here. Tests set LEARNEASE_DATA_DIR to a temp folder. */
export const DATA_DIR = path.resolve(/* turbopackIgnore: true */ process.env.LEARNEASE_DATA_DIR ?? "data");

function open() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const sqlite = new Database(path.join(DATA_DIR, "learnease.db"));
  sqlite.pragma("journal_mode = WAL");
  // Prototype setup: create missing tables and columns from schema.ts, no migration files.
  for (const table of Object.values(schema) as SQLiteTable[]) {
    const name = getTableName(table);
    const pk = getTableConfig(table).primaryKeys[0]?.columns.map((c) => `"${c.name}"`);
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
  }
  return drizzle(sqlite, { schema });
}

// One connection across Next.js hot reloads.
const g = globalThis as unknown as { __learneaseDb?: ReturnType<typeof open> };
export const db = (g.__learneaseDb ??= open());
export * from "./schema";
