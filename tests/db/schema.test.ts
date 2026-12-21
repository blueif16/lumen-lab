// The migrations in drizzle/ build exactly the tables lib/db/schema.ts describes: change the schema, then `pnpm db:generate`.
// Checked on the test's own Postgres (PGlite), migrated as every test database is.
import { getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

const { db } = await import("../../lib/db");
const schema = await import("../../lib/db/schema");

const tables = Object.values(schema).filter((t) => is(t, PgTable)) as PgTable[];
type Col = { table_name: string; column_name: string; data_type: string; is_nullable: string };

describe("the migrations", () => {
  it("make the tables schema.ts has, and no others", async () => {
    const { rows } = await db.execute<{ name: string }>(sql`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'lumen' AND table_name <> '__drizzle_migrations' ORDER BY 1`);
    expect(rows.map((r) => r.name)).toEqual(tables.map((t) => getTableName(t)).sort());
  });

  it("give every table the columns schema.ts has, with its types and nulls", async () => {
    const { rows } = await db.execute<Col>(sql`SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'lumen'`);
    const pgType = (t: string) => ({ "bigint[]": "ARRAY" })[t] ?? t;
    for (const t of tables) {
      const have = rows.filter((r) => r.table_name === getTableName(t)).map((r) => ({ name: r.column_name, type: r.data_type, notNull: r.is_nullable === "NO" }));
      const want = Object.values(getTableColumns(t)).map((c) => ({ name: c.name, type: pgType(c.getSQLType()), notNull: c.notNull || c.primary }));
      expect(have.sort((a, b) => a.name.localeCompare(b.name)), getTableName(t)).toEqual(want.sort((a, b) => a.name.localeCompare(b.name)));
    }
  });

  it("make the indexes and unique rules schema.ts names", async () => {
    const { rows } = await db.execute<{ name: string }>(sql`SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'lumen'`);
    const names = new Set(rows.map((r) => r.name));
    for (const t of tables) {
      const config = getTableConfig(t);
      for (const ix of config.indexes) expect(names, `${getTableName(t)}: ${ix.config.name}`).toContain(ix.config.name);
      for (const u of config.uniqueConstraints) expect(names, `${getTableName(t)}: ${u.name}`).toContain(u.name);
    }
  });
});
