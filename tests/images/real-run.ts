// The real run, through resolveImage: the generated pictures against our image service, the web ones against Exa's search.
//   LEARNEASE_DATA_DIR=/home/ran/learnEASE-wt/data-board-webimg pnpm exec tsx --env-file=.env.local tests/images/real-run.ts [web|generated|all] [session]
// A generated picture asked for again in a session is the one it has, so give a new session id to make it again.
// Prints each one's time and what it became; for a search, the pages it found, how many pictures each had, and the pick.
import { eq } from "drizzle-orm";
import { DEV_BOARD, DEV_SESSION, ensureDevSession, GENERATED, WEB } from "../../app/dev/images/specs";
import type { WidgetSpec } from "../../lib/board/types";
import { db, images } from "../../lib/db";
import { resolveImage } from "../../lib/images/resolve";
import { imageKey } from "../../lib/images/store";
import { findOnWeb } from "../../lib/images/web";

const only = process.argv[2] || "web";
const sessionId = process.argv[3] || DEV_SESSION;
await ensureDevSession(sessionId);
const specs = only === "generated" ? GENERATED : only === "web" ? WEB : [...GENERATED, ...WEB];
const t0 = Date.now();

async function one(spec: WidgetSpec): Promise<string[]> {
  const data = spec.data as { source: string; query?: string; url?: string };
  const out = [`\n== ${spec.title} (${data.source}${data.query ? `, "${data.query}"` : data.url ? ", by address" : ""})`];
  const start = Date.now();
  try {
    if (data.query) {
      // The search itself, to see what it returned (resolveImage does the same and keeps the answer).
      const found = await findOnWeb(data.query);
      out.push(`  search ${Date.now() - start} ms, ${found.results.length} pages`);
      for (const [i, r] of found.results.entries()) {
        out.push(`    ${i + 1}. ${r.title.slice(0, 70)}  ${r.url}`);
        out.push(`       og: ${r.image ?? "-"}  pictures: ${r.images.length} (${r.images.filter((p) => p.alt).length} with alt)`);
      }
      for (const t of found.tried) out.push(`    ${t.loads ? "loads " : "FAILS "} ${t.url.slice(0, 110)}  (${t.why})`);
      out.push(`  picked (${Date.now() - start} ms with the checks): ${found.url}\n    from ${found.link}\n    because: ${found.why}`);
    }
    const s2 = Date.now();
    const made = await resolveImage(spec, { sessionId, boardId: DEV_BOARD });
    const d = made.data as { source: string; url?: string; link?: string; asset?: string };
    if (d.source === "web") out.push(`  resolveImage ${Date.now() - s2} ms -> url ${d.url}  link ${d.link ?? "-"}`);
    else {
      const row = (await db.select().from(images).where(eq(images.id, d.asset!)).limit(1))[0]!;
      out.push(`  ${row.id} ${row.model} made in ${(row.ms ?? 0) / 1000}s, ${row.width}x${row.height}, ${Math.round((row.bytes ?? 0) / 1024)} KB, ${imageKey(row.id)}`);
    }
  } catch (e) {
    out.push(`  FAILED after ${Date.now() - start} ms: ${(e as Error).message}`);
  }
  return out;
}

const all = await Promise.all(specs.map(one));
for (const lines of all) console.log(lines.join("\n"));
console.log(`\nall done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
