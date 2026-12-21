/**
 * Applies the Postgres migrations in drizzle/ to Lumen Lab's schema `lumen` (Supabase project `vas`), all pending ones in
 * one transaction, and lists what `lumen` then holds. The record of what was applied is lumen.__drizzle_migrations, so
 * nothing outside `lumen` is touched (the project's own `drizzle` schema belongs to the other app).
 *
 *   pnpm db:migrate              uses SUPABASE_DB_SESSION_URL from .env.local (the session pooler, port 5432)
 *   DATABASE_URL=... pnpm db:migrate
 */
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const SCHEMA = "lumen";

async function main() {
  const url = process.env.DATABASE_URL ?? process.env.SUPABASE_DB_SESSION_URL;
  if (!url) throw new Error("Set SUPABASE_DB_SESSION_URL (or DATABASE_URL).");
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await migrate(drizzle(client), {
      migrationsFolder: path.resolve(import.meta.dirname, "../drizzle"),
      migrationsSchema: SCHEMA,
      migrationsTable: "__drizzle_migrations",
    });
    const applied = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${SCHEMA}"."__drizzle_migrations"`);
    const tables = await client.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relkind = 'r' ORDER BY c.relname`,
      [SCHEMA],
    );
    console.log(`${SCHEMA}: ${applied.rows[0].n} migration(s) applied, ${tables.rowCount} tables`);
    console.log(tables.rows.map((t) => `  ${t.name}`).join("\n"));
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
