// Screenshots of every template in every deck, for looking at: pnpm tsx tests/frame/harness/shoot.ts <folder> [filter]
import type { Harness } from "./main";
import { DECKS, filled, SHORT, SLIDER } from "./samples";
import { launch, startHarness } from "./server";

const [out, filter = ""] = process.argv.slice(2);
if (!out) throw new Error("Where should the screenshots go?");
const { url, close } = await startHarness();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("console", (m) => m.type() !== "debug" && console.log("  console:", m.text().slice(0, 200)));
await page.goto(url);
await page.waitForFunction(() => "harness" in window);
for (const [length, slides] of Object.entries({ short: { ...SHORT, slider: SLIDER }, full: filled(1), over: filled(1.6) })) {
  for (const [template, html] of Object.entries(slides)) {
    for (const [deck, tokens] of Object.entries(DECKS)) {
      const name = `${template}-${length}-${deck}`;
      if (!name.includes(filter)) continue;
      await page.evaluate(([html, tokens]) => (window as unknown as { harness: Harness }).harness.frame({ html, tokens }), [html, tokens] as const);
      await page.waitForFunction(() => (window as unknown as { harness: Harness }).harness.reports.length > 0);
      const report = await page.evaluate(() => (window as unknown as { harness: Harness }).harness.reports[0]);
      const frame = page.frames()[1];
      const fit = await frame.evaluate(() => document.querySelector("section")!.style.cssText);
      console.log(name, report.ms, fit, report.ok ? "ok" : report.issues.map((i) => i.message));
      // With the mouse: Playwright's own click misses in a scaled frame that has its own process.
      if (template === "check_question") {
        const { x, y } = await frame.evaluate(() => document.querySelectorAll("summary")[1].getBoundingClientRect());
        await page.mouse.click(((x + 60) * 1280) / 1920, ((y + 20) * 1280) / 1920);
        await page.waitForTimeout(100);
      }
      await page.screenshot({ path: `${out}/${name}.png` });
    }
  }
}
await browser.close();
await close();
