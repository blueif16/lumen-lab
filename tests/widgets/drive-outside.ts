// The outside of a widget in a real browser: one that comes up late is shown and not called failed, a gallery starts only what
// is in view, a widget's title can be read on a phone, and a long value in a lab never squeezes its name.
//
//   pnpm tsx tests/widgets/drive-outside.ts [http://localhost:3111]
//
// Needs a dev server (its /dev pages only: nothing is saved, and no model is called).
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { checkWidget } from "../../lib/widgets";
import { buildWidgetDoc } from "../../lib/widgets/srcdoc";

const base = process.argv[2] ?? "http://localhost:3111";
let failed = 0;
const check = (what: string, ok: boolean, note?: unknown) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || note === undefined ? "" : `: ${JSON.stringify(note)}`}`);
};
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

// Late, and only what is in view.
{
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const until = Date.now() + 12_000;
  let held = 0;
  await page.route("**/widget-frame/runtime.js*", async (route) => { held++; await new Promise((r) => setTimeout(r, Math.max(0, until - Date.now()))); await route.continue(); });
  await page.goto(`${base}/dev/widgets`, { waitUntil: "domcontentloaded" });
  const first = page.locator("[data-fixture] [data-widget-status]").first();
  await page.getByText("This is taking longer than usual.").first().waitFor({ timeout: 30_000 }).catch(() => {});
  check("a slow widget says it takes longer", await page.getByText("This is taking longer than usual.").count() > 0 && await first.getAttribute("data-widget-status") === "building", held);
  await page.waitForFunction(() => document.querySelector("[data-widget-status]")?.getAttribute("data-widget-status") === "ready", null, { timeout: 30_000 }).catch(() => {});
  check("and comes up all the same", await first.getAttribute("data-widget-status") === "ready", await page.locator("[data-said]").first().textContent());
  check("with the notice gone", await first.getByText("This is taking longer than usual.").count() === 0);
  const [all, running] = [await page.locator("[data-fixture]").count(), await page.locator("[data-fixture] iframe").count()];
  check("a gallery starts only what is in view", running > 0 && running < all / 3, { all, running });
  const last = page.locator('[data-fixture="timeline-sun"]');
  await last.scrollIntoViewIfNeeded();
  await last.locator("iframe").waitFor({ timeout: 10_000 }).catch(() => {});
  check("and the rest when one gets to it", await last.locator("iframe").count() === 1);
  await page.close();
}

// So late that the page had given up on it: it still comes up. The first request is the first one in view.
{
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  let go = () => {};
  const held = new Promise<void>((done) => { go = done; });
  await page.route("**/widget-frame/runtime.js*", async (route) => { await held; await route.continue(); });
  await page.goto(`${base}/dev/widgets`, { waitUntil: "domcontentloaded" });
  const first = page.locator("[data-fixture] [data-widget-status]").first();
  const gaveUp = await page.waitForFunction(() => document.querySelector("[data-widget-status]")?.getAttribute("data-widget-status") === "failed", null, { timeout: 45_000 }).then(() => true, () => false);
  go();
  await page.waitForFunction(() => document.querySelector("[data-widget-status]")?.getAttribute("data-widget-status") === "ready", null, { timeout: 15_000 }).catch(() => {});
  check("one that comes up after the page gave up on it is shown", gaveUp && await first.getAttribute("data-widget-status") === "ready" && await first.getByText("This one didn't work.").count() === 0, { gaveUp });
  await page.close();
}

// On a board, where a card stands in front of it until it's ready.
{
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  let go = () => {};
  const held = new Promise<void>((done) => { go = done; });
  await page.route("**/widget-frame/runtime.js*", async (route) => { await held; await route.continue(); });
  await page.goto(`${base}/dev/board?case=kinds`, { waitUntil: "domcontentloaded" });
  const card = page.locator(".bd-wait").first(), says = card.locator(".bd-wait-status");
  await says.waitFor({ timeout: 30_000 });
  const before = await says.innerText();
  await page.waitForFunction(() => document.querySelector(".bd-wait-status")?.textContent === "This is taking longer than usual.", null, { timeout: 15_000 }).catch(() => {});
  const then = await says.innerText();
  go();
  await page.waitForFunction(() => document.querySelector(".bd-wait")?.hasAttribute("data-gone"), null, { timeout: 15_000 }).catch(() => {});
  check("on a board its card says so too, and goes when it's there", before !== then && then === "This is taking longer than usual." && await card.getAttribute("data-gone") === "", { before, then });
  await page.close();
}

// A phone: the board is drawn at less than half its size.
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(`${base}/dev/board?case=kinds`, { waitUntil: "domcontentloaded" });
  const title = page.locator(".bd-frame h3").first();
  await title.waitFor({ state: "attached", timeout: 30_000 });
  const seen = await title.evaluate((el) => {
    const scale = el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth;
    return { scale, type: Number.parseFloat(getComputedStyle(el).fontSize) * scale, line: el.parentElement!.getBoundingClientRect().height };
  });
  check("a widget's title is at least 12.5 px high on a phone", seen.scale < 0.7 && seen.type >= 12.5 && seen.line >= 25, seen);
  await page.close();
}

// The side panel of a 3D lab, 420 px wide.
{
  const lab = checkWidget({ kind: "lab", title: "A pump", data: {
    stage: "3d",
    controls: [{ type: "slider", id: "speed", label: "Umdrehungsgeschwindigkeit", min: 1, max: 9, value: 4, unit: "Umdrehungen/min" }],
    readouts: [{ id: "where", label: "Where the water is now" }, { id: "n", label: "Turns", unit: "/s" }],
    script: "box([1, 1, 1]); draw((v) => { show('where', 'in the pipe between the pump and the upper tank'); show('n', v.speed); });",
  } });
  if (!lab.ok) throw new Error(lab.issues.join("; "));
  const page = await browser.newPage({ viewport: { width: 420, height: 700 } });
  const types: Record<string, string> = { ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
  await page.route("http://outside.test/**", (route) => {
    const file = path.join(import.meta.dirname, "../../public", new URL(route.request().url()).pathname);
    return route.fulfill({ body: readFileSync(file), contentType: types[path.extname(file)], headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto("http://outside.test/widget-frame/house.css");
  await page.evaluate((doc) => {
    document.documentElement.innerHTML = '<body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100vw;height:100vh;display:block"></iframe></body>';
    document.querySelector("iframe")!.srcdoc = doc;
  }, buildWidgetDoc(lab.spec, { token: "drive", origin: "http://outside.test", interactive: true }));
  const frame = page.frames()[1];
  await frame.locator(".readouts dd", { hasText: "upper tank" }).waitFor({ timeout: 25_000 });
  // By size, side by side as well: a narrow panel, as beside a drawing.
  for (const width of ["", "12rem"]) {
    if (width) await frame.addStyleTag({ content: `.panel { width: ${width} !important; }` });
    const rows = await frame.locator(".readouts dt, .control .head > :first-child").evaluateAll((els) => els.map((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const lines = new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size, panel = el.closest(".panel")!.getBoundingClientRect(), box = el.parentElement!.getBoundingClientRect();
      return { text: el.textContent, lines, out: Math.round(Math.max(...[...el.parentElement!.children].map((c) => c.getBoundingClientRect().right)) - Math.min(panel.right, box.right + 1)) };
    }));
    check(`no name is squeezed${width ? " in a narrow panel" : " at 420 px"}`, rows.length === 3 && rows.every((r) => r.lines <= Math.max(2, (r.text!.length / 9)) && r.out <= 1), rows);
  }
  await page.close();
}

await browser.close();
console.log(failed ? `${failed} failed.` : "All right.");
process.exit(failed ? 1 : 0);
