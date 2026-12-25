// Sends a PowerPoint to a running Lumen Lab the way the course page does (lib/client/uploads.ts: signed, straight to the
// bucket, then the import) and says how long each part took and what came of every slide.
//   npx tsx scripts/check-pptx.ts <base> [file.pptx]
// Without a file it makes a deck of three slides with a table, a chart, a picture and notes. It costs one import and a few
// calls to Haiku, and leaves the guest (marked, tests/remote.ts) and the course "Check: a PowerPoint".
import { readFileSync } from "node:fs";
import path from "node:path";
import { request } from "playwright";
import { makePptx } from "../tests/fixtures/make-pptx";
import { letIn } from "../tests/remote";

const [baseArg, file] = process.argv.slice(2);
if (!baseArg) throw new Error("npx tsx scripts/check-pptx.ts <base> [file.pptx]");
const base = baseArg.replace(/\/+$/, "");
const name = file ? path.basename(file) : "bread.pptx";
const data = file ? readFileSync(file) : await makePptx([
  { items: [{ kind: "title", lines: ["Why bread rises"] }, { kind: "body", lines: ["Yeast eats sugar and gives off gas", "Gluten holds the gas in"] }], notes: "Ask who has baked bread before." },
  { items: [{ kind: "title", lines: ["Warmth sets the speed"] }, { kind: "table", at: [100, 200, 600, 200], rows: [["Dough", "Time to double"], ["18 °C", "4 hours"], ["27 °C", "90 minutes"]] }] },
  { items: [{ kind: "title", lines: ["Gas made in the first hours"] }, { kind: "chart", at: [100, 180, 700, 320], series: "Gas", categories: ["1 h", "2 h", "3 h"], values: [2, 7, 9] }, { kind: "picture", at: [850, 180, 100, 100], alt: "A loaf" }] },
]);
const t0 = performance.now();
const say = (text: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${text}`);
const api = await request.newContext();
await letIn(api, base);
const post = async <T>(url: string, body: unknown): Promise<T> => {
  const r = await api.post(`${base}${url}`, { data: body });
  if (!r.ok()) throw new Error(`${url} answered ${r.status()}: ${(await r.text()).slice(0, 300)}`);
  return r.json() as Promise<T>;
};
const { id } = await post<{ id: string }>("/api/courses", { title: "Check: a PowerPoint" });
const route = `/api/courses/${id}/uploads`;
const signed = await post<{ uploads: { name: string; path: string; url: string }[] | null; skipped: string[] }>(`${route}/sign`, { files: [{ name, size: data.length }] });
if (signed.skipped.length) throw new Error(`Not taken: ${signed.skipped.join(", ")}`);
const type = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
if (signed.uploads) {
  const put = await api.put(signed.uploads[0].url, { data, headers: { "content-type": type } });
  if (!put.ok()) throw new Error(`The bucket answered ${put.status()}: ${(await put.text()).slice(0, 300)}`);
  say(`${(data.length / 1e6).toFixed(2)} MB in the bucket`);
  say(JSON.stringify(await post(route, { staged: [{ name, path: signed.uploads[0].path }] })));
} else {
  const r = await api.post(`${base}${route}`, { multipart: { files: { name, mimeType: type, buffer: data } } });
  say(`sent as a form: ${r.status()} ${(await r.text()).slice(0, 300)}`);
}
interface Seen { slides: { status: string; title: string; error?: string | null }[] }
let last = "", slides: Seen["slides"] = [];
for (const end = Date.now() + 280_000; Date.now() < end; await new Promise((r) => setTimeout(r, 1500))) {
  slides = ((await (await api.get(`${base}/api/courses/${id}`)).json()) as Seen).slides ?? [];
  const now = slides.map((s) => s.status).join(", ");
  if (now !== last) say((last = now));
  if (slides.length && slides.every((s) => s.status === "ready" || s.status === "failed")) break;
}
for (const s of slides) console.log(`${s.status.padEnd(8)} ${s.title}${s.error ? `: ${s.error}` : ""}`);
console.log(`${base}/courses/${id}`);
await api.dispose();
if (!slides.length || slides.some((s) => s.status !== "ready")) process.exitCode = 1;
