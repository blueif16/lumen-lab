/**
 * Replaces the rows of Supabase's schema `lumen` with those of our own Postgres (DATABASE_URL, local dev), so production
 * starts from the data we have here. In one transaction: every `lumen` table but __drizzle_migrations is emptied and filled
 * from a data-only pg_dump, its sequences set as they are here; a failure leaves Supabase as it was. Nothing outside
 * `lumen` is touched, and files are copied by scripts/copy-data-to-bucket.ts.
 *
 *   pnpm tsx --env-file=.env.local scripts/copy-db-to-supabase.ts [--dry]
 *
 * pg_dump and psql run in the dev database's container (PG_CONTAINER, default lumen-db, Postgres 18): a pg_dump older than
 * the server refuses to dump it. Both sides must have the same migrations applied (pnpm db:migrate, and --supabase); it
 * stops otherwise. Afterwards it counts every table's rows on both sides.
 */
import { spawnSync } from "node:child_process";
import { Client } from "pg";
import { connectTo, dbTarget } from "./db-target";

const SCHEMA = "lumen";
const CONTAINER = process.env.PG_CONTAINER ?? "lumen-db";
const dry = process.argv.includes("--dry");

async function state(client: Client) {
  const migrations = (await client.query<{ hash: string }>(`SELECT hash FROM "${SCHEMA}"."__drizzle_migrations" ORDER BY id`)).rows.map((r) => r.hash);
  const tables = (await client.query<{ name: string }>(
    `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relkind = 'r' ORDER BY 1`, [SCHEMA],
  )).rows.map((r) => r.name);
  const counts = new Map<string, number>();
  for (const t of tables) counts.set(t, (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "${SCHEMA}"."${t}"`)).rows[0].n);
  return { migrations, counts };
}

async function main() {
  const localUrl = process.env.DATABASE_URL;
  const supabaseUrl = process.env.SUPABASE_DB_SESSION_URL;
  if (!localUrl || !supabaseUrl) throw new Error("Set DATABASE_URL (our own Postgres) and SUPABASE_DB_SESSION_URL (Supabase's session pooler).");
  const local = await connectTo(dbTarget([]));
  const supabase = await connectTo(dbTarget(["--supabase"]));
  try {
    const [here, there] = [await state(local), await state(supabase)];
    if (here.migrations.join() !== there.migrations.join()) {
      throw new Error(`the migrations differ: ${here.migrations.length} here, ${there.migrations.length} on Supabase; run pnpm db:migrate (--supabase) first`);
    }

    const u = new URL(localUrl);
    const dump = spawnSync("docker", ["exec", "-e", "PGPASSWORD", CONTAINER, "pg_dump", "-h", "127.0.0.1", "-p", u.port || "5432",
      "-U", decodeURIComponent(u.username), "-d", u.pathname.slice(1), "--data-only", `--schema=${SCHEMA}`,
      `--exclude-table=${SCHEMA}.__drizzle_migrations`, "--no-owner", "--no-privileges"],
    { env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password) }, maxBuffer: 1 << 30 });
    if (dump.status !== 0) throw new Error(`pg_dump failed: ${dump.stderr.toString().slice(0, 400)}`);
    const body = dump.stdout.toString();
    const tables = [...body.matchAll(new RegExp(`^COPY ${SCHEMA}\\.(\\w+) `, "gm"))].map((m) => m[1]);
    const missing = [...here.counts.keys()].filter((t) => t !== "__drizzle_migrations" && !tables.includes(t));
    if (missing.length) throw new Error(`the dump lacks ${missing.join(", ")}`);
    console.log(`dump of ${SCHEMA}: ${(body.length / 1e6).toFixed(1)} MB, ${tables.length} tables`);
    if (dry) return;

    const script = `\\set ON_ERROR_STOP on\nBEGIN;\nTRUNCATE ${tables.map((t) => `${SCHEMA}."${t}"`).join(", ")};\n${body}\nCOMMIT;\n`;
    const load = spawnSync("docker", ["exec", "-i", "-e", "PGURL", CONTAINER, "sh", "-c", 'psql "$PGURL" -q -X -o /dev/null -f -'],
      { input: script, env: { ...process.env, PGURL: supabaseUrl }, maxBuffer: 1 << 28 });
    if (load.status !== 0) throw new Error(`loading into Supabase failed, nothing changed there: ${load.stderr.toString().replace(/postgres(ql)?:\/\/\S+/g, "<url>").slice(0, 600)}`);

    const after = await state(supabase);
    const now = await state(local);
    let same = true;
    console.log(`${"table".padEnd(22)}${"here".padStart(8)}${"Supabase".padStart(10)}`);
    for (const [t, n] of now.counts) {
      const m = after.counts.get(t);
      if (m !== n) same = false;
      console.log(`${t.padEnd(22)}${String(n).padStart(8)}${String(m ?? "-").padStart(10)}${m === n ? "" : "  differs"}`);
    }
    // Rows the dev server wrote after the dump differ here; run it again to take them.
    console.log(same ? "every table has the same number of rows on both sides" : "some tables differ (the dev server may have written since the dump)");
    if (!same) process.exitCode = 1;
  } finally {
    await local.end();
    await supabase.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
