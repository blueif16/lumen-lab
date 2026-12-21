// Opens /dev/lab3d (or a query), waits, prints each fixture's status and the console, and screenshots.
import { chromium } from "playwright";
import { newPage } from "../remote";
const url = process.argv[2] ?? "http://localhost:3129/dev/lab3d";
const out = process.argv[3] ?? "/tmp/claude-1000/s/701177536258/scratchpad/lab3d/peek.png";
const browser = await chromium.launch({ args: ["--site-per-process", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await newPage(browser, new URL(url).origin, { viewport: { width: 1500, height: 1100 } });
page.on("console", (m) => console.log(`[${m.type()}] ${m.text().slice(0, 300)}`));
page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
const t0 = Date.now();
await page.goto(url, { waitUntil: "load", timeout: 60_000 });
await page.waitForTimeout(Number(process.argv[4] ?? 6000));
for (const el of await page.locator("[data-fixture]").all()) {
  const name = await el.getAttribute("data-fixture");
  const status = await el.locator("[data-widget-status]").first().getAttribute("data-widget-status").catch(() => "?");
  const said = await el.locator("[data-said]").first().textContent().catch(() => "");
  console.log(`${name}: ${status} | ${said}`);
}
console.log(`total ${Date.now() - t0} ms`);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
