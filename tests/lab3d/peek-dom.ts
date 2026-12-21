import { chromium } from "playwright";
import { newPage } from "../remote";
const [fixture, base = "http://localhost:3129"] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--site-per-process", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await newPage(browser, base, { viewport: { width: 1500, height: 1100 }, deviceScaleFactor: Number(process.env.DSF ?? 1) });
await page.goto(`${base}/dev/lab3d?only=${fixture}`, { waitUntil: "networkidle" });
await page.waitForSelector(`[data-fixture="${fixture}"] [data-widget-status="ready"]`, { timeout: 20000 });
const frame = (await (await page.locator(`[data-fixture="${fixture}"] iframe`).elementHandle())!.contentFrame())!;
console.log(await frame.evaluate(`(() => {
  const r = (s) => { const e = document.querySelector(s); if (!e) return s + ": none"; const b = e.getBoundingClientRect(); return s + ": " + Math.round(b.x) + "," + Math.round(b.y) + " " + Math.round(b.width) + "x" + Math.round(b.height) + " " + getComputedStyle(e).position + " " + getComputedStyle(e).display; };
  return [r("html"), r("body"), r("main"), r(".stage"), r("canvas"), r(".labels3d"), r(".panel"), "main class: " + document.querySelector("main")?.className, "canvas attrs " + document.querySelector("canvas")?.width + "x" + document.querySelector("canvas")?.height, [...document.styleSheets].map((s) => s.href).join(" ")].join("\\n");
})()`));
await browser.close();
