import { defineConfig } from "drizzle-kit";

/**
 * Postgres migrations for Lumen Lab's own schema `lumen` in the Supabase project `vas`, which another app shares: drizzle-kit
 * only looks at `lumen` (schemaFilter), and its record of applied migrations is kept there too instead of in a `drizzle`
 * schema of its own. `pnpm db:generate` writes drizzle/<n>_*.sql from lib/db/pg-schema.ts; `pnpm db:migrate` applies them.
 * The session pooler (port 5432) is used for both: the transaction pooler can't hold a migration's transaction together.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/db/pg-schema.ts",
  out: "./drizzle",
  schemaFilter: ["lumen"],
  migrations: { schema: "lumen", table: "__drizzle_migrations" },
  dbCredentials: { url: process.env.SUPABASE_DB_SESSION_URL ?? "" },
  strict: true,
  verbose: true,
});
