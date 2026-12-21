import { asc } from "drizzle-orm";
import { calls, db } from "@/lib/db";
import { respond } from "@/lib/sessions";

export const dynamic = "force-dynamic";

/** One CallRecord per line, oldest first. */
export const GET = () => respond(async () => {
  const rows = await db.select().from(calls).orderBy(asc(calls.createdAt));
  return new Response(rows.map((r) => `${JSON.stringify(r)}\n`).join(""), {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
});
