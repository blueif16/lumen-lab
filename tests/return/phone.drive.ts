// The lesson at a phone's size, upright and on its side, on /showcase (the real deck with recorded answers, no model). It says
// what is off the screen, what lies over what, how large his words and the slide's words are, and saves pictures.
//   npx tsx tests/return/phone.drive.ts [folder for the pictures] [http://localhost:3111] [upright,side,small,small-side]
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { newPage } from "../remote";

const [dir = "/tmp/phone", base = "http://localhost:3111", only = "upright,side"] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
/** What is left of the screen under the browser's own bars. */
const SIZES = { upright: { width: 390, height: 664 }, side: { width: 844, height: 390 }, small: { width: 360, height: 560 }, "small-side": { width: 640, height: 310 } };
let bad = 0;
const check = (ok: boolean, what: string) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "BAD "} ${what}`); };

/** Every button that can be seen: is it all on the screen, and is it what a tap in its middle hits? */
const buttons = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  let n = 0;
  for (const b of document.querySelectorAll<HTMLElement>("button, a[href], textarea")) {
    const r = b.getBoundingClientRect(), s = getComputedStyle(b);
    if (!r.width || s.visibility === "hidden" || b.closest("[inert], nav[aria-label] ol, .sr-only") || Number(getComputedStyle(b.closest("[data-bubble]") ?? b).opacity) === 0) continue;
    const name = (b.getAttribute("aria-label") || b.textContent || b.tagName).trim().slice(0, 30);
    n++;
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) { out.push(`${name} is off the screen (${[r.left, r.top, r.right, r.bottom].map(Math.round)})`); continue; }
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || !(b.contains(hit) || hit.contains(b) && hit.closest("button, a") === b)) out.push(`${name} is under ${hit?.closest("[data-bubble], [data-guide], [data-card], .tile, button")?.outerHTML.slice(0, 80) ?? hit?.tagName}`);
  }
  return { n, out };
});
/** How large the slide's words are now, by the pixel. */
async function slideWords(page: Page) {
  const box = await page.locator("main .quiet-focus > div:not([inert]) iframe").first().boundingBox();
  return box ? Math.round(box.width) : 0;
}
const box = (page: Page, sel: string) => page.locator(sel).first().boundingBox();
const over = (a: { x: number; y: number; width: number; height: number } | null, b: typeof a) =>
  !!a && !!b && Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 2 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 2;

const browser = await chromium.launch();
try {
  for (const [name, viewport] of Object.entries(SIZES)) {
    if (!only.split(",").includes(name)) continue;
    console.log(`\n${name}, ${viewport.width}x${viewport.height}`);
    const page = await newPage(browser, base, { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page.on("pageerror", (e) => { bad++; console.log("BAD  error on the page:", e.message.slice(0, 300)); });
    const shot = (what: string) => page.screenshot({ path: `${dir}/${name}-${what}.png` });
    await page.goto(`${base}/showcase`);
    await page.locator("[data-bubble]").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(2500);
    await shot("1-open");
    const look = async (what: string) => {
      const { n, out } = await buttons(page);
      check(!out.length, `${what}: ${n} things to press, all on the screen and free${out.length ? `: ${out.join("; ")}` : ""}`);
      const [view, says, dock] = [await box(page, "main"), await box(page, "[data-says]"), await box(page, ".dock-tray")];
      check(!over(view, says) && !over(says, dock) && !over(view, dock), `${what}: slide ${view && `${Math.round(view.width)}x${Math.round(view.height)}`}, words ${says && `${Math.round(says.width)}x${Math.round(says.height)}`} and tools don't overlap`);
    };
    await look("the first look");
    const steps: number[] = [];
    for (let i = 0; i < 5; i++) {
      await page.locator("[data-way] button").last().tap().catch(() => page.locator("[data-bubble] button").first().tap());
      await page.waitForTimeout(2200);
      steps.push(await slideWords(page));
      await shot(`2-step${i + 1}`);
    }
    console.log(`     how wide the slide is drawn at each step: ${steps.join(", ")}`);
    await look("during a step");
    const closer = page.locator(".phone-closer");
    const before = await slideWords(page);
    await closer.tap(); await page.waitForTimeout(600);
    const after = await slideWords(page);
    check(before !== after && Math.min(before, after) <= viewport.width, `one tap: ${before} to ${after} pixels wide`);
    await shot("3-tapped");
    // A finger moves the slide around while it's close.
    if (before > viewport.width && after <= viewport.width) await closer.tap();
    await page.waitForTimeout(400);
    const where = () => page.evaluate(`[document.querySelector("main").scrollLeft, document.querySelector("main").scrollTop].map(Math.round).join()`);
    const [from, view] = [await where(), (await box(page, "main"))!];
    const touch = await page.context().newCDPSession(page);
    const finger = (type: "touchStart" | "touchMove" | "touchEnd", i = 0) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: view.x + view.width / 2 - i * 8, y: view.y + view.height / 2 }] });
    await finger("touchStart");
    for (let i = 1; i <= 12; i++) await finger("touchMove", i);
    await finger("touchEnd");
    await page.waitForTimeout(300);
    check(from !== await where(), `a finger moves the slide: from ${from} to ${await where()}`);
    await page.locator("button[aria-label=More]").tap(); await page.waitForTimeout(300);
    await shot("4-more");
    check(await page.locator("[data-more] button").count() >= 3, `More holds ${(await page.locator("[data-more] button").allInnerTexts()).join(", ")}`);
    await page.locator("[data-more] button", { hasText: "Settings" }).tap(); await page.waitForTimeout(400);
    await shot("5-settings");
    check(!(await page.locator("[data-more]").count()), "a tap closes More");
    await page.locator("section[data-overlay] header button").tap(); await page.waitForTimeout(300);
    for (const [label, pic] of [["Chat", "6-chat"], ["Map", "7-map"]] as const) {
      await page.locator(`.dock-tray button[aria-label=${label}]`).tap(); await page.waitForTimeout(600);
      await shot(pic);
      await page.locator(`.dock-tray button[aria-label=${label}]`).tap(); await page.waitForTimeout(400);
    }
    await page.locator("button[aria-label=Ask]").tap(); await page.waitForTimeout(500);
    await shot("8-ask");
    // There's no on-screen keyboard here, so the browser is told that it sees as much as it would with one.
    const keys = viewport.height > viewport.width ? 290 : 160;
    await page.evaluate(`Object.defineProperty(visualViewport, "height", { configurable: true, value: innerHeight - ${keys} }); visualViewport.dispatchEvent(new Event("resize"));`);
    await page.waitForTimeout(400);
    const typing = await page.locator("[data-bubble] textarea").first().boundingBox();
    check(!!typing && typing.y + typing.height <= viewport.height - keys + 1 && typing.y > 0, `the box they type in ends at ${typing && Math.round(typing.y + typing.height)}, the keyboard begins at ${viewport.height - keys}`);
    await shot("9-keyboard");
    await page.context().close();
  }
} finally {
  await browser.close();
}
console.log(bad ? `\n${bad} not right` : "\nall right");
process.exit(bad ? 1 : 0);
