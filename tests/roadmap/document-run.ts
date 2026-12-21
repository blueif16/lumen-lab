// The real run of a course from a PDF and from pasted text, against a running server and the real model: through the import
// box on My courses as a student uses it, wait for unit 1, then open a study session and wait for his first words.
// Run it by hand:
//   pnpm tsx tests/roadmap/document-run.ts http://localhost:3111 [folder for stills and screenshots] [pdf|text|all]
// Prints, for each, the time from pressing Create to: the course page (the PDF is read before it opens), the plan, the
// first slide ready, all of unit 1 ready, the pack, and in a lesson, the slide shown and his bubble speaking.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { copy } from "../../lib/copy";
import { makePdf, TIDES } from "../fixtures/make-pdf";
import { newPage } from "../remote";

const [base = "http://localhost:3111", out = "/tmp/document-run", only = "all"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const PASTED = `How a fridge keeps food cold

A fridge doesn't make cold. It moves heat out of the box and lets it go into the kitchen. A liquid called the refrigerant runs round a closed loop of pipes. Inside the box it boils at a very low temperature, and boiling takes heat from the air around the pipes, so the box cools down. A pump, the compressor, then squeezes the gas, which makes it hot. In the grille at the back the hot gas gives its heat to the room and turns back into a liquid. That is why the back of a fridge feels warm. A thermostat switches the compressor on when the box gets too warm and off again once it is cold enough.`;

interface Detail { course: { title: string; latestPackVersion: number }; slides: { id: string; status: string; title: string }[]; ready: boolean }
interface MapView { status: string; error?: string; units: { n: number; status: string; sections: string[]; slideIds: string[]; error?: string }[] }

const seconds = (t0: number) => `${((Date.now() - t0) / 1000).toFixed(1)} s`;

async function run(page: Page, kind: "pdf" | "text") {
  await page.goto(`${base}/courses#import`);
  const box = page.locator('[data-tour="import"]');
  if (kind === "pdf") {
    await box.locator("input[type=file]").setInputFiles({ name: "tides-week-4.pdf", mimeType: "application/pdf", buffer: makePdf(TIDES) });
  } else {
    await box.getByRole("button", { name: copy.importer.paste }).click();
    await box.locator("textarea").fill(PASTED);
  }
  const t0 = Date.now();
  await box.locator("button[type=submit]").click();
  await page.waitForURL(/\/courses\/c_[0-9a-z]+$/, { timeout: 60_000 }).catch(async (e) => {
    throw new Error(`${kind}: the course page didn't open: ${await box.getByRole("alert").innerText().catch(() => "")} ${e}`);
  });
  const id = /\/courses\/(c_[0-9a-z]+)$/.exec(page.url())![1];
  const times: Record<string, string> = { answered: seconds(t0) };
  console.log(`\n== ${kind}: ${id}, its page opened after ${times.answered}`);
  let map: MapView | null = null, detail: Detail | null = null;
  for (;;) {
    map = await (await page.request.get(`${base}/api/courses/${id}/map`)).json() as MapView;
    detail = await (await page.request.get(`${base}/api/courses/${id}`)).json() as Detail;
    if (map.status === "ready" && !times.planned) times.planned = seconds(t0);
    if (detail.slides.some((s) => s.status === "ready") && !times.firstSlide) times.firstSlide = seconds(t0);
    if (map.units[0]?.status === "ready" && !times.unit1) times.unit1 = seconds(t0);
    if (detail.course.latestPackVersion > 0 && detail.ready && !times.pack) times.pack = seconds(t0);
    if (map.status === "failed" || map.units[0]?.status === "failed") throw new Error(`${kind}: ${map.error ?? map.units[0]?.error}`);
    if (times.pack && times.unit1) break;
    if (Date.now() - t0 > 300_000) throw new Error(`${kind}: not ready after 5 minutes: ${JSON.stringify({ times, map: map.status })}`);
    await page.waitForTimeout(500);
  }
  console.log(`  "${detail.course.title}": ${map.units.length} units; unit 1: ${map.units[0].sections.join(" | ")}`);
  await page.waitForTimeout(2500); // the page polls every two seconds
  await page.screenshot({ path: `${out}/${kind}-course.png`, fullPage: true });
  for (const s of detail.slides) {
    const still = await page.request.get(`${base}/api/slides/${s.id}/still`);
    if (still.ok()) writeFileSync(`${out}/${kind}-${s.id}.webp`, await still.body());
  }

  console.log(`  times from pressing Create: ${["answered", "planned", "firstSlide", "unit1", "pack"].map((k) => `${k} ${times[k]}`).join(", ")}`);
  const t1 = Date.now();
  const session = await (await page.request.post(`${base}/api/sessions`, { data: { courseId: id } })).json() as { id: string };
  await page.goto(`${base}/learn/${session.id}`);
  await page.waitForSelector("iframe", { timeout: 60_000 });
  times.lessonSlide = seconds(t1);
  await page.waitForSelector("[data-bubble]", { timeout: 60_000 });
  await page.waitForSelector("[data-says]", { timeout: 120_000 });
  times.lessonSays = seconds(t1);
  const says = (await page.locator("[data-says]").first().innerText()).replace(/\s+/g, " ").slice(0, 160);
  await page.screenshot({ path: `${out}/${kind}-lesson.png` });
  console.log(`  lesson ${session.id}: slide shown after ${times.lessonSlide}, his bubble speaking after ${times.lessonSays}: "${says}"`);
  return { id, session: session.id, times };
}

const browser = await chromium.launch();
try {
  const page = await newPage(browser, base, { viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => { try { localStorage.setItem("learnease:play", JSON.stringify({ play: false })); } catch { /* private window */ } });
  await page.goto(`${base}/`);
  const results = [];
  for (const kind of only === "all" ? (["pdf", "text"] as const) : [only as "pdf" | "text"]) results.push(await run(page, kind));
  writeFileSync(`${out}/results.json`, JSON.stringify(results, null, 1));
} finally {
  await browser.close();
}
