// Applies the migrations in drizzle/ to schema `lumen`. The record of what was applied is lumen.__drizzle_migrations, so
// nothing outside `lumen` is touched (the Supabase project's own `drizzle` schema belongs to the other app that shares it).
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Client, PoolClient } from "pg";

export const MIGRATIONS = {
  migrationsFolder: path.resolve(/* turbopackIgnore: true */ process.cwd(), "drizzle"),
  migrationsSchema: "lumen",
  migrationsTable: "__drizzle_migrations",
};

/**
 * Every pending migration, in one transaction. Two servers starting at once (or a script beside `next dev`) take turns: the
 * second finds nothing left to do. Needs a connection of its own for its session lock: a direct one or Supabase's session
 * pooler (port 5432), not the transaction pooler.
 */
export async function migrateWith(client: Client | PoolClient) {
  await client.query("SELECT pg_advisory_lock(hashtextextended('lumen:migrate', 0))");
  try {
    await migrate(drizzle(client), MIGRATIONS);
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtextextended('lumen:migrate', 0))");
  }
}
