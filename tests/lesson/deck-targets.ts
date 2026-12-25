// Reads the things he can point at off every slide of our own decks, as the page numbers them, into
// tests/fixtures/deck-targets.json. tests/lesson/kept.test.ts holds the lessons that come with the app against that list, so
// run this again when a deck in samples/ or the way things are numbered changes:
//   pnpm tsx tests/lesson/deck-targets.ts http://localhost:3111 heart=<course id> vlas=<course id>
// It opens a session of each course in a browser and listens to what the page asks lessons with. No lesson is written: the
// requests are answered here.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import type { Target } from "../../lib/types";
import { letIn } from "../remote";

const [base, ...pairs] = process.argv.slice(2);
const file = path.resolve(import.meta.dirname, "../fixtures/deck-targets.json");
const all: Record<string, { order: number; title: string; targets: Target[] }[]> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};

const browser = await chromium.launch();
try {
  for (const [catalog, courseId] of pairs.map((p) => p.split("="))) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await letIn(context, base);
    const made = await context.request.post(`${base}/api/sessions`, { data: { courseId } });
    const session = await made.json() as { id?: string; session?: { id: string } };
    const id = session.id ?? session.session!.id;
    const view = await (await context.request.get(`${base}/api/sessions/${id}/tree`)).json() as { nodes: { id: string; order: number; title: string; kind: string }[] };
    const slides = view.nodes.filter((n) => n.kind === "trunk").sort((a, b) => a.order - b.order);
    const found = new Map<string, Target[]>();
    const page = await context.newPage();
    await page.route(`**/api/sessions/${id}/lessons`, async (route) => {
      const { nodeId, targets } = route.request().postDataJSON() as { nodeId: string; targets: Target[] };
      found.set(nodeId, targets);
      await route.fulfill({ status: 503, json: { error: "Only listening." } });
    });
    await page.goto(`${base}/learn/${id}`);
    const next = page.getByRole("button", { name: "Next slide" });
    await next.waitFor();
    for (const slide of slides) {
      for (let i = 0; i < 40 && !found.has(slide.id); i++) await page.waitForTimeout(250);
      if (!found.has(slide.id)) console.error(`${catalog} ${slide.order}: the page asked for no lesson`);
      if (slide !== slides.at(-1)) await next.click();
    }
    all[catalog] = slides.map((s, i) => ({ order: i + 1, title: s.title, targets: (found.get(s.id) ?? []).map(({ n, kind, text, bbox }) => ({ n, kind, text, ...(bbox && { bbox: bbox.map((x) => Math.round(x * 1000) / 1000) as Target["bbox"] }) })) }));
    console.log(catalog, all[catalog].map((s) => `${s.order}: ${s.targets.length}`).join(", "));
    await context.close();
  }
} finally {
  await browser.close();
}
const line = (v: unknown) => JSON.stringify(v);
fs.writeFileSync(file, `{\n${Object.entries(all).map(([k, slides]) => `${line(k)}: [\n${slides.map((s) => `{"order": ${s.order}, "title": ${line(s.title)}, "targets": [\n${s.targets.map((t) => `  ${line(t)}`).join(",\n")}\n]}`).join(",\n")}\n]`).join(",\n")}\n}\n`);
