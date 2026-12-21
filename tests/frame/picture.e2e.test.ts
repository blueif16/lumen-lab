// The picture the models get has to show what the student sees. So: change a slide in every way one can change after it has
// loaded, take its snapshot through the real SlideFrame, render that, and compare it with the screen.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser, Page } from "playwright";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { BBox, FrameSnapshot } from "../../lib/types";
import type { Harness } from "./harness/main";
import { filled, SHORT } from "./harness/samples";
import { launch, startHarness } from "./harness/server";

process.env.LEARNEASE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "learnease-pic-"));
const { readPicture, renderPicture, startPicture } = await import("../../lib/picture");

type Win = Window & { harness: Harness };
let harness: Awaited<ReturnType<typeof startHarness>>;
let browser: Browser;
let page: Page;
const FAR: BBox = [0.96, 0.96, 0.99, 0.99];

beforeAll(async () => {
  harness = await startHarness();
  browser = await launch();
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(harness.url);
  await page.waitForFunction(() => "harness" in window);
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await harness?.close();
});

async function show(html: string, source: "upload" | "generated") {
  await page.evaluate(([html, source]) => (window as unknown as Win).harness.frame({ html, source }), [html, source] as const);
  await page.waitForFunction(() => (window as unknown as Win).harness.reports.length > 0, undefined, { timeout: 4000 });
  return page.frames().find((f) => f !== page.mainFrame())!;
}
const snapshot = (bbox: BBox) => page.evaluate((b) => (window as unknown as Win).harness.snapshot(b), bbox) as Promise<FrameSnapshot>;

/** Share of pixels that clearly differ, with the corner left out where the test puts its mark. */
async function difference(picture: Buffer): Promise<number> {
  const small = (b: Buffer) => sharp(b).extract({ left: 0, top: 0, width: 1800, height: 1000 }).resize(450, 250).greyscale().raw().toBuffer();
  const [a, b] = await Promise.all([small(await page.screenshot()), small(picture)]);
  return a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 30 ? 1 : 0), 0) / a.length;
}

const LIVE = `<style>
  body{font:40px sans-serif;background:#fff} .steps p{opacity:.1} .steps p.on{opacity:1}
  #box{position:absolute;left:100px;top:600px;width:200px;height:200px;background:#063}
  #list{position:absolute;left:1200px;top:60px;width:400px;height:300px;overflow:auto;background:#eee}
  @keyframes in{from{opacity:0}to{opacity:1}} #late{position:absolute;left:1200px;top:700px;font-size:90px;animation:in .2s both}
</style>
<div class="steps"><p class="on">Step one</p><p>Step two</p></div>
<canvas id="c" width="400" height="200" style="position:absolute;left:500px;top:100px"></canvas>
<input id="r" type="range" min="0" max="100" value="0" style="position:absolute;left:500px;top:500px;width:500px">
<input id="t" style="position:absolute;left:500px;top:580px;font-size:40px">
<div id="box"></div><div id="list">${Array.from({ length: 40 }, (_, i) => `<p>Row ${i}</p>`).join("")}</div><p id="late">Late</p>`;

it("shows a slide as it stands now, not as it was loaded", async () => {
  const frame = await show(LIVE, "upload");
  const before = (await snapshot(FAR)).html;
  await frame.evaluate(() => {
    const $ = (id: string) => document.getElementById(id)!;
    document.querySelectorAll(".steps p")[1].className = "on";
    const c = ($("c") as HTMLCanvasElement).getContext("2d")!;
    c.fillStyle = "#c00";
    c.fillRect(0, 0, 400, 200);
    ($("r") as HTMLInputElement).value = "90";
    ($("t") as HTMLInputElement).value = "typed here";
    $("list").scrollTop = 900;
    const sheet = document.head.appendChild(document.createElement("style")).sheet!;
    sheet.insertRule("#late{color:#c0c;transform:translateY(60px)}");
    const moving = $("box").animate([{ transform: "none" }, { transform: "translateX(1000px)" }], { duration: 1000, fill: "forwards" });
    moving.pause();
    moving.currentTime = 700;
  });
  await page.waitForTimeout(400);
  const now = await snapshot(FAR);
  expect(now.html).not.toMatch(/<script/i);
  const at = { source: "upload" as const, bbox: FAR, strokes: [] };
  expect(await difference(await renderPicture({ html: now.html, ...at }))).toBeLessThan(0.004);
  // The comparison can tell: the slide as it was loaded is far off.
  expect(await difference(await renderPicture({ html: before, ...at }))).toBeGreaterThan(0.04);
  // Looking at a slide leaves it as it was.
  expect(await frame.evaluate(() => [document.querySelectorAll("canvas").length, document.querySelector("[data-le-scroll]")])).toEqual([1, null]);
}, 30_000);

it("shows a generated slide with its own fonts, formulas and fitted sizes", async () => {
  for (const html of [SHORT.concept_diagram, filled(1).worked_example]) {
    await show(html, "generated");
    const { html: copy } = await snapshot(FAR);
    expect(await difference(await renderPicture({ html: copy, source: "generated", bbox: FAR, strokes: [] }))).toBeLessThan(0.004);
  }
}, 30_000);

it("reads the words inside the box that was asked about", async () => {
  await show('<body style="margin:0;font:60px sans-serif"><p style="margin:0">Left words</p><p style="position:absolute;left:1200px;top:800px">Right words</p>', "upload");
  expect((await snapshot([0.6, 0.7, 1, 1])).text).toBe("Right words");
});

it("puts the marks where they were made, in the colour the prompt names", async () => {
  const html = "<!doctype html><body style='background:#fff'>";
  const pixel = async (picture: Buffer, x: number, y: number) => [...await sharp(picture).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer()];
  const isInk = ([r, g, b]: number[]) => r > 200 && g < 90 && b > 150;
  const drawn = await renderPicture({ html, source: "upload", bbox: [0.2, 0.2, 0.6, 0.6], strokes: [[[0.25, 0.5], [0.5, 0.5], [0.75, 0.5]]] });
  expect([isInk(await pixel(drawn, 960, 540)), isInk(await pixel(drawn, 960, 640))]).toEqual([true, false]);
  const framed = await renderPicture({ html, source: "upload", bbox: [0.25, 0.25, 0.75, 0.75], strokes: [] });
  expect([isInk(await pixel(framed, 480 - 8, 540)), isInk(await pixel(framed, 960, 540))]).toEqual([true, false]);
}, 20_000);

it("runs nothing and reaches nothing while it makes a picture", async () => {
  const html = `<!doctype html><body style="background:#fff"><script>document.body.style.background="#000"</script><img src="http://127.0.0.1:1/x.png" onerror="document.body.style.background='#000'">`;
  const { dominant } = await sharp(await renderPicture({ html, source: "generated", bbox: FAR, strokes: [] })).stats();
  expect(dominant.r).toBeGreaterThan(200);
}, 20_000);

it("is there for the question, for a second try after a restart, and not for a made-up id", async () => {
  const id = startPicture({ html: "<!doctype html><p>x", source: "upload", bbox: FAR, strokes: [] });
  const first = await readPicture(id);
  expect(first).toMatch(/^data:image\/webp;base64,/);
  expect(await readPicture(id)).toBe(first); // now from disk
  for (const bad of [undefined, "", "pic_nothere00", "../../etc/passwd", "pic_../../x"]) expect(await readPicture(bad)).toBeNull();
}, 20_000);

it("reaches a question that went to another server: from storage, waiting while it's on its way", async () => {
  const { storage } = await import("../../lib/storage");
  const { keepingPicture } = await import("../../lib/picture");
  const id = startPicture({ html: "<!doctype html><p>y", source: "upload", bbox: FAR, strokes: [] });
  // That server has nothing in memory, and asks before the picture is written.
  (globalThis as unknown as { __learneasePictures: { unused: Map<string, unknown> } }).__learneasePictures.unused.delete(id);
  expect(await storage().get(`pictures/${id}.webp`)).toBeNull();
  expect(await readPicture(id)).toMatch(/^data:image\/webp;base64,/);
  await keepingPicture(id);
  // One that couldn't be made says so, and one made long ago that isn't there isn't waited for.
  const failed = `pic_${Date.now().toString(36)}failedfailed`;
  await storage().put(`pictures/${failed}.failed`, "");
  const started = Date.now();
  expect(await readPicture(failed)).toBeNull();
  expect(await readPicture(`pic_${(Date.now() - 60_000).toString(36)}gonegonegone`)).toBeNull();
  expect(Date.now() - started).toBeLessThan(1_000);
}, 20_000);
