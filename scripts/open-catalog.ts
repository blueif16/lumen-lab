// Opens a course of our own (lib/catalog.ts) on a running site as a visitor does, so that its slides are read once, for
// everyone, before anybody comes: npx tsx scripts/open-catalog.ts <base> <slug>
// It says when every slide is ready. It costs what an upload of the same deck costs, and only the first time.
import { request } from "playwright";
import { letIn } from "../tests/remote";

const [baseArg, slug] = process.argv.slice(2);
if (!baseArg || !slug) throw new Error("npx tsx scripts/open-catalog.ts <base> <slug>");
const base = baseArg.replace(/\/+$/, ""), t0 = performance.now();
const say = (text: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(0).padStart(4)} s  ${text}`);
const api = await request.newContext({ timeout: 120_000 });
await letIn(api, base);
const res = await api.post(`${base}/api/catalog/${slug}`);
if (!res.ok()) throw new Error(`${res.status()}: ${(await res.text()).slice(0, 300)}`);
const { id } = (await res.json()) as { id: string };
say(`${base}/courses/${id}`);
interface Seen { ready: boolean; slides: { order: number; status: string; error?: string | null }[] }
let last = "", seen: Seen | null = null;
for (const end = Date.now() + 540_000; Date.now() < end; await new Promise((r) => setTimeout(r, 3000))) {
  seen = (await (await api.get(`${base}/api/courses/${id}`)).json()) as Seen;
  const n = (status: string) => seen!.slides.filter((s) => s.status === status).length;
  const now = `${n("ready")} of ${seen.slides.length} slides ready${n("failed") ? `, ${n("failed")} failed` : ""}${seen.ready ? ", can be studied" : ""}`;
  if (now !== last) say((last = now));
  if (seen.ready) break;
}
await api.dispose();
if (!seen?.ready || seen.slides.some((s) => s.status === "failed")) process.exitCode = 1;
