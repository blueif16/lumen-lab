// Who the people in the database are: real people, our checks, or not known. It counts guests and accounts, and the study
// sessions, boards and courses they own, for each of the three:
//   real people:  made since the checks mark their guests (users.before_mark false), with no mark;
//   checks:       a guest marked with its run's label (users.check_run, lib/account/check.ts), one line per run;
//   not known:    made before the mark (before_mark true): whether a check made them isn't known, so they aren't guessed.
// Sessions, boards and courses with no owner at all (the install's own, from before accounts) have a line of their own.
// It only reads; nothing is changed or deleted.
//
//   pnpm tsx scripts/guests.ts             our own Postgres (DATABASE_URL, .env.local)
//   pnpm tsx scripts/guests.ts --supabase  Supabase (SUPABASE_DB_SESSION_URL): production's
import { existsSync } from "node:fs";
import path from "node:path";
import { connectTo, dbTarget } from "./db-target";

const ENV = path.resolve(import.meta.dirname, "../.env.local");
if (existsSync(ENV)) process.loadEnvFile(ENV);

type Kind = "real" | "check" | "unknown" | "none";
interface Row { kind: Kind; run: string | null; what: "guests" | "accounts" | "sessions" | "boards" | "courses"; n: number; first: number | null }

// Each owner's kind, and its run's label. An owner id with no person behind it counts as not known.
const KIND = `CASE WHEN u.check_run IS NOT NULL THEN 'check' WHEN u.before_mark OR u.id IS NULL THEN 'unknown' ELSE 'real' END`;
const QUERIES = {
  people: `SELECT ${KIND} AS kind, u.check_run AS run, CASE WHEN u.guest THEN 'guests' ELSE 'accounts' END AS what,
             count(*)::int AS n, min(u.created_at) AS first
           FROM lumen.users u GROUP BY 1, 2, 3`,
  sessions: `SELECT CASE WHEN s.owner_id IS NULL THEN 'none' ELSE ${KIND} END AS kind, u.check_run AS run, 'sessions' AS what,
               count(*)::int AS n, min(s.created_at) AS first
             FROM lumen.sessions s LEFT JOIN lumen.users u ON u.id = s.owner_id GROUP BY 1, 2`,
  boards: `SELECT CASE WHEN s.owner_id IS NULL THEN 'none' ELSE ${KIND} END AS kind, u.check_run AS run, 'boards' AS what,
             count(*)::int AS n, min(b.created_at) AS first
           FROM lumen.boards b LEFT JOIN lumen.sessions s ON s.id = b.session_id LEFT JOIN lumen.users u ON u.id = s.owner_id GROUP BY 1, 2`,
  // Catalog courses are everyone's, so only the ones people made.
  courses: `SELECT CASE WHEN c.owner_id IS NULL THEN 'none' ELSE ${KIND} END AS kind, u.check_run AS run, 'courses' AS what,
              count(*)::int AS n, min(c.created_at) AS first
            FROM lumen.courses c LEFT JOIN lumen.users u ON u.id = c.owner_id WHERE c.catalog IS NULL GROUP BY 1, 2`,
};

async function main() {
  const target = dbTarget();
  const client = await connectTo(target);
  const rows: Row[] = [];
  try {
    for (const q of Object.values(QUERIES)) for (const r of (await client.query<Row>(q)).rows) rows.push({ ...r, first: r.first == null ? null : Number(r.first) });
  } finally {
    await client.end();
  }

  const COLUMNS = ["guests", "accounts", "sessions", "boards", "courses"] as const;
  const sum = (pick: (r: Row) => boolean) => COLUMNS.map((c) => rows.filter((r) => r.what === c && pick(r)).reduce((n, r) => n + r.n, 0));
  const runs = [...new Set(rows.filter((r) => r.kind === "check").map((r) => r.run!))]
    .map((run) => ({ run, first: Math.min(...rows.filter((r) => r.run === run && r.first != null).map((r) => r.first!)) }))
    .sort((a, b) => a.first - b.first);
  const lines: [string, number[]][] = [
    ["real people", sum((r) => r.kind === "real")],
    [`checks (${runs.length} run${runs.length === 1 ? "" : "s"})`, sum((r) => r.kind === "check")],
    ...runs.map(({ run }): [string, number[]] => [`  ${run}`, sum((r) => r.kind === "check" && r.run === run)]),
    ["not known: from before the mark", sum((r) => r.kind === "unknown")],
    ["no owner: the install's own", sum((r) => r.kind === "none")],
  ];
  const width = Math.max(...lines.map(([name]) => name.length));
  const cell = (x: number | string) => String(x).padStart(10);
  console.log(`${target.name}, ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`);
  console.log(`${"".padEnd(width)}${COLUMNS.map(cell).join("")}`);
  for (const [name, counts] of lines) console.log(`${name.padEnd(width)}${counts.map(cell).join("")}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
