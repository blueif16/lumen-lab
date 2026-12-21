import { asc, getTableColumns } from "drizzle-orm";
import { calls, db } from "@/lib/db";
import { respond } from "@/lib/sessions";

export const dynamic = "force-dynamic";

const COLUMNS = Object.keys(getTableColumns(calls)) as (keyof typeof calls.$inferSelect)[];
/** A cell that starts like a formula would run as one in a spreadsheet, and an error message can start with anything. */
const cell = (v: string | number | null) => {
  if (typeof v !== "string") return v ?? "";
  return `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
};

/** The same calls as telemetry.jsonl, for a spreadsheet. */
export const GET = () => respond(async () => {
  const rows = await db.select().from(calls).orderBy(asc(calls.createdAt));
  return new Response([COLUMNS.join(","), ...rows.map((r) => COLUMNS.map((c) => cell(r[c])).join(","))].map((l) => `${l}\r\n`).join(""), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", "Content-Disposition": 'attachment; filename="learnease-calls.csv"' },
  });
});
