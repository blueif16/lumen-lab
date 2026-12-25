// Drives /dev/board in headless Chromium and checks what the board does, with screenshots. Run it by hand against a dev server:
//   pnpm tsx tests/board/drive.ts http://localhost:3122 /some/folder
// Checks: things land in order as the pretend voice reaches them, a widget whose turn comes early shows its card, text is
// measured and reported, nothing overlaps, selecting a thing and words in it, dragging by the handle and with the keyboard,
// both layouts, Return, following the newest thing without pulling the view away, and opening the board again.
import { strict as assert } from "node:assert";
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { letIn } from "../remote";
import { rowsFor, settle as settleRect } from "@/lib/board/place";
import { BOARD_WIDTH_PX, COLUMN_PX, type BoardEvent, type BoardThing, type Rect } from "@/lib/board/types";
import { TURNS } from "@/app/dev/board/script";

const [base = "http://localhost:3122", out = "/tmp/board-shots"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

interface Logged { at: number; source: string; text: string }
interface State { events: BoardEvent[]; log: Logged[]; things: BoardThing[]; turnDone: number }
const state = (page: Page) => page.evaluate(() => window.__board as unknown as State);
const overlaps = (a: Rect, b: Rect) => a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;
const passed: string[] = [];
const ok = (what: string) => { passed.push(what); console.log(`ok  ${what}`); };

async function settle(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(150);
}
const shot = async (page: Page, name: string) => { await settle(page); await page.screenshot({ path: `${out}/${name}.png` }); };
/** Board pixels to screen pixels: the canvas is BOARD_WIDTH_PX board pixels wide. */
const scaleOf = (page: Page) => page.locator(".bd-canvas").evaluate((el, w) => el.getBoundingClientRect().width / w, BOARD_WIDTH_PX);
const box = async (page: Page, id: string) => (await page.locator(`[data-thing="${id}"]`).boundingBox())!;
const newEvents = async (page: Page, from: number) => (await state(page)).events.slice(from);

async function main() {
  const browser = await chromium.launch();
  // Wide and not very tall, so the board grows past the bottom of the view during the second turn.
  const context = await browser.newContext({ viewport: { width: 1920, height: 1000 } });
  await letIn(context, base);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await page.goto(`${base}/dev/board?pace=4&play=1`);

  /* ---------- turn 1: order, the early widget, measuring ---------- */
  // While he talks about f1, the page's cursor (placed from onRects) is at its left edge.
  await page.waitForFunction(() => document.querySelector("[data-caption]")?.textContent?.startsWith("Each step moves"), null, { timeout: 30000 });
  await page.waitForTimeout(650);
  const cursor = (await page.locator("svg.fixed").boundingBox())!, f1At = await box(page, "f1");
  assert.ok(Math.abs(cursor.x + cursor.width - f1At.x) < 12 && cursor.y > f1At.y - 12 && cursor.y < f1At.y + f1At.height, `cursor ${JSON.stringify(cursor)} vs f1 ${JSON.stringify(f1At)}`);
  assert.equal(await page.locator('[data-thing="f1"]').getAttribute("data-speaking"), "");
  ok("where things are reaches the page (onRects): the cursor is at the thing he talks about, which is marked");

  await page.waitForFunction(() => window.__board?.log.some((l) => l.text.startsWith("lab1: its turn came")), null, { timeout: 30000 });
  await page.waitForTimeout(250);
  assert.equal(await page.locator('[data-thing="lab1"] .bd-wait-status').innerText(), "Building the lab");
  assert.equal(await page.locator('[data-thing="lab1"] .bd-frame').count(), 0, "no frame before the widget has arrived");
  await shot(page, "1-building");
  ok("a widget whose turn comes before it arrives shows its card, without a frame");

  await page.waitForFunction(() => window.__board?.turnDone === 1, null, { timeout: 30000 });
  await page.waitForFunction(() => window.__board?.things.every((t) => t.status !== "building"), null, { timeout: 5000 });
  let s = await state(page);
  const heardAt = new Map(s.log.filter((l) => l.source === "voice" && l.text.includes('"heard"')).map((l) => [JSON.parse(l.text).sayId as string, l.at]));
  const placedAt = new Map<string, number>();
  for (const l of s.log) if (l.source === "board" && l.text.includes('"placed"')) { const e = JSON.parse(l.text); if (!placedAt.has(e.id)) placedAt.set(e.id, l.at); }
  let say = 0;
  const order: string[] = [];
  for (const step of TURNS[0].steps) {
    if (step.type === "say") { say++; continue; }
    if (step.type !== "write" && step.type !== "widget") continue;
    order.push(step.id);
    const after = say ? heardAt.get(`t1.${say}`)! : 0;
    const at = placedAt.get(step.id)!;
    assert.ok(at !== undefined, `${step.id} was placed`);
    // Text is written while he says the line before it, once its writing fills what is left of the line. A widget comes at the
    // line's end, the card of an early one too: that is when its turn comes.
    const from = step.type === "write" && say ? (heardAt.get(`t1.${say - 1}`) ?? 0) : after;
    assert.ok(at >= from - 0.05, `${step.id} landed at ${at}s, before the voice reached it (${from}s)`);
    assert.ok(at - after < 0.6, `${step.id} landed ${(at - after).toFixed(2)}s after the voice reached it`);
  }
  assert.deepEqual([...placedAt.keys()].filter((id) => order.includes(id)), order, "placed in the order they were written");
  ok(`things land in order, each when the voice reaches it (${order.map((id) => `${id} ${placedAt.get(id)!.toFixed(2)}s`).join(", ")})`);

  const measured = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".bd-content[data-id]")].map((el) => ({
    id: el.dataset.id!, content: el.offsetHeight, box: (el.parentElement as HTMLElement).offsetHeight,
  })));
  for (const m of measured) {
    const thing = s.things.find((t) => t.id === m.id)!;
    assert.equal(thing.rect!.h, rowsFor(m.content), `${m.id}: reported ${thing.rect!.h} rows for ${m.content}px of text`);
    assert.equal(m.box, thing.rect!.h * 40, `${m.id}: drawn as tall as reported`);
  }
  const rects = s.things.map((t) => ({ id: t.id, rect: t.rect! }));
  for (const a of rects) for (const b of rects) if (a.id < b.id) assert.ok(!overlaps(a.rect, b.rect), `${a.id} overlaps ${b.id}`);
  ok(`text is measured and reported (${measured.map((m) => `${m.id} ${m.content}px → ${rowsFor(m.content)} rows`).join(", ")}); nothing overlaps`);
  await shot(page, "2-turn-1");

  /* ---------- selecting ---------- */
  let from = s.events.length;
  const t1 = await box(page, "t1");
  await page.mouse.click(t1.x + t1.width * 0.6, t1.y + 12);
  await page.waitForTimeout(100);
  assert.deepEqual(await newEvents(page, from), [{ type: "selected", id: "t1", text: null }]);
  ok("a click on a thing selects it");

  from = (await state(page)).events.length;
  const word = await page.locator('[data-id="t1"] strong').evaluate((el) => {
    const r = document.createRange();
    const text = el.lastChild!;
    r.setStart(text, 1); r.setEnd(text, 6);
    const b = r.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.mouse.dblclick(word.x, word.y);
  await page.waitForTimeout(100);
  const picked = await newEvents(page, from);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].type === "selected" && picked[0].id, "t1");
  assert.ok(picked[0].type === "selected" && picked[0].text && /^times$/.test(picked[0].text), `selected words: ${JSON.stringify(picked[0])}`);
  await shot(page, "3-selected-words");
  ok(`selecting words reports them (${JSON.stringify(picked[0])})`);

  from = (await state(page)).events.length;
  const board = (await page.locator(".bd-canvas").boundingBox())!;
  await page.mouse.click(board.x + board.width - 30, t1.y + t1.height + 30);
  await page.waitForTimeout(100);
  assert.deepEqual(await newEvents(page, from), [{ type: "selected", id: null, text: null }]);
  ok("a click on the empty board selects nothing");

  /* ---------- dragging ---------- */
  s = await state(page);
  from = s.events.length;
  const f1 = s.things.find((t) => t.id === "f1")!.rect!;
  const bottomRow = Math.max(...s.things.map((t) => t.rect!.row + t.rect!.h - 1));
  const target = { col: 3, row: bottomRow + 2 };
  const scale = await scaleOf(page);
  await page.locator('[data-thing="f1"]').hover();
  const grip = (await page.locator('[data-thing="f1"] .bd-grip').boundingBox())!;
  const gx = grip.x + grip.width / 2, gy = grip.y + grip.height / 2;
  const dx = (target.col - f1.col) * COLUMN_PX * scale, dy = (target.row - f1.row) * 40 * scale;
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(gx + (dx * i) / 12, gy + (dy * i) / 12);
  await page.waitForTimeout(150);
  assert.equal(await page.locator(".bd-ghost").count(), 1, "the place it will land on shows while dragging");
  await page.screenshot({ path: `${out}/4-dragging.png` });
  await page.mouse.up();
  await page.waitForTimeout(100);
  const moved = await newEvents(page, from);
  assert.deepEqual(moved, [{ type: "moved", id: "f1", rect: { ...f1, ...target } }], JSON.stringify(moved));
  await settle(page);
  const f1Box = await box(page, "f1"), canvas = (await page.locator(".bd-canvas").boundingBox())!;
  assert.ok(Math.abs((f1Box.x - canvas.x) / scale - (target.col - 1) * COLUMN_PX) < 2 && Math.abs((f1Box.y - canvas.y) / scale - (target.row - 1) * 40) < 2, "drawn where it was dropped");
  await shot(page, "5-dropped");
  ok(`dragging by the handle snaps to the grid and reports moved (${JSON.stringify(moved[0])})`);

  // Dropped on top of another thing, it goes below it.
  s = await state(page);
  from = s.events.length;
  const n1 = s.things.find((t) => t.id === "n1")!.rect!;
  const lab = s.things.find((t) => t.id === "lab1")!.rect!;
  await page.locator('[data-thing="n1"]').hover();
  const ngrip = (await page.locator('[data-thing="n1"] .bd-grip').boundingBox())!;
  const nx = ngrip.x + ngrip.width / 2, ny = ngrip.y + ngrip.height / 2;
  await page.mouse.move(nx, ny);
  await page.mouse.down();
  const ldx = (lab.col - n1.col) * COLUMN_PX * scale, ldy = (lab.row + 1 - n1.row) * 40 * scale;
  for (let i = 1; i <= 10; i++) await page.mouse.move(nx + (ldx * i) / 10, ny + (ldy * i) / 10);
  await page.mouse.up();
  await page.waitForTimeout(100);
  const onTop = await newEvents(page, from);
  assert.equal(onTop.length, 1);
  const landed = onTop[0].type === "moved" ? onTop[0].rect : null;
  // Below the lab, and moved further down if that would overlap something else (the resolver's rule).
  const besides = (await state(page)).things.filter((t) => t.id !== "n1" && t.rect).map((t) => t.rect!);
  const clear = (r: Rect) => besides.every((o) => r.col + r.w <= o.col || o.col + o.w <= r.col || r.row + r.h <= o.row || o.row + o.h <= r.row);
  assert.ok(landed && landed.row >= lab.row + lab.h && clear(landed), `dropped on the lab, it went below it: ${JSON.stringify(onTop)}`);
  ok(`a thing dropped on another goes below it (${JSON.stringify(landed)})`);

  /* ---------- the keyboard ---------- */
  from = (await state(page)).events.length;
  await page.locator('[data-thing="n1"]').focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(1000);
  const keys = await newEvents(page, from);
  s = await state(page);
  const others = s.things.filter((t) => t.id !== "n1").map((t) => ({ id: t.id, rect: t.rect! }));
  const expected = settleRect({ ...landed!, col: landed!.col + 1, row: landed!.row + 2 }, others);
  assert.deepEqual(keys, [{ type: "selected", id: "n1", text: null }, { type: "moved", id: "n1", rect: expected }], JSON.stringify(keys));
  ok(`the keyboard selects (Enter) and moves (arrows) a thing (${JSON.stringify(keys[1])})`);
  await page.keyboard.press("Escape");

  /* ---------- layouts ---------- */
  from = (await state(page)).events.length;
  await page.getByRole("button", { name: "Side by side" }).click();
  await page.waitForTimeout(700);
  const main = (await page.locator("main").boundingBox())!;
  const slidePane = (await page.locator(".bd-slide").boundingBox())!;
  assert.ok(Math.abs(slidePane.width - main.width / 2) < 2, `the slide takes half: ${slidePane.width} of ${main.width}`);
  assert.ok(await page.locator(".bd-slide-box").isVisible());
  const halfScale = await scaleOf(page);
  // Half as wide, it isn't drawn half as big: everything has the whole width, one below another.
  const columns = await page.locator(".bd-widget").evaluateAll((els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().left)))].length);
  assert.ok(28 * halfScale >= 15 && columns <= 1, `in half: ${scale.toFixed(3)} → ${halfScale.toFixed(3)}, his text at ${(28 * halfScale).toFixed(1)} px, widgets at ${columns} places from the left`);
  await shot(page, "6-half");
  await page.getByRole("button", { name: "Full board" }).click();
  await page.waitForTimeout(700);
  assert.ok(((await page.locator(".bd-slide").boundingBox())?.width ?? 0) < 1, "full: the slide is out of view");
  const pressed = (await newEvents(page, from)).filter((e) => e.type === "pressed");
  assert.deepEqual(pressed, [{ type: "pressed", button: "half", id: null }, { type: "pressed", button: "full", id: null }]);
  const calls = (await state(page)).log.filter((l) => l.text.startsWith("onLayout")).map((l) => l.text);
  assert.deepEqual(calls.slice(-2), ["onLayout(half)", "onLayout(full)"]);
  ok("the switch shows the slide beside the board and back, reports pressed and calls onLayout");

  /* ---------- turn 2: following, his own move, layout and remove ---------- */
  await page.getByRole("button", { name: "2×" }).click();
  await page.getByRole("button", { name: /Turn 2/ }).click();
  // He writes below what's in view: the board follows him.
  await page.waitForFunction(() => window.__board?.events.some((e) => e.type === "placed" && e.id === "t2"), null, { timeout: 30000 });
  await page.waitForTimeout(700);
  const followed = await page.locator(".bd-scroll").evaluate((el) => el.scrollTop);
  assert.ok(followed > 0, "the board scrolled to follow him");
  const t2 = await box(page, "t2"), view = (await page.locator(".bd-scroll").boundingBox())!;
  assert.ok(t2.y >= view.y - 1 && t2.y + t2.height <= view.y + view.height + 1, "the newest thing is in view");
  ok(`the board follows the newest thing (scrolled ${Math.round(followed)}px)`);
  // The student scrolls up to read while he talks: his next move doesn't pull the view back.
  from = (await state(page)).events.length;
  await page.mouse.move(view.x + view.width / 2, view.y + 200);
  await page.mouse.wheel(0, -4000);
  await page.waitForTimeout(400);
  const top = await page.locator(".bd-scroll").evaluate((el) => el.scrollTop);
  assert.equal(top, 0);
  await page.waitForFunction((n) => window.__board?.events.slice(n).some((e) => e.type === "placed" && e.id === "n1"), from, { timeout: 30000 });
  await page.waitForTimeout(600);
  const n1Now = (await state(page)).things.find((t) => t.id === "n1")!.rect!;
  const visibleRows = await page.locator(".bd-scroll").evaluate((el, sc) => el.clientHeight / (40 * sc), await scaleOf(page));
  assert.ok(n1Now.row > visibleRows, `this check needs n1 to move out of view: row ${n1Now.row}, ${visibleRows.toFixed(1)} rows in view`);
  assert.equal(await page.locator(".bd-scroll").evaluate((el) => el.scrollTop), top, "the view stayed where the student put it");
  await page.getByRole("button", { name: /New on the board/ }).waitFor({ timeout: 2000 });
  await shot(page, "7-scrolled-away");
  ok("scrolled away, the view stays and a button offers the newest thing");
  await page.getByRole("button", { name: /New on the board/ }).click();
  await page.waitForTimeout(900);
  const n1b = await box(page, "n1"), view2 = (await page.locator(".bd-scroll").boundingBox())!;
  assert.ok(n1b.y >= view2.y && n1b.y + n1b.height <= view2.y + view2.height, "the button brings the newest thing into view");
  assert.equal(await page.getByRole("button", { name: /New on the board/ }).count(), 0);
  ok("the button scrolls to the newest thing");

  await page.waitForFunction(() => window.__board?.things.some((t) => t.id === "c1" && t.status === "failed"), null, { timeout: 30000 });
  await page.waitForTimeout(450);
  assert.equal(await page.locator('[data-thing="c1"] .bd-wait[data-failed] .bd-wait-status').innerText(), "This one didn't come out right.");
  assert.equal(await page.locator('[data-thing="c1"] .bd-frame').count(), 0, "a failed widget's frame is taken away");
  await shot(page, "8a-failed");
  ok("a widget that failed shows a quiet failed card");

  await page.waitForFunction(() => window.__board?.turnDone === 2, null, { timeout: 40000 });
  await page.waitForTimeout(600);
  s = await state(page);
  assert.equal(await page.locator('[data-thing="c1"]').count(), 0, "the failed cards were taken off");
  assert.ok(s.log.some((l) => l.text === "he switched to half"));
  assert.equal(await page.locator(".bd-root").getAttribute("data-layout"), "half");
  const n1Placed = s.events.filter((e) => e.type === "placed" && e.id === "n1").at(-1);
  const f2 = s.things.find((t) => t.id === "f2")!.rect!;
  assert.ok(n1Placed?.type === "placed" && n1Placed.rect.row === f2.row && n1Placed.rect.col === f2.col + f2.w, `his move put n1 right of f2: ${JSON.stringify(n1Placed)}`);
  const all = s.things.map((t) => ({ id: t.id, rect: t.rect! }));
  for (const a of all) for (const b of all) if (a.id < b.id) assert.ok(!overlaps(a.rect, b.rect), `${a.id} overlaps ${b.id}`);
  await shot(page, "8-turn-2-half");
  ok("his own move, layout switch and remove work; nothing overlaps");

  /* ---------- Return, and opening it again ---------- */
  from = s.events.length;
  await page.getByRole("button", { name: "Back to the slide" }).click();
  await page.waitForTimeout(200);
  assert.deepEqual(await newEvents(page, from), [{ type: "pressed", button: "return", id: null }]);
  assert.ok((await state(page)).log.some((l) => l.text === "onReturn"));
  assert.equal(await page.locator(".bd-root").count(), 0);
  ok("Return reports pressed and calls onReturn");
  from = (await state(page)).events.length;
  await page.getByRole("button", { name: "Open the board again" }).click();
  await page.waitForTimeout(800);
  assert.deepEqual(await newEvents(page, from), [], "opened again, things keep their places: nothing is placed again");
  const masked = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".bd-content")].filter((el) => el.style.getPropertyValue("mask-image")).length);
  assert.equal(masked, 0, "and nothing is written in again");
  await shot(page, "9-reopened");
  ok("opened again, the board shows what was on it as it was");

  /* ---------- text that grows after it was placed ---------- */
  // Bigger letters, as when a font arrives late: t1 and t2 need more rows. They keep their corner and move down only if they
  // would overlap something; nothing else moves.
  s = await state(page);
  from = s.events.length;
  const before = new Map(s.things.map((t) => [t.id, t.rect!]));
  await page.addStyleTag({ content: ".bd-text .bd-content { font-size: 44px; line-height: 56px; }" });
  await page.waitForTimeout(500);
  const grew = await newEvents(page, from);
  s = await state(page);
  assert.deepEqual(grew.map((e) => e.type === "placed" && e.id).sort(), ["t1", "t2"], JSON.stringify(grew));
  for (const e of grew) {
    if (e.type !== "placed") continue;
    const was = before.get(e.id)!;
    assert.ok(e.rect.h > was.h && e.rect.col === was.col && e.rect.row >= was.row, `${e.id}: ${JSON.stringify(was)} → ${JSON.stringify(e.rect)}`);
  }
  for (const t of s.things) if (t.id !== "t1" && t.id !== "t2") assert.deepEqual(t.rect, before.get(t.id), `${t.id} didn't move`);
  const grown = s.things.map((t) => ({ id: t.id, rect: t.rect! }));
  for (const a of grown) for (const b of grown) if (a.id < b.id) assert.ok(!overlaps(a.rect, b.rect), `${a.id} overlaps ${b.id}`);
  await shot(page, "10-grown");
  ok(`text that grows after it's placed is measured again and pushes nothing over (${grew.map((e) => e.type === "placed" && `${e.id} ${JSON.stringify(before.get(e.id))} → ${JSON.stringify(e.rect)}`).join("; ")})`);

  assert.deepEqual(problems, [], `errors on the page: ${problems.join("\n")}`);
  ok("no errors on the page");
  await browser.close();
  console.log(`\n${passed.length} checks passed. Screenshots in ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
