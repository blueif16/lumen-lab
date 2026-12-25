// Screenshots of the scenes in the gallery, each as it opens and at every step, for looking at:
// pnpm tsx tests/frame/harness/shoot-scenes.ts <folder> [filter] [decks, such as light,dark,loud]
import { SCENES, slideOf } from "../../../app/design/scenes/examples";
import type { Harness } from "./main";
import { DECKS } from "./samples";
import { launch, startHarness } from "./server";

type Page = { harness: Harness };
const [out, filter = "", decks = "light"] = process.argv.slice(2);
if (!out) throw new Error("Where should the screenshots go?");
const { url, close } = await startHarness();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("console", (m) => m.type() !== "debug" && console.log("  console:", m.text().slice(0, 300)));
page.on("pageerror", (e) => console.log("  error:", e.message));
await page.goto(url);
await page.waitForFunction(() => "harness" in window);
for (const e of SCENES.filter((s) => new RegExp(filter).test(s.id))) for (const deck of decks.split(",")) {
  await page.evaluate(([html, tokens]) => (window as unknown as Page).harness.frame({ html, tokens, interactive: true }), [slideOf(e), DECKS[deck]] as const);
  await page.waitForFunction(() => (window as unknown as Page).harness.reports.length > 0);
  const report = await page.evaluate(() => (window as unknown as Page).harness.reports[0]);
  const frame = page.frames()[1];
  const view = await frame.evaluate(() => { const v = document.querySelector(".scene-view"); return `${document.querySelector("section")!.style.cssText} ${v?.clientWidth}x${v?.clientHeight}`; });
  console.log(e.id, deck, report.ms, view, report.ok ? "ok" : report.issues.map((i) => i.message));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${out}/${e.id}-${deck}-0.png` });
  const steps = await frame.evaluate(() => document.querySelectorAll(".scene-steps li").length);
  for (let i = 0; i < steps; i++) {
    await frame.evaluate((i) => (document.querySelectorAll(".scene-steps li")[i] as HTMLElement).click(), i);
    await page.waitForTimeout(1250);
    await page.screenshot({ path: `${out}/${e.id}-${deck}-${i + 1}.png` });
  }
}
await browser.close();
await close();
