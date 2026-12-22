// Prints who left their email on the front page (lib/mailing-list.ts), the oldest first: the address and the day. It only reads.
//
//   pnpm tsx scripts/mailing-list.ts             our own Postgres (DATABASE_URL, .env.local)
//   pnpm tsx scripts/mailing-list.ts --supabase  Supabase (SUPABASE_DB_SESSION_URL): production's
import { existsSync } from "node:fs";
import path from "node:path";
import { connectTo, dbTarget } from "./db-target";

const ENV = path.resolve(import.meta.dirname, "../.env.local");
if (existsSync(ENV)) process.loadEnvFile(ENV);

async function main() {
  const target = dbTarget();
  const client = await connectTo(target);
  try {
    const { rows } = await client.query<{ email: string; created_at: string }>("SELECT email, created_at FROM lumen.mailing_list ORDER BY created_at");
    for (const r of rows) console.log(`${r.email}\t${new Date(Number(r.created_at)).toISOString().slice(0, 10)}`);
    console.error(`${target.name}: ${rows.length} on the list`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
