// What a run with the real model still has to show about an outage (docs/design/outage.md), in about a minute: an import while
// the model is away, the moment it works again, the slides read again by the real model, and what GET /api/health says before
// and after. It has a database of its own in memory and writes nothing anywhere else. The model is "away" because a small
// server in between refuses for it, so nothing real is broken. It costs about ten small calls.
//
//   pnpm tsx --env-file=.env.local scripts/outage-check.ts [deck.html]
//
// With the plan over it says so and stops: the last line is then the provider's own refusal, as the app logs it.
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { onPglite } from "../lib/db/pglite";

const REAL = "https://api.anthropic.com";
let away = true;
const between = createServer(async (req, res) => {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  if (away) return void res.writeHead(402, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "billing_error", message: "The plan is over, says the check." } }));
  const answer = await fetch(`${REAL}${req.url!}`, { method: "POST", headers: Object.fromEntries(["content-type", "x-api-key", "authorization", "anthropic-version", "anthropic-beta"].flatMap((h) => (req.headers[h] ? [[h, String(req.headers[h])]] : []))), body: Buffer.concat(parts) })
    .catch(() => null);
  if (!answer) return void res.writeHead(502).end();
  res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "text/event-stream" });
  for await (const piece of answer.body as unknown as AsyncIterable<Uint8Array>) res.write(piece);
  res.end();
});
await new Promise<void>((up) => between.listen(0, "127.0.0.1", up));
process.env.MODEL_PROVIDER = "claude";
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(between.address() as AddressInfo).port}`;
process.env.LEARNEASE_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "lumen-outage-"));
process.env.STORAGE = "disk";
delete process.env.SERVICE_WEBHOOK_URL;
onPglite();

const { db, slides } = await import("../lib/db");
const { addUploads, ingestionDone } = await import("../lib/ingest/pipeline");
const { createCourse } = await import("../lib/ingest/courses");
const { getPack } = await import("../lib/ingest/pack");
const { isFallback } = await import("../lib/ingest/redigest");
const { runsSettled } = await import("../lib/jobs/run");
const { GET } = await import("../app/api/health/route");

const t0 = performance.now();
const say = (what: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${what}`);
const health = async () => { const res = await GET(new Request("http://localhost/api/health")); return `${res.status}, the model is ${(await res.json()).services.model.state}`; };
const read = async (id: string) => (await db.select().from(slides).where(eq(slides.courseId, id))).sort((a, b) => a.order - b.order);

const deck = process.argv[2] ?? "samples/heart-deck.html";
const { id } = await createCourse("Outage check");
await addUploads(id, [{ name: path.basename(deck), data: readFileSync(deck) }]);
await ingestionDone(id);
const before = await read(id);
say(`imported ${before.length} slides while it was away: ${before.filter(isFallback).length} have only their own words. Health: ${await health()}`);

away = false;
// A page asks every 20 s, and right after a failed call nobody asks at all (lib/service.ts). This check doesn't wait 20 s.
await new Promise((r) => setTimeout(r, 3_500));
await db.delete((await import("../lib/db")).leases);
say(`back. Health: ${await health()}`);
if ((await import("../lib/service")).known("model") !== "working") {
  say("The real model refuses too, so the rest can't be shown yet. Renew the plan and run this again.");
  process.exit(1);
}
const until = Date.now() + 90_000;
while (Date.now() < until && !(await getPack(id))!.json.summary.goal) await new Promise((r) => setTimeout(r, 500));
await runsSettled();
const after = await read(id);
say(`read again: ${after.filter((s, i) => isFallback(before[i]) && !isFallback(s)).length} of ${before.filter(isFallback).length} slides, and the course's goal is "${(await getPack(id))!.json.summary.goal}"`);
for (const [i, s] of after.slice(0, 3).entries()) {
  console.log(`\nSlide ${s.order}, before: ${before[i].digest!.summary}\nSlide ${s.order}, after:  ${s.digest!.summary}\n  Easily confused: ${s.digest!.likelyConfusions.join(" | ") || "nothing"}`);
}
process.exit(after.some(isFallback) ? 1 : 0);
