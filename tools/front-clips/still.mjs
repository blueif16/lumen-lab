// Takes the picture in the front page's box (components/front/LessonBox.tsx): the tour's lesson as it opens there, without the
// tour's card, which the box draws itself, and without the keys on the buttons, which are nobody's yet while it's a picture.
// Again when the deck's look has changed:   BASE=http://localhost:3111 node tools/front-clips/still.mjs
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";

const BASE = process.env.BASE ?? "http://localhost:3111";
const OUT = path.resolve(import.meta.dirname, "../../public/front/lesson.webp");
const browser = await chromium.launch();
/** The size the app has in the box (LessonBox.tsx); the box is at most 928 px wide, so this is enough for a screen with double the points. */
const page = await browser.newPage({ viewport: { width: 1180, height: 708 }, deviceScaleFactor: 1.6 });
await page.goto(`${BASE}/tour`);
await page.waitForURL(/\/learn\//);
await page.locator("[data-tour-card]").waitFor();
await page.evaluate(() => document.documentElement.setAttribute("data-embed", ""));
await page.addStyleTag({ content: "[data-tour-corner], [data-tour-ring], .guide, nextjs-portal { display: none !important; } .keycap { visibility: hidden; }" });
await page.waitForTimeout(4000);
await sharp(await page.screenshot()).webp({ quality: 84, smartSubsample: true }).toFile(OUT);
console.log(OUT);
await browser.close();
