// Drives the pictures of /dev/images/look with fingers and with the keyboard alone, and checks where they get to. The mouse and
// every state's screenshot are in look.ts.
//   pnpm exec tsx tests/images/touch.ts http://localhost:3111
import { strict as assert } from "node:assert";
import { chromium, type Page } from "playwright";

const base = process.argv[2] ?? "http://localhost:3111";
type P = [number, number];
let failed = 0;

async function check(what: string, page: Page, only: string, run: (t: { stage: { x: number; y: number; width: number; height: number }; state: (k: string) => Promise<string>; still: () => Promise<void> }) => Promise<void>) {
  try {
    await page.goto(`${base}/dev/images/look?box=0&only=${only}`, { waitUntil: "domcontentloaded", timeout: 90_000 });
    const pic = page.locator(`[data-picture="${only}"]`);
    await pic.locator('[data-widget-status="ready"]').waitFor({ timeout: 60_000 });
    await pic.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    const text = async () => (await pic.locator("[data-state]").textContent()) ?? "";
    await run({
      stage: (await pic.locator(".pic-stage").boundingBox())!,
      state: async (k) => (await text()).match(new RegExp(`(?:^|, )${k} = (.*?)(?=, \\w+ = |$)`))?.[1] ?? "",
      still: async () => { await page.waitForTimeout(350); await pic.locator(".pic-stage:not([data-moving])").waitFor({ timeout: 6000 }); await page.waitForTimeout(500); },
    });
    console.log(`ok      ${what}`);
  } catch (e) {
    failed++;
    console.log(`FAILED  ${what}: ${(e as Error).message.replace(/\s+/g, " ").slice(0, 300)}`);
  }
}

async function main() {
  const b = await chromium.launch();
  const touch = await (await b.newContext({ viewport: { width: 430, height: 900 }, hasTouch: true, isMobile: true })).newPage();
  const cdp = await touch.context().newCDPSession(touch);
  /** Fingers from one place to another, in steps, as a hand moves. */
  const fingers = async (from: P[], to: P[], steps = 12) => {
    const at = (k: number) => from.map(([x, y], i) => ({ x: x + (to[i][0] - x) * k, y: y + (to[i][1] - y) * k, id: i }));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let s = 1; s <= steps; s++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(s / steps) }); await touch.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  await check("two fingers apart go in, one finger then moves it, two together come out", touch, "plain", async ({ stage, state, still }) => {
    const x = stage.x + stage.width / 2, y = stage.y + stage.height / 2;
    await fingers([[x - 20, y], [x + 20, y]], [[x - 80, y], [x + 80, y]]);
    await still();
    const zoomed = await state("view");
    assert.match(zoomed, /^the middle, [2-5]\.\d times larger/);
    await fingers([[x + 70, y]], [[x - 90, y]]);
    await still();
    assert.match(await state("view"), /right/);
    await fingers([[x - 80, y], [x + 80, y]], [[x - 12, y], [x + 12, y]]);
    await still();
    assert.equal(await state("view"), "whole picture");
  });
  await check("a finger on the whole picture still scrolls the page", touch, "plain", async ({ stage, state }) => {
    await touch.evaluate(() => { document.body.style.minHeight = "3000px"; });
    const x = stage.x + stage.width / 2, y = stage.y + stage.height / 2, before = await touch.evaluate(() => window.scrollY);
    await fingers([[x, y + 60]], [[x, y - 90]]);
    await touch.waitForTimeout(300);
    assert.ok((await touch.evaluate(() => window.scrollY)) > before, "the page moved");
    assert.equal(await state("view"), "whole picture");
  });
  await check("a tap finds a thing", touch, "find", async ({ state, still }) => {
    const p = (await touch.locator(".pic-plate").first().boundingBox())!;
    await touch.touchscreen.tap(p.x + 0.84 * p.width, p.y + 0.745 * p.height);
    await still();
    assert.equal(await state("found"), "1");
  });
  await check("a double tap in a search goes in and counts no miss", touch, "find", async ({ state, still }) => {
    const p = (await touch.locator(".pic-plate").first().boundingBox())!;
    const [x, y] = [p.x + 0.2 * p.width, p.y + 0.2 * p.height];
    await touch.touchscreen.tap(x, y);
    await touch.waitForTimeout(60);
    await touch.touchscreen.tap(x, y);
    await still();
    assert.match(await state("view"), /times larger/);
    assert.equal(await state("misses"), "0");
  });
  await check("a finger pulls the divider", touch, "years", async ({ stage, state, still }) => {
    const y = stage.y + stage.height * 0.75, x = stage.x + stage.width / 2;
    await fingers([[x, y]], [[x + stage.width * 0.3, y]]);
    await still();
    assert.ok(Number.parseFloat(await state("divider")) > 70, `divider = ${await state("divider")}`);
  });
  await touch.close();

  const keys = await (await b.newContext({ viewport: { width: 900, height: 900 } })).newPage();
  const press = async (list: string[]) => { for (const k of list) { await keys.keyboard.press(k); await keys.waitForTimeout(40); } };
  await check("keys go in, move and come out", keys, "plain", async ({ state, still }) => {
    await keys.locator(".pic-stage").focus();
    await press(["+", "+", "+"]);
    await still();
    // Pressed faster than the picture moves: every press counts.
    assert.match(await state("view"), /3\.4 times larger/);
    await press(["ArrowRight", "ArrowRight", "ArrowRight"]);
    await still();
    assert.match(await state("view"), /right/);
    await press(["0"]);
    await still();
    assert.equal(await state("view"), "whole picture");
  });
  await check("keys alone find a thing: the cross goes to the ploughman, Enter takes him", keys, "find", async ({ state, still }) => {
    await keys.locator(".pic-stage").focus();
    for (let i = 0; i < 12 && (await state("found")) !== "1"; i++) { await press(["ArrowDown", "Enter"]); await still(); }
    assert.equal(await state("found"), "1");
  });
  await check("Enter on a mark goes there, and the keys go on from the picture", keys, "spots", async ({ state, still }) => {
    const focused = () => keys.evaluate(() => document.activeElement?.className ?? "");
    await keys.locator(".pic-mark").first().focus();
    await press(["Enter"]);
    await still();
    assert.match(await state("spot"), /^[1-5]$/);
    assert.match(await focused(), /pic-stage/);
    await press(["0"]);
    await still();
    assert.equal(await state("view"), "whole picture");
  });
  await check("keys move the divider", keys, "years", async ({ state, still }) => {
    await keys.getByRole("slider").focus();
    await press(["End"]);
    await still();
    assert.match(await state("divider"), /^100/);
    await press(["Home"]);
    await still();
    assert.match(await state("divider"), /^0/);
  });
  await b.close();
  process.exit(failed ? 1 : 0);
}
void main();
