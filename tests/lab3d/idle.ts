// Which 3D labs keep drawing when nothing moves: opens /dev/lab3d (or a query) in a tall window, waits, and counts each
// lab's frames over two seconds. Only a lab in which something moves should draw.
//   pnpm tsx tests/lab3d/idle.ts [url]
import { chromium } from "playwright";
import { newPage } from "../remote";
const url = process.argv[2] ?? "http://localhost:3129/dev/lab3d";
const browser = await chromium.launch({ args: ["--site-per-process", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await newPage(browser, new URL(url).origin, { viewport: { width: 1500, height: 4000 } });
await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(8000);
const count = async () => Object.fromEntries(await Promise.all((await page.locator("[data-fixture]").all()).map(async (el) => {
  const name = (await el.getAttribute("data-fixture"))!;
  const frame = await (await el.locator("iframe").first().elementHandle())?.contentFrame();
  const n = frame ? await frame.evaluate(`Number(document.querySelector("canvas.scene3d")?.dataset.frames ?? -1)`).catch(() => -1) : -1;
  return [name, n as number];
})));
const a = await count();
await page.waitForTimeout(2000);
const b = await count();
for (const name of Object.keys(a)) console.log(`${name}: ${b[name] - a[name]} frames in 2 s (${b[name]} in all)`);
await browser.close();
