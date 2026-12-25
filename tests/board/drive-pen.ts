// The student's own pen and a drawing as a thing on the board, in headless Chromium on /dev/board. Run it by hand against a
// dev server:  pnpm tsx tests/board/drive-pen.ts http://localhost:3111 /some/folder
// Checks: their lines are seen for what they are (a ring round a word, a line under a stroke, a drawing of their own), undo,
// rubbing out and Escape work, one stroke of a drawing can be picked, a drawing moves and grows as a whole with the keyboard,
// its handle can be reached with the mouse beside another thing, it opens alone, a finger draws like a mouse and two scroll, a
// finger's first tap on a thing presses none of its tools, an arrow may come in two strokes, nothing in the bar is cut off
// on a narrow board, and what is drawn on a phone is on the same words on a wide screen.
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";
import type { BoardEvent, BoardThing } from "@/lib/board/types";
import { letIn } from "../remote";
import { CARDS, place } from "@/app/dev/board/script";
import { BOARDS } from "./drawings";

const [base = "http://localhost:3111", out = "/tmp/board-pen"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const ok = (what: string) => console.log(`ok  ${what}`);
const events = (page: Page) => page.evaluate(() => window.__board!.events as BoardEvent[]);
const things = (page: Page) => page.evaluate(() => window.__board!.things as BoardThing[]);
const drewLast = async (page: Page) => { const e = (await events(page)).filter((x) => x.type === "drew").at(-1); assert.ok(e?.type === "drew"); return e; };

async function put(page: Page, n: number) {
  await page.goto(`${base}/dev/board?case=draw`, { timeout: 90000 });
  await page.waitForFunction(() => !!window.__board?.put, null, { timeout: 60000 });
  await page.evaluate((list) => window.__board!.put!(list), BOARDS[n].items as never);
  await page.waitForTimeout(1200);
}
/** A line through these points of the screen, drawn as a hand would: many small steps. */
async function line(page: Page, points: [number, number][]) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...p, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(150);
}
const round = (b: { x: number; y: number; width: number; height: number }, by: number): [number, number][] =>
  Array.from({ length: 29 }, (_, i) => { const a = -2 + (i / 28) * Math.PI * 2.05; return [b.x + b.width / 2 + (b.width / 2 + by) * Math.cos(a), b.y + b.height / 2 + (b.height / 2 + by) * Math.sin(a)]; });
const at = async (page: Page, css: string) => (await page.locator(css).first().boundingBox())!;

async function main() {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1560, height: 1000 } });
    await letIn(context, base);
    const page = await context.newPage(), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) problems.push(m.text().slice(0, 300)); });
    await put(page, 0);

    // Text is written line by line, as a hand does it: half way, its first lines are there and its last ones aren't.
    await page.evaluate(() => window.__board!.put!([{ type: "write", id: "t9", kind: "text", text: "Friction only answers a push. It grows as far as it has to, and no further, so a crate you push gently doesn't move. Push harder than $\\mu F_N$ and it slides.", place: { where: "next", of: null, col: null, row: null, w: 5, h: null } }] as never, 2.4));
    const seen: number[][] = [];
    for (let i = 0; i < 12; i++) { await page.waitForTimeout(150); seen.push(await page.locator('[data-id="t9"]').evaluate((el: HTMLElement) => [parseFloat(el.style.maskSize.split(",")[0]?.split(" ")[1] || "0") || 0, parseFloat(el.style.maskSize.split(",")[1]?.trim().split(" ")[1] || "0") || 0, el.offsetHeight])); }
    const under = seen.filter(([, line]) => line > 0);
    assert.ok(under.length > 3 && under.every(([, line, all]) => line < all / 2) && under.at(-1)![0] > under[0][0], JSON.stringify(seen));
    ok(`a text of several lines is written line by line (${under.map(([done]) => Math.round(done)).join(", ")} px done of ${under[0][2]})`);
    await put(page, 0);

    const pen = page.locator(".bd-draw-button");
    await pen.click();
    await line(page, round(await at(page, '[data-thing="t1"] strong'), 9));
    let e = await drewLast(page);
    assert.equal(e.id, "t1");
    assert.match(e.stroke.seen, /friction/);
    ok(`a ring round a word: ${e.id}, "${e.stroke.seen}"`);

    const w = await at(page, '[data-thing="s1"] [data-label="up"]');
    await line(page, [[w.x, w.y + w.height + 3], [w.x + w.width / 2, w.y + w.height + 4], [w.x + w.width, w.y + w.height + 2]]);
    e = await drewLast(page);
    assert.equal(e.id, "s1");
    assert.match(e.stroke.seen, /s1\.up/);
    ok(`a line under a label of his drawing: ${e.id}, "${e.stroke.seen}"`);

    const t = await at(page, '[data-thing="t1"]');
    await line(page, round({ x: t.x + 90, y: t.y + 250, width: 110, height: 90 }, 0));
    await line(page, [[t.x + 145, t.y + 340], [t.x + 146, t.y + 420]]);
    const own = (await things(page)).filter((x) => x.id.startsWith("yours"));
    assert.equal(own.length, 1);
    assert.equal(own[0].item.type === "sketch" && own[0].item.strokes.length, 2);
    ok("two lines beside each other on the empty board: one drawing of their own");
    await page.screenshot({ path: `${out}/1-pen.png` });

    await page.getByRole("button", { name: "Undo" }).click();
    assert.equal((await events(page)).at(-1)?.type, "rubbed");
    await page.getByRole("button", { name: "Rub out" }).click();
    const ring = (await at(page, '[data-thing="t1"] strong'));
    await line(page, [[ring.x - 40, ring.y + ring.height / 2], [ring.x + 20, ring.y + ring.height / 2]]);
    assert.equal((await things(page)).find((x) => x.id === "t1")!.item.marks?.filter((m) => m.by === "student").length ?? 0, 0);
    ok("undo takes the last line back, and the pen turned round rubs out a line it goes over");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".bd-pen-layer").count(), 0);
    ok("Escape puts the pen down");

    const l = await at(page, '[data-thing="s1"] [data-stroke="ladder"]');
    await page.mouse.click(l.x + l.width / 4, l.y + (l.height * 3) / 4);
    await page.waitForTimeout(100);
    const picked = (await events(page)).at(-1)!;
    assert.deepEqual([picked.type, picked.type === "selected" && picked.id, picked.type === "selected" && picked.text], ["selected", "s1", "ladder"]);
    ok("a press on one stroke picks that stroke by its name");
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/2-picked.png` });

    const before = (await things(page)).find((x) => x.id === "s1")!.rect!;
    await page.locator('[data-thing="s1"]').focus();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await page.waitForTimeout(1000);
    const bigger = (await things(page)).find((x) => x.id === "s1")!.rect!;
    assert.ok(bigger.w === before.w + 2 && bigger.h > before.h, JSON.stringify([before, bigger]));
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(1000);
    // Down past what lies below it, as any thing.
    assert.ok((await things(page)).find((x) => x.id === "s1")!.rect!.row > bigger.row);
    ok("with the keyboard a drawing grows as a whole, and moves");
    await page.screenshot({ path: `${out}/3-bigger.png` });

    await page.locator('[data-thing="s1"]').hover();
    await page.locator('[data-thing="s1"]').getByRole("button", { name: "Open alone" }).click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/4-alone.png` });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".bd-focus").count(), 0);
    ok("it opens alone, and Escape closes it");

    // The bar of a narrow board: everything there, nothing cut off or lying over something else.
    const side = 1560 - (await page.locator(".bd-pane").boundingBox())!.width;
    for (const width of [1200, 700, 420]) {
      await page.setViewportSize({ width: Math.round(side + width), height: 900 });
      await page.waitForTimeout(500);
      if (await page.locator(".bd-pen-tools").count() === 0) await pen.click();
      await page.waitForTimeout(200);
      const pane = await at(page, ".bd-pane");
      for (const css of [".bd-bar > *", ".bd-pen-tools > button"]) for (const b of await page.locator(css).all()) {
        const r = await b.boundingBox();
        if (r && r.width) assert.ok(r.x >= pane.x - 1 && r.x + r.width <= pane.x + pane.width + 1, `${css} is cut off at ${width}: ${JSON.stringify(r)} in ${JSON.stringify(pane)}`);
      }
      await page.locator(".bd-pane").screenshot({ path: `${out}/5-bar-${width}.png` });
    }
    ok("the bar with the pen's tools in it fits at 1200, 700 and 420 pixels");

    // A board full of their lines says so at any width, whole and outside the bar's buttons.
    await page.evaluate(() => {
      const strokes = Array.from({ length: 200 }, (_, i) => ({ id: `pen${i + 100}`, draw: "pen", path: [[(i % 20) * 9, Math.floor(i / 20) * 5], [(i % 20) * 9 + 5, Math.floor(i / 20) * 5 + 3]], seen: "a line" }));
      window.__board!.put!([{ type: "sketch", id: "yours99", kind: "pen", units: [272, 172], place: { where: "cell", of: null, col: 9, row: 30, w: 3, h: null }, strokes }] as never);
    });
    for (const width of [1300, 1100, 700, 420]) {
      await page.setViewportSize({ width: Math.round(side + width), height: 900 });
      await page.waitForTimeout(500);
      const hint = page.locator(".bd-pen-hint[data-full]"), box = (await hint.boundingBox())!, pane = await at(page, ".bd-pane");
      const whole = await hint.evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1);
      assert.ok(whole && box.height < 60 && box.x >= pane.x && box.x + box.width <= pane.x + pane.width && box.y >= pane.y, `full, at ${width}: ${JSON.stringify([box, pane])}`);
      for (const b of await page.locator(".bd-bar button").all()) { const r = await b.boundingBox(); if (r) assert.ok(r.x >= box.x + box.width || r.x + r.width <= box.x || r.y >= box.y + box.height || r.y + r.height <= box.y, `it lies on a button at ${width}`); }
    }
    ok("a board full of their lines says so at any width");
    await put(page, 0);
    await page.setViewportSize({ width: Math.round(side + 420), height: 900 });
    await page.waitForTimeout(500);
    if (await page.locator(".bd-pen-tools").count() === 0) await pen.click();

    // On a phone the things stand one below another, big enough to read, and what they draw stays on what it was drawn on.
    await page.locator(".bd-scroll").evaluate((el) => el.scrollTo(0, 0));
    const word = page.locator('[data-thing="t1"] strong');
    await line(page, round(await at(page, '[data-thing="t1"] strong'), 6));
    assert.match((await drewLast(page)).stroke.seen, /friction/);
    const size = await word.evaluate((el: HTMLElement) => parseFloat(getComputedStyle(el).fontSize) * (el.getBoundingClientRect().width / el.offsetWidth));
    assert.ok(size >= 14, `text is ${size}px at 420`);
    const rects = JSON.stringify((await things(page)).map((x) => [x.id, x.rect]));
    await page.screenshot({ path: `${out}/6-phone.png` });
    await page.setViewportSize({ width: 1560, height: 1000 });
    await page.waitForTimeout(800);
    const lines = page.locator('[data-thing="t1"] .bd-marks [data-color="you"] .bd-line'), mark = (await lines.first().boundingBox())!, now = await at(page, '[data-thing="t1"] strong');
    assert.ok(Math.abs(mark.x + mark.width / 2 - now.x - now.width / 2) < 8 && Math.abs(mark.y + mark.height / 2 - now.y - now.height / 2) < 8, JSON.stringify([mark, now]));
    assert.equal(JSON.stringify((await things(page)).map((x) => [x.id, x.rect])), rects);
    ok(`at 420 pixels the text is ${size.toFixed(1)} px, and a ring drawn there is round its word on a wide board too`);

    // An arrow in two goes, as people draw one.
    await page.locator('[data-thing="s1"]').evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(200);
    const s = await at(page, '[data-thing="s1"] [data-label="up"]'), tip = await at(page, '[data-thing="s1"] [data-label="weight"]');
    const a: [number, number] = [s.x + s.width / 2, s.y + s.height + 6], z: [number, number] = [tip.x + tip.width / 2, tip.y - 6];
    await line(page, [a, z]);
    const shaft = await drewLast(page), back = Math.atan2(a[1] - z[1], a[0] - z[0]), barb = (r: number): [number, number] => [z[0] + 18 * Math.cos(back + r), z[1] + 18 * Math.sin(back + r)];
    await line(page, [barb(0.6), z, barb(-0.6)]);
    e = await drewLast(page);
    assert.ok(e.stroke.seen.startsWith(`the head of ${shaft.stroke.id}, which makes it an arrow from`), `${shaft.stroke.seen} / ${e.stroke.seen}`);
    ok(`an arrow in two strokes: "${shaft.stroke.seen}", then "${e.stroke.seen}"`);
    await context.close();

    // From a thing's own words to its handle, over the edge of the thing on its left, and by the handle to another place.
    const desk = await browser.newContext({ viewport: { width: 1560, height: 1000 } });
    await letIn(desk, base);
    const wide = await desk.newPage();
    await put(wide, 0);
    const pair = (["a1", "a2"] as const).map((id, i) => ({ type: "write", id, kind: "text", text: "Friction only answers a push, and it grows as far as it has to.", place: place({ where: "cell", col: 1 + i * 6, row: 40, w: 6 }) }));
    await wide.evaluate((list) => window.__board!.put!(list), pair as never);
    await wide.locator('[data-thing="a2"]').scrollIntoViewIfNeeded();
    await wide.waitForTimeout(900);
    const box = await at(wide, '[data-thing="a2"]'), grip = await at(wide, '[data-thing="a2"] .bd-grip'), was = (await things(wide)).find((t) => t.id === "a2")!.rect!;
    await wide.mouse.move(box.x + 60, box.y + 14);
    await wide.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2, { steps: 20 });
    await wide.waitForTimeout(300);
    assert.equal(await wide.locator('[data-thing="a2"] .bd-grip').evaluate((el) => getComputedStyle(el).opacity), "1", "the handle is still there when the mouse gets to it");
    await wide.mouse.down();
    await wide.mouse.move(grip.x - 200, grip.y + 300, { steps: 12 });
    await wide.mouse.up();
    await wide.waitForTimeout(600);
    assert.notDeepEqual((await things(wide)).find((t) => t.id === "a2")!.rect, was);
    ok("the mouse gets to the handle of a thing with another right on its left, and moves it");
    await desk.close();

    // A finger draws like a mouse: the board doesn't scroll away under it.
    const touch = await browser.newContext({ viewport: { width: 1000, height: 800 }, hasTouch: true });
    await letIn(touch, base);
    const tab = await touch.newPage();
    await put(tab, 5);
    await tab.locator(".bd-draw-button").tap();
    const n = await at(tab, '[data-thing="s1"] [data-label="n"]'), cdp = await touch.newCDPSession(tab), way = round(n, 14);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: way[0][0], y: way[0][1] }] });
    for (const [x, y] of way.slice(1)) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await tab.waitForTimeout(200);
    e = await drewLast(tab);
    assert.match(e.stroke.seen, /s1\.n/);
    ok(`a finger draws too: ${e.id}, "${e.stroke.seen}"`);
    // Two fingers scroll the board, and leave no line.
    const drew = (await events(tab)).filter((x) => x.type === "drew").length, pane = await at(tab, ".bd-scroll"), finger = (y: number) => [0, 1].map((id) => ({ id, x: pane.x + 200 + id * 80, y }));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: finger(pane.y + 500).slice(0, 1) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: finger(pane.y + 500) });
    for (let y = 490; y > 380; y -= 10) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: finger(pane.y + y) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await tab.waitForTimeout(200);
    const top = await tab.locator(".bd-scroll").evaluate((el) => el.scrollTop);
    assert.ok(top > 60, `scrolled ${top}px`);
    assert.equal((await events(tab)).filter((x) => x.type === "drew").length, drew);
    ok(`two fingers scroll it (${Math.round(top)} px) and draw nothing`);

    // The tools come out by the same tap that picks a thing, right under the finger: that tap presses none of them, the next one does.
    for (const label of ["Bigger text", "Open alone"]) {
      await put(tab, 5);
      await tab.evaluate((list) => window.__board!.put!(list), [{ type: "widget", id: "c1", widget: CARDS, place: place({ where: "cell", col: 1, row: 1, w: 8, h: 8 }) }] as never);
      await tab.locator('[data-thing="c1"]').scrollIntoViewIfNeeded();
      await tab.waitForTimeout(1500);
      const tool = await at(tab, `[data-thing="c1"] .bd-tools button[aria-label="${label}"]`), tap = () => tab.touchscreen.tap(tool.x + tool.width / 2, tool.y + tool.height / 2);
      const pressed = async () => (await events(tab)).filter((x) => x.type === "sized" || (x.type === "pressed" && x.button === "focus")).length;
      await tap();
      await tab.waitForTimeout(500);
      assert.equal(await pressed(), 0, `the first tap pressed "${label}"`);
      assert.equal(await tab.locator('[data-thing="c1"]').getAttribute("data-selected"), "");
      await tap();
      await tab.waitForTimeout(300);
      assert.equal(await pressed(), 1, `the second tap pressed "${label}"`);
    }
    ok("a finger's first tap on a widget's title bar picks the widget, and only the next one presses a tool");
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
