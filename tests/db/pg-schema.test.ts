// lib/db/pg-schema.ts has to stay the same as lib/db/schema.ts, table by table and column by column, so the app reads and
// writes the same values from Postgres as from SQLite. Change one, change the other, then `pnpm db:generate`.
import { getTableColumns, getTableName, is, type Column } from "drizzle-orm";
import { PgTable, getTableConfig as pgConfig } from "drizzle-orm/pg-core";
import { SQLiteTable, getTableConfig as liteConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import * as pgs from "../../lib/db/pg-schema";
import * as lite from "../../lib/db/schema";

const liteTables = new Map(Object.values(lite).filter((t) => is(t, SQLiteTable)).map((t) => [getTableName(t), t as SQLiteTable]));
const pgTables = new Map(Object.values(pgs).filter((t) => is(t, PgTable)).map((t) => [getTableName(t), t as PgTable]));
/** The tables that order by rowid in SQLite, and so have `seq` in Postgres. */
const WITH_SEQ = ["sessions", "events", "lessons", "boards", "board_things", "board_said", "library"];

/** The Postgres type each SQLite column has to have. */
function pgTypeFor(c: Column): string[] {
  if (c.dataType === "boolean") return ["boolean"];
  if (c.dataType === "json") return ["json"];
  const type = c.getSQLType();
  if (type === "integer") return ["integer", "bigint"];
  if (type === "real") return ["double precision"];
  return ["text"];
}

describe("pg-schema.ts", () => {
  it("has the same tables as schema.ts", () => {
    expect([...pgTables.keys()].sort()).toEqual([...liteTables.keys()].sort());
  });

  for (const [name, l] of liteTables) {
    it(`${name}: the same columns, keys and indexes`, () => {
      const p = pgTables.get(name)!;
      const lc = getTableColumns(l), pc = getTableColumns(p);
      expect(Object.keys(pc).filter((k) => !(k in lc))).toEqual(WITH_SEQ.includes(name) ? ["seq"] : []);
      for (const [key, c] of Object.entries(lc)) {
        const q = pc[key];
        expect(q, `${name}.${key}`).toBeDefined();
        expect({ name: q.name, notNull: q.notNull, primary: q.primary, default: q.default }, `${name}.${key}`)
          .toEqual({ name: c.name, notNull: c.notNull, primary: c.primary, default: c.default });
        expect(pgTypeFor(c), `${name}.${key}`).toContain(q.getSQLType());
        // Milliseconds since 1970 don't fit in a 32-bit integer.
        if (/_at$/.test(c.name) && c.getSQLType() === "integer") expect(q.getSQLType(), `${name}.${key}`).toBe("bigint");
      }
      const lk = liteConfig(l), pk = pgConfig(p);
      expect(pk.primaryKeys.map((k) => k.columns.map((c) => c.name))).toEqual(lk.primaryKeys.map((k) => k.columns.map((c) => c.name)));
      const ix = (list: { config: { name?: string; unique: boolean; columns: unknown[] } }[]) =>
        list.map(({ config }) => ({ name: config.name, unique: config.unique, on: config.columns.map((c) => (c as Column).name) }));
      expect(ix(pk.indexes)).toEqual(ix(lk.indexes));
    });
  }
});
