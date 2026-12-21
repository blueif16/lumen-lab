// Finds points on a model for its parts file: taps the probe lab (fixtures/probe-<model>.json) at places on the screen, in
// each of its views, and prints where the tap hit, in the model's own coordinates.
//
//   pnpm tsx tests/lab3d/probe.ts <probe fixture> '<json: [[side presses, fx, fy, name], …]>' [base]
import { chromium } from "playwright";
import { newPage } from "../remote";

const [fixture, list, base = "http://localhost:3129"] = process.argv.slice(2);
const taps = JSON.parse(list) as [number, number, number, string][];
const browser = await chromium.launch({ args: ["--site-per-process", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await newPage(browser, base, { viewport: { width: 1500, height: 1100 } });
await page.goto(`${base}/dev/lab3d?only=${fixture}`, { waitUntil: "networkidle" });
await page.waitForSelector(`[data-fixture="${fixture}"] [data-widget-status="ready"]`, { timeout: 20000 });
const frame = (await (await page.locator(`[data-fixture="${fixture}"] iframe`).elementHandle())!.contentFrame())!;
let side = 0;
for (const [sides, fx, fy, name] of taps) {
  while (side < sides) {
    await frame.getByRole("button", { name: "Next side" }).click();
    side++;
    await page.waitForTimeout(1600);
  }
  if (process.env.BEFORE) await page.locator(`[data-fixture="${fixture}"]`).screenshot({ path: `/tmp/claude-1000/s/701177536258/scratchpad/lab3d/probe-${name}-before.png` });
  const box = (await frame.locator("canvas").boundingBox())!;
  await page.mouse.click(box.x + fx * box.width, box.y + fy * box.height);
  await page.waitForTimeout(250);
  const values = await frame.locator(".readouts .value").allTextContents();
  console.log(`${name}: [${values.join(", ")}]`);
  await page.locator(`[data-fixture="${fixture}"]`).screenshot({ path: `/tmp/claude-1000/s/701177536258/scratchpad/lab3d/probe-${name}.png` });
}
await browser.close();
