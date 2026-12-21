/**
 * Applies the Postgres migrations in drizzle/ to schema `lumen`, all pending ones in one transaction, and lists what `lumen`
 * then holds. Local dev and tests also do this by themselves on start (lib/db/index.ts); production does it as a deploy step.
 * Only a production build migrates (vercel.json's buildCommand checks VERCEL_ENV): a preview shares production's schema and
 * runs on it as it is, so a preview of a new migration needs that migration applied first, by hand, with --supabase.
 *
 *   pnpm db:migrate               our own Postgres (DATABASE_URL)
 *   pnpm db:migrate --supabase    Supabase (SUPABASE_DB_SESSION_URL); on Vercel it is always this
 */
import { migrateWith } from "../lib/db/migrate";
import { connectTo, dbTarget } from "./db-target";

const SCHEMA = "lumen";

async function main() {
  const target = dbTarget();
  const client = await connectTo(target);
  try {
    await migrateWith(client);
    const applied = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${SCHEMA}"."__drizzle_migrations"`);
    const tables = await client.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relkind = 'r' ORDER BY c.relname`,
      [SCHEMA],
    );
    console.log(`${target.name}, ${SCHEMA}: ${applied.rows[0].n} migration(s) applied, ${tables.rowCount} tables`);
    console.log(tables.rows.map((t) => `  ${t.name}`).join("\n"));
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
