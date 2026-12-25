// Takes pictures of drawing by hand on /dev/board, to look at. Run it by hand against a dev server:
//   pnpm tsx tests/board/look-draw.ts http://localhost:3111 /some/folder            the scripted turns (?case=draw)
//   pnpm tsx tests/board/look-draw.ts http://localhost:3111 /some/folder boards.json  boards he wrote (tests/board/try-draw.ts)
//   pnpm tsx tests/board/look-draw.ts http://localhost:3111 /some/folder drawings     the ten of ./drawings.ts
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, type Page } from "playwright";
import type { WrittenItem } from "@/lib/board/types";
import { letIn } from "../remote";
import { BOARDS } from "./drawings";

const [base = "http://localhost:3111", out = "/tmp/board-draw", boards] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const said = (page: Page, start: string) => page.waitForFunction((s) => document.querySelector("[data-caption]")?.textContent?.startsWith(s), start, { timeout: 40000 });

async function main() {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1560, height: 1000 } });
    await letIn(context, base);
    const page = await context.newPage();
    page.on("pageerror", (e) => console.log("page error:", e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) console.log("console:", m.text().slice(0, 400)); });
    if (boards) {
      const runs = (boards === "drawings" ? BOARDS : JSON.parse(readFileSync(boards, "utf8"))) as { topic: string; items: WrittenItem[] }[];
      for (const [i, { topic, items }] of runs.entries()) {
        await page.goto(`${base}/dev/board?case=draw`);
        await page.waitForFunction(() => !!window.__board?.put, null, { timeout: 60000 });
        await page.evaluate((list) => window.__board!.put!(list), items as never);
        await page.waitForTimeout(1500);
        // The whole sheet, however tall it is.
        const tall = await page.locator(".bd-sheet").evaluate((el) => el.getBoundingClientRect().height);
        await page.setViewportSize({ width: 1560, height: Math.min(3200, Math.round(tall) + 90) });
        await page.waitForTimeout(700);
        await page.locator(".bd-pane").screenshot({ path: `${out}/board-${i + 1}.png` });
        await page.setViewportSize({ width: 1560, height: 1000 });
        console.log(`${i + 1}. ${topic}`);
      }
      return;
    }
    await page.goto(`${base}/dev/board?case=draw&play=1`);
    await said(page, "Let's draw the slope");
    await page.waitForTimeout(2600);
    await page.screenshot({ path: `${out}/1-drawing.png` });
    await said(page, "Only the part");
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${out}/2-more.png` });
    await said(page, "Look at what");
    await page.waitForTimeout(6500);
    await page.screenshot({ path: `${out}/3-marks.png` });
    await page.waitForFunction(() => window.__board?.turnDone === 1, null, { timeout: 40000 });
    await page.getByRole("button", { name: /Turn 2/ }).click();
    await said(page, "The area under");
    await page.waitForTimeout(6000);
    await page.screenshot({ path: `${out}/4-curve.png` });
    await page.waitForFunction(() => window.__board?.turnDone === 2, null, { timeout: 40000 });
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${out}/5-rubbed.png` });
  } finally {
    await browser.close();
  }
}
void main();
