// Which Postgres a database script works on, said out loud: our own (DATABASE_URL, local dev) unless it is given --supabase,
// or runs on Vercel, where it is Supabase's session pooler (SUPABASE_DB_SESSION_URL, port 5432: the transaction pooler can't
// hold a migration's transaction together).
import { Client } from "pg";

export function dbTarget(argv = process.argv.slice(2)): { url: string; name: string; ssl: boolean } {
  const supabase = argv.includes("--supabase") || !!process.env.VERCEL;
  const url = supabase ? process.env.SUPABASE_DB_SESSION_URL : process.env.DATABASE_URL;
  if (!url) throw new Error(supabase ? "Set SUPABASE_DB_SESSION_URL (Supabase's session pooler, port 5432)." : "Set DATABASE_URL (our own Postgres, see .env.example), or pass --supabase.");
  const { hostname, port, pathname } = new URL(url);
  return { url, name: `${supabase ? "Supabase" : "local"} ${hostname}:${port || 5432}${pathname}`, ssl: supabase };
}

export async function connectTo(target: ReturnType<typeof dbTarget>): Promise<Client> {
  // Supabase's certificate is signed by its own CA, which isn't in Node's list (see lib/db/index.ts).
  const client = new Client({ connectionString: target.url, ...(target.ssl && { ssl: { rejectUnauthorized: false } }) });
  await client.connect();
  return client;
}
