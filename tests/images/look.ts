// Drives the pictures of /dev/images/look in headless Chromium, as a student with a mouse and as him, checks what happens and
// takes a screenshot of every state.
//   pnpm exec tsx tests/images/look.ts http://localhost:3111 /some/folder [name of a picture] [0-3, the box]
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Locator, type Page } from "playwright";

const [base = "http://localhost:3111", out = "/tmp/picture-shots", only, one] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const boxes = one ? [Number(one)] : [0, 1, 2];
const names = only ? [only] : ["spots", "find", "years", "halves", "plain", "unplaced", "german", "chinese"];

/** Until the picture has stopped moving and what it says has come in. */
async function still(pic: Locator) {
  await pic.locator(".pic-stage:not([data-moving])").waitFor({ timeout: 5000 });
  await pic.page().waitForTimeout(1000);
}
/** A point of the picture on the screen, as it is shown now. */
async function pointAt(pic: Locator, x: number, y: number) {
  const r = (await pic.locator(".pic-plate").first().boundingBox())!;
  return [r.x + x * r.width, r.y + y * r.height] as const;
}
const log = (pic: Locator) => pic.locator("[data-log] li").allTextContents();
const state = async (pic: Locator) => (await pic.locator("[data-state]").textContent()) ?? "";

async function drive(page: Page, name: string, n: number) {
  const pic = page.locator(`[data-picture="${name}"]`);
  const box = pic.locator("[data-box]");
  const shot = (what: string) => box.screenshot({ path: path.join(out, `${name}-${n}-${what}.png`) });
  await pic.scrollIntoViewIfNeeded();
  await pic.locator('[data-widget-status="ready"]').waitFor({ timeout: 45_000 });
  await still(pic);
  assert.deepEqual(await log(pic), ["ready"], `${name}: ready once`);
  await shot("1-first");
  const tap = async (x: number, y: number) => { const [a, b] = await pointAt(pic, x, y); await page.mouse.click(a, b); await page.waitForTimeout(420); };
  const him = (label: string) => pic.getByRole("button", { name: label, exact: true }).click();

  if (name === "spots" || name === "german") {
    await pic.locator(".pic-btn").click();
    await page.waitForTimeout(250);
    await shot("2-going");
    await still(pic);
    await shot("3-spot1");
    assert.match(await state(pic), /spot = 1/);
    await him("spot 3");
    await still(pic);
    await shot("4-his-spot3");
    const count = (await state(pic)).match(/spots = (\d)/)![1];
    for (let i = 4; i <= Number(count); i++) { await pic.locator(".pic-btn").click(); await still(pic); }
    await shot("5-last");
    await him("spot 2");
    await still(pic);
    await pic.locator(".pic-tools button").first().click();
    await still(pic);
    await shot("6-end");
    assert.match(await state(pic), /done = true/);
  }
  if (name === "find" || name === "chinese") {
    await tap(0.5, 0.2);
    await shot("2-miss");
    await tap(0.72, 0.72);
    await tap(0.74, 0.76);
    await shot("3-miss-hint");
    await tap(0.84, 0.745);
    await page.waitForTimeout(500);
    await shot("4-found");
    assert.match(await state(pic), /found = 1, shown = 0, misses = 3/);
    await tap(0.43, 0.7);
    await him("show");
    await still(pic);
    await shot("5-shown");
    while (/done = false/.test(await state(pic))) { await him("show"); await still(pic); }
    await pic.locator('.pic-tools button[aria-label="Whole picture"]').click();
    await still(pic);
    await shot("6-end");
  }
  if (name === "years" || name === "halves") {
    const line = (await pic.locator(".pic-handle").boundingBox())!;
    const plate = (await pic.locator(".pic-plate").first().boundingBox())!;
    await page.mouse.move(line.x + line.width / 2, line.y + line.height / 2);
    await page.mouse.down();
    await page.mouse.move(plate.x + plate.width * 0.2, line.y, { steps: 6 });
    await shot("2-dragged");
    await page.mouse.move(plate.x + 4, line.y, { steps: 6 });
    await page.mouse.move(plate.x + plate.width - 4, line.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    await shot("3-first-only");
    assert.match((await log(pic)).join("\n"), /done: They pulled/);
    await him("divider 50");
    await page.waitForTimeout(600);
    await pic.locator('.pic-tools button[aria-label="Zoom in"]').click();
    await still(pic);
    await shot("4-zoomed");
  }
  if (name === "plain") {
    await tap(0.4, 0.5);
    await still(pic);
    await shot("2-zoomed");
    assert.match(await state(pic), /times larger/);
    const [x, y] = await pointAt(pic, 0.4, 0.5);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 90, y - 40, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(700);
    await shot("3-panned");
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(400);
    assert.match(await state(pic), /whole picture/);
  }
  if (name === "unplaced") {
    await pic.locator(".pic-btn").click();
    await still(pic);
    await shot("2-spot1");
  }
  const end = await log(pic);
  console.log(`${name} in box ${n}: ${await state(pic)}${end.length > 1 ? `\n   ${end.slice(1).join("\n   ")}` : ""}`);
}

const browser = await chromium.launch();
try {
  for (const n of boxes) {
    const page = await browser.newPage({ viewport: { width: 1320, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    for (const name of names) {
      await page.goto(`${base}/dev/images/look?box=${n}&only=${name}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await drive(page, name, n).catch((e: Error) => { process.exitCode = 1; console.log(`FAILED ${name} in box ${n}: ${e.message.split("\n").slice(0, 6).join(" ")}`); });
    }
    if (errors.length) { process.exitCode = 1; console.log(`errors on the page:\n  ${[...new Set(errors)].join("\n  ").slice(0, 1500)}`); }
    await page.close();
  }
} finally {
  await browser.close();
}
