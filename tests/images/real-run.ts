// The real run: three generated pictures and three web searches through resolveImage, against our image service and Commons.
//   LEARNEASE_DATA_DIR=/home/ran/learnEASE-wt/data-board-images pnpm exec tsx tests/images/real-run.ts [generated|web|all] [session]
// The same picture asked for again in a session is the one it has, so give a new session id to make or search again.
// Prints each one's time, size and file, and for the web ones what Commons returned and why each was kept or dropped.
import { eq } from "drizzle-orm";
import { DEV_BOARD, DEV_SESSION, ensureDevSession, GENERATED, WEB } from "../../app/dev/images/specs";
import { db, images } from "../../lib/db";
import { resolveImage } from "../../lib/images/resolve";
import { fileOf } from "../../lib/images/store";
import type { Candidate } from "../../lib/images/commons";

const only = process.argv[2];
const sessionId = process.argv[3] || DEV_SESSION;
ensureDevSession(sessionId);
const specs = only === "generated" ? GENERATED : only === "web" ? WEB : [...GENERATED, ...WEB];
const t0 = Date.now();
const results = await Promise.allSettled(specs.map(async (spec) => {
  const start = Date.now();
  const stages: string[] = [];
  const made = await resolveImage(spec, { sessionId, boardId: DEV_BOARD }, (p) => stages.push(`${p.stage}@${((Date.now() - start) / 1000).toFixed(1)}s`));
  const asset = (made.data as { asset: string }).asset;
  const row = db.select().from(images).where(eq(images.id, asset)).get()!;
  return { spec, row, wall: (Date.now() - start) / 1000, stages };
}));
for (const [i, r] of results.entries()) {
  const spec = specs[i];
  console.log(`\n== ${spec.title} (${(spec.data as { source: string }).source})`);
  if (r.status === "rejected") {
    console.log("  FAILED:", (r.reason as Error).message);
    continue;
  }
  const { row, wall, stages } = r.value;
  console.log(`  ${row.id}  ${row.model}  made in ${(row.ms ?? 0) / 1000}s (wall ${wall.toFixed(1)}s, ${stages.join(", ")})`);
  console.log(`  ${row.width}x${row.height}  ${Math.round((row.bytes ?? 0) / 1024)} KB  ${fileOf(row.id)}`);
  if (row.credit) console.log(`  credit: ${row.credit.author} · ${row.credit.licence} · ${row.credit.page}`);
  for (const c of (row.candidates ?? []) as Candidate[]) console.log(`    ${c.kept ? "kept" : "drop"} #${c.rank + 1} ${c.file} [${c.licence}] ${c.width}x${c.height}: ${c.why}`);
}
console.log(`\nall done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
