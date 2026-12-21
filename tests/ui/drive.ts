// Drives /dev/board in headless Chromium and checks the outside every thing shares, with screenshots. Run it by hand against
// a dev server:   pnpm tsx tests/ui/drive.ts http://localhost:3130 /some/folder
// Checks, for a heading, a formula, a note, text, a quiz, cards and a lab alike: making its type bigger and smaller (sized),
// resizing it from its corner in whole columns and rows (moved, and what it now covers moved down as placed), text never
// shorter than its words, dragging it, the keys; his move and size items as his voice reaches them; saving text and a formula
// and opening them from /library; opening a thing alone; a quiz and cards fitting a 6×6 and a 12×8 box in both layouts.
import { strict as assert } from "node:assert";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Frame, type Page } from "playwright";
import { letIn } from "../remote";
import { overlaps } from "@/lib/board/place";
import { TYPE_SCALE } from "@/lib/board/sizes";
import { BOARD_WIDTH_PX, COLUMN_PX, ROW_PX, type BoardEvent, type BoardThing, type Rect } from "@/lib/board/types";

const [base = "http://localhost:3130", out = "/tmp/board-ui-shots"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

interface Logged { at: number; source: string; text: string }
interface State { events: BoardEvent[]; log: Logged[]; things: BoardThing[]; turnDone: number; saved: string[] }
const state = (page: Page) => page.evaluate(() => window.__board as unknown as State);
const passed: string[] = [];
const measured: Record<string, unknown> = {};
const ok = (what: string) => { passed.push(what); console.log(`ok  ${what}`); };

const KINDS = ["hk", "fk", "nk", "tk", "qk", "ck", "lk"] as const;
const WIDGETS = new Set(["qk", "ck", "lk"]);
const sel = (id: string) => `[data-thing="${id}"]`;

async function settle(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(150);
}
const shot = async (page: Page, name: string) => { await settle(page); await page.screenshot({ path: `${out}/${name}.png` }); };
const scaleOf = (page: Page) => page.locator(".bd-canvas").evaluate((el, w) => el.getBoundingClientRect().width / w, BOARD_WIDTH_PX);
const rectOf = async (page: Page, id: string) => (await state(page)).things.find((t) => t.id === id)!.rect!;
const eventsFrom = async (page: Page, from: number) => (await state(page)).events.slice(from);
const count = async (page: Page) => (await state(page)).events.length;

/** Waits for the board to send an event that matches, after the `from`th, and gives it. */
async function waitEvent<T extends BoardEvent>(page: Page, from: number, match: (e: BoardEvent) => e is T, what: string): Promise<T> {
  for (let i = 0; i < 60; i++) {
    const found = (await eventsFrom(page, from)).filter(match);
    if (found.length) return found[found.length - 1];
    await page.waitForTimeout(100);
  }
  throw new Error(`no ${what}`);
}
const movedOf = (id: string) => (e: BoardEvent): e is Extract<BoardEvent, { type: "moved" }> => e.type === "moved" && e.id === id;
const sizedOf = (id: string) => (e: BoardEvent): e is Extract<BoardEvent, { type: "sized" }> => e.type === "sized" && e.id === id;

async function noOverlaps(page: Page, what: string) {
  const placed = (await state(page)).things.filter((t) => t.rect) as (BoardThing & { rect: Rect })[];
  for (const a of placed) for (const b of placed) if (a.id < b.id) assert.ok(!overlaps(a.rect, b.rect), `${what}: ${a.id} ${JSON.stringify(a.rect)} overlaps ${b.id} ${JSON.stringify(b.rect)}`);
}

async function open(page: Page, scene: "kinds" | "fit", n: number) {
  await page.goto(`${base}/dev/board?case=${scene}`);
  await page.waitForFunction((n) => window.__board?.things.length === n && window.__board.things.every((t) => t.rect && t.status !== "building"), n, { timeout: 30000 });
  await settle(page);
}

/** Presses on a handle of a thing and moves the pointer by dx, dy screen pixels, in steps, then lets go. */
async function pull(page: Page, id: string, handle: ".bd-grip" | ".bd-corner", dx: number, dy: number) {
  // In the middle of the view: a pointer held near its edge scrolls the board, and the thing grows with it.
  await page.locator(sel(id)).evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(100);
  await page.locator(sel(id)).hover();
  const h = (await page.locator(`${sel(id)} ${handle}`).boundingBox())!;
  const x = h.x + h.width / 2, y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(x + (dx * i) / 12, y + (dy * i) / 12);
  await page.waitForTimeout(80);
  await page.mouse.up();
  await settle(page);
}

async function tool(page: Page, id: string, name: string) {
  await page.locator(sel(id)).scrollIntoViewIfNeeded();
  await page.locator(sel(id)).hover();
  await page.locator(sel(id)).getByRole("button", { name, exact: true }).click();
}

const fontPx = (page: Page, id: string) => page.locator(`${sel(id)} .bd-content`).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
/** Whether the words show whole: the content is no taller than its box. */
const clipped = (page: Page, id: string) => page.locator(sel(id)).evaluate((box) => {
  const c = box.querySelector(".bd-content") as HTMLElement;
  return c.offsetHeight - box.clientHeight;
});

async function frameOf(page: Page, id: string): Promise<Frame> {
  const f = await (await page.locator(`${sel(id)} iframe`).elementHandle())!.contentFrame();
  assert.ok(f, `${id} has a frame`);
  return f;
}
/** What is inside a widget's frame now: its type in the frame's pixels and on the screen, and whether anything is cut off. */
async function inside(page: Page, id: string) {
  const f = await frameOf(page, id);
  const box = (await page.locator(`${sel(id)} iframe`).boundingBox())!;
  // No named functions in here: tsx names them with a helper the frame doesn't have.
  const m = await f.evaluate(() => {
    const [main, body, deck] = ["main", ".body", ".deck"].map((q) => document.querySelector(q));
    const [mainOver, bodyOver, deckOver] = [main, body, deck].map((el) => (el ? Math.max(0, el.scrollHeight - el.clientHeight) : 0));
    const buttons = [...document.querySelectorAll("main footer button, main button.next, main .pair button, main button.card")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    });
    return {
      root: parseFloat(getComputedStyle(document.documentElement).fontSize), w: innerWidth, h: innerHeight, main: mainOver, body: bodyOver, deck: deckOver,
      page: Math.max(0, document.documentElement.scrollHeight - innerHeight), buttons: buttons.length,
      lowest: buttons.length ? Math.max(...buttons.map((b) => b.getBoundingClientRect().bottom)) : 0,
    };
  });
  return { ...m, screenPx: +(m.root * (box.width / m.w)).toFixed(1) };
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await letIn(context, base);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("cards is not a list")) problems.push(m.text()); });

  /* ---------- the same outside on every kind ---------- */
  const sizes: Record<string, unknown> = {};
  for (const id of KINDS) {
    await open(page, "kinds", KINDS.length);
    const s = await scaleOf(page);
    const widget = WIDGETS.has(id);
    const r0 = await rectOf(page, id);

    // Its type, bigger, then back, then smaller. Text shows it at once and makes room; a widget's frame fits it again.
    await page.locator(sel(id)).hover();
    const tools = page.locator(`${sel(id)} .bd-tools`);
    assert.ok(await tools.isVisible(), `${id}: its tools show on hover`);
    const names = await tools.getByRole("button").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
    assert.deepEqual(names, ["Smaller text", "Bigger text", "Save to my library", "Open alone"], `${id}: the same tools`);
    const px0 = widget ? (await inside(page, id)).root : await fontPx(page, id);
    let n = await count(page);
    await tool(page, id, "Bigger text");
    assert.equal((await waitEvent(page, n, sizedOf(id), `${id} sized l`)).size, "l");
    await settle(page);
    await page.waitForTimeout(widget ? 500 : 0);
    assert.equal(await page.locator(sel(id)).getAttribute("data-size"), "l");
    const px1 = widget ? (await inside(page, id)).root : await fontPx(page, id);
    // Text and widgets alike: l is 1.25 times m (a widget's type is searched in quarter pixels on the screen, so within
    // those). Cards are the one kind that can't scroll any part, so in a box that holds them tight they stay as they are.
    if (id === "ck") assert.ok(px1 >= px0 && px1 <= px0 * TYPE_SCALE.l + 0.5, `${id}: l is no smaller, and at most 1.25× (${px0} → ${px1})`);
    else assert.ok(Math.abs(px1 / px0 - TYPE_SCALE.l) < (widget ? 0.03 : 0.01), `${id}: l is ${TYPE_SCALE.l}× (${px0} → ${px1})`);
    if (widget) {
      const m = await inside(page, id);
      assert.ok(m.lowest <= m.h + 1 && m.main === 0 && m.page === 0, `${id} at l: its buttons stay in its box (${JSON.stringify(m)})`);
      assert.equal(m.deck, 0, `${id} at l: no card is cut off`);
    }
    if (!widget) assert.ok((await clipped(page, id)) <= 1, `${id}: the bigger words show whole`);
    await noOverlaps(page, `${id} at l`);
    if (id === "hk") await shot(page, "kinds-heading-l");
    n = await count(page);
    await tool(page, id, "Smaller text");
    await tool(page, id, "Smaller text");
    assert.deepEqual((await eventsFrom(page, n)).filter(sizedOf(id)).map((e) => e.size), ["m", "s"]);
    await settle(page);
    await page.waitForTimeout(widget ? 500 : 0);
    const px2 = widget ? (await inside(page, id)).root : await fontPx(page, id);
    assert.ok(Math.abs(px2 / px0 - TYPE_SCALE.s) < (widget ? 0.03 : 0.01), `${id}: s is ${TYPE_SCALE.s}× (${px0} → ${px2})`);
    assert.ok(await page.locator(sel(id)).getByRole("button", { name: "Smaller text" }).isDisabled(), `${id}: no smaller than s`);
    sizes[id] = { m: px0, l: px1, s: px2, in: widget ? "frame px" : "board px" };
    await noOverlaps(page, `${id} at s`);

    // Taller from its corner, where it is: whole rows, and what it now covers moves down.
    const r1 = await rectOf(page, id);
    n = await count(page);
    await pull(page, id, ".bd-corner", 0.3 * COLUMN_PX * s, 3.2 * ROW_PX * s);
    const taller = (await waitEvent(page, n, movedOf(id), `${id} moved taller`)).rect;
    assert.deepEqual(taller, { ...r1, h: r1.h + 3 }, `${id}: 3 rows taller, same width and corner`);
    const box = (await page.locator(sel(id)).boundingBox())!;
    assert.ok(Math.abs(box.height - taller.h * ROW_PX * s) < 3, `${id}: its box is ${taller.h} rows tall on the screen (${box.height.toFixed(1)}px)`);
    const pushed = (await eventsFrom(page, n)).filter((e) => e.type === "placed" && e.id !== id);
    await noOverlaps(page, `${id} taller`);
    if (id === "fk") { assert.ok(pushed.length > 0, "fk: what it now covers moved down"); await shot(page, "kinds-formula-taller"); }

    // Dragged by its handle into the free right half.
    n = await count(page);
    await pull(page, id, ".bd-grip", 6 * COLUMN_PX * s, 0);
    const dragged = (await waitEvent(page, n, movedOf(id), `${id} dragged`)).rect;
    assert.deepEqual(dragged, { ...taller, col: 7 }, `${id}: dragged six columns right`);
    await noOverlaps(page, `${id} dragged`);

    // Narrower from its corner: whole columns; text grows to fit its words if it must, and never shows cut off.
    n = await count(page);
    await pull(page, id, ".bd-corner", -2.1 * COLUMN_PX * s, 0);
    const narrower = (await waitEvent(page, n, movedOf(id), `${id} narrower`)).rect;
    assert.equal(narrower.w, dragged.w - 2, `${id}: two columns narrower`);
    assert.equal(narrower.col, 7);
    if (!widget) {
      assert.ok(narrower.h >= dragged.h, `${id}: no shorter than they made it`);
      assert.ok((await clipped(page, id)) <= 1, `${id}: its words show whole at ${narrower.w} wide`);
    }
    await noOverlaps(page, `${id} narrower`);
    if (widget) {
      await page.waitForTimeout(600);
      const m = await inside(page, id);
      assert.ok(m.lowest <= m.h + 1, `${id}: its buttons are in its box after resizing (${m.lowest} of ${m.h})`);
      assert.equal(m.page, 0, `${id}: nothing below its box`);
    }
    await shot(page, `kinds-${id}-done`);
    ok(`${id}: same tools; sized l and s (${JSON.stringify(sizes[id])}); 3 rows taller from the corner (${pushed.length} pushed down); dragged to column 7; 2 columns narrower, ${narrower.h} rows`);
    void r0;
  }
  measured.sizes = sizes;

  /* ---------- text: its words decide how short it can be, they decide how much taller ---------- */
  {
    await open(page, "kinds", KINDS.length);
    const s = await scaleOf(page);
    const r = await rectOf(page, "tk");
    let n = await count(page);
    await pull(page, "tk", ".bd-corner", 0, -2.2 * ROW_PX * s);
    assert.equal((await eventsFrom(page, n)).filter(movedOf("tk")).length, 0, "tk: pulled shorter than its words, it stays");
    assert.deepEqual(await rectOf(page, "tk"), r);
    n = await count(page);
    await pull(page, "tk", ".bd-corner", -3.1 * COLUMN_PX * s, -2.2 * ROW_PX * s);
    const thin = (await waitEvent(page, n, movedOf("tk"), "tk thinner")).rect;
    assert.equal(thin.w, r.w - 3);
    assert.ok(thin.h > r.h, `tk: three columns narrower it needs more rows (${r.h} → ${thin.h}), whatever they pulled it to`);
    assert.ok((await clipped(page, "tk")) <= 1, "tk: whole at 3 wide");
    await noOverlaps(page, "tk thinner");
    // Bigger type in a box they made taller: the box keeps their height while the words fit in it.
    n = await count(page);
    await pull(page, "tk", ".bd-corner", 3.1 * COLUMN_PX * s, 4.2 * ROW_PX * s);
    const tall = (await waitEvent(page, n, movedOf("tk"), "tk taller")).rect;
    assert.equal(tall.h, thin.h + 4);
    await shot(page, "text-taller-than-words");
    measured.textFloor = { natural: r, narrowed: thin, taller: tall };
    ok(`text never shorter than its words (${r.h} rows at ${r.w} wide, ${thin.h} at ${thin.w}), and as tall as they pull it (${tall.h})`);

    // The keys: + and - for the size, shift and the arrows to resize, the arrows to move.
    await page.locator(sel("nk")).click({ position: { x: 30, y: 10 } });
    assert.equal(await page.locator(sel("nk")).getAttribute("data-selected"), "");
    const rn = await rectOf(page, "nk");
    n = await count(page);
    await page.keyboard.press("+");
    assert.equal((await waitEvent(page, n, sizedOf("nk"), "nk + ")).size, "l");
    await page.keyboard.press("-");
    await page.keyboard.press("-");
    assert.deepEqual((await eventsFrom(page, n)).filter(sizedOf("nk")).map((e) => e.size), ["l", "m", "s"]);
    await settle(page);
    const rs = await rectOf(page, "nk");
    n = await count(page);
    await page.keyboard.press("Shift+ArrowRight");
    const wider = (await waitEvent(page, n, movedOf("nk"), "nk shift right")).rect;
    assert.equal(wider.w, rs.w + 1);
    n = await count(page);
    await page.keyboard.press("ArrowRight");
    assert.equal((await waitEvent(page, n, movedOf("nk"), "nk right")).rect.col, rn.col + 1);
    ok("keys: + and - size the selected thing, shift and an arrow resize it, an arrow moves it");
  }

  /* ---------- open alone ---------- */
  {
    for (const id of ["fk", "qk"]) {
      const n = await count(page);
      await tool(page, id, "Open alone");
      const pressed = await waitEvent(page, n, (e): e is Extract<BoardEvent, { type: "pressed" }> => e.type === "pressed" && e.button === "focus", `${id} focus`);
      assert.equal(pressed.id, id);
      const focus = page.locator(`[data-board-focus="${id}"]`);
      await focus.waitFor();
      await settle(page);
      if (id === "fk") assert.ok(await focus.locator(".katex").count(), "the formula shows alone");
      else {
        await focus.locator("iframe").waitFor();
        await page.waitForTimeout(800);
        const f = await (await focus.locator("iframe").elementHandle())!.contentFrame();
        const m = await f!.evaluate(() => ({ root: parseFloat(getComputedStyle(document.documentElement).fontSize), h: innerHeight, over: document.documentElement.scrollHeight - innerHeight }));
        measured.aloneQuiz = m;
        assert.ok(m.over <= 0, "the quiz alone fits");
      }
      await shot(page, `alone-${id}`);
      await page.keyboard.press("Escape");
      await focus.waitFor({ state: "detached" });
    }
    ok("open alone shows a formula and a quiz large over the board (pressed focus), and Escape puts them back");
  }

  /* ---------- saving text and a formula, then the library ---------- */
  {
    const saved: Record<string, string> = {};
    for (const id of ["fk", "tk"]) {
      const before = (await state(page)).saved.length;
      await tool(page, id, "Save to my library");
      await page.waitForFunction((b) => (window.__board?.saved.length ?? 0) > b, before, { timeout: 10000 });
      saved[id] = (await state(page)).saved[before];
      await page.locator("[data-board-note]").waitFor();
    }
    const fk = (await state(page)).things.find((t) => t.id === "fk")!.item;
    await shot(page, "saved-note");
    await page.goto(`${base}/library`);
    const tiles = page.locator("[data-library] li[data-saved]");
    await tiles.first().waitFor();
    const kinds = await tiles.evaluateAll((ls) => ls.slice(0, 2).map((l) => l.getAttribute("data-kind")));
    assert.deepEqual(kinds, ["text", "formula"], "newest first: the text, then the formula");
    assert.ok(await tiles.first().locator(".katex").count(), "the text's math shows in the list");
    await shot(page, "library-list");
    await tiles.nth(1).locator("a").first().click();
    await page.waitForURL(`**/library/${saved.fk}`);
    await page.locator(".katex").first().waitFor();
    const alone = await page.locator("[data-saved-widget]").innerText();
    assert.ok(alone.includes("new") || alone.includes("w"), "the formula opens alone");
    assert.ok(fk.type === "write" && fk.kind === "formula");
    await shot(page, "library-formula");
    await page.getByRole("link", { name: "Back to what you saved" }).click();
    await page.waitForURL("**/library");
    await tiles.first().locator("a").first().click();
    await page.waitForURL(`**/library/${saved.tk}`);
    assert.ok((await page.locator("[data-saved-widget]").innerText()).includes("times the slope"));
    await shot(page, "library-text");
    measured.saved = saved;
    ok(`saved a formula and text (${saved.fk}, ${saved.tk}); /library lists them newest first, and each opens alone`);
  }

  /* ---------- his move and size, as his voice reaches them ---------- */
  {
    await page.goto(`${base}/dev/board?pace=4&play=1`);
    await page.waitForFunction(() => window.__board?.turnDone === 1, null, { timeout: 60000 });
    await page.getByRole("button", { name: /^Turn 2/ }).click();
    await page.waitForFunction(() => window.__board?.turnDone === 2, null, { timeout: 60000 });
    await settle(page);
    const q0 = await rectOf(page, "q1");
    const n = await count(page);
    await page.getByRole("button", { name: /^Turn 3/ }).click();
    // Through the turn: where the quiz is, and when each size changes, against the lines the voice has finished by then.
    const path: number[] = [];
    const flips: Record<string, string[]> = {};
    const want = { q1: "l", h2: "xl", f2: "s" } as Record<string, string>;
    for (let i = 0; i < 600; i++) {
      const snap = await page.evaluate(() => ({
        done: window.__board?.turnDone === 3,
        y: document.querySelector('[data-thing="q1"]')?.getBoundingClientRect().y ?? null,
        sizes: Object.fromEntries(["q1", "h2", "f2"].map((id) => [id, document.querySelector(`[data-thing="${id}"]`)?.getAttribute("data-size")])),
        heard: (window.__board?.log ?? []).filter((l) => l.source === "voice" && l.text.includes('"words":"all"')).map((l) => JSON.parse(l.text).sayId as string),
      }));
      if (snap.y !== null) path.push(Math.round(snap.y));
      for (const [id, size] of Object.entries(snap.sizes)) if (size === want[id] && !flips[id]) flips[id] = snap.heard.filter((h) => h.startsWith("t3."));
      if (snap.done) break;
      await page.waitForTimeout(30);
    }
    await settle(page);
    await page.waitForTimeout(600);
    const after = await eventsFrom(page, n);
    const q1 = await rectOf(page, "q1");
    assert.equal(q1.w, 10);
    assert.equal(q1.h, 10);
    assert.notDeepEqual(q1, q0);
    const ys = [...new Set(path)];
    assert.ok(ys.length > 3, `the quiz glides to its new place (y: ${ys.join(", ")})`);
    for (const [id, size] of Object.entries(want)) assert.equal(await page.locator(sel(id)).getAttribute("data-size"), size, `${id} at ${size}`);
    // Each change comes when the voice has said the line before it, and not before.
    assert.deepEqual(flips.q1, ["t3.1"], `q1 changed size after "Sure…" (${flips.q1})`);
    assert.deepEqual(flips.h2, ["t3.1", "t3.2"], `h2 changed size after "And the heading…" (${flips.h2})`);
    assert.deepEqual(flips.f2, ["t3.1", "t3.2", "t3.3"], `f2 changed size after "The rule itself…" (${flips.f2})`);
    await noOverlaps(page, "after his move and sizes");
    const q = await inside(page, "q1");
    assert.ok(q.lowest <= q.h + 1 && q.page === 0, "the quiz fits its new box");
    measured.his = { q1Before: q0, q1After: q1, ys, flips, quizType: q, placedAfter: after.flatMap((e) => (e.type === "placed" ? [`${e.id} ${JSON.stringify(e.rect)}`] : [])) };
    await shot(page, "his-move-size");
    ok(`his move puts the quiz at ${JSON.stringify(q1)}, gliding there; his size items make q1 l, h2 xl and f2 s; nothing overlaps`);
  }

  /* ---------- widgets fit a 6×6 and a 12×8 box, full and half ---------- */
  {
    const fits: Record<string, unknown> = {};
    await open(page, "fit", 4);
    for (const layout of ["full", "half"] as const) {
      if (layout === "half") { await page.getByRole("button", { name: "Side by side" }).click(); await settle(page); await page.waitForTimeout(800); }
      for (const id of ["quiz6", "cards6", "quiz12", "cards12"]) {
        const m = await inside(page, id);
        fits[`${id} ${layout}`] = m;
        assert.ok(m.buttons > 0, `${id} ${layout}: its buttons are there`);
        assert.ok(m.lowest <= m.h + 1, `${id} ${layout}: its buttons end at ${m.lowest}, inside its ${m.h}px box`);
        assert.equal(m.page, 0, `${id} ${layout}: nothing runs off the bottom`);
        assert.equal(m.main, 0, `${id} ${layout}: all of it shows`);
      }
      await shot(page, `fit-${layout}`);
    }
    measured.fits = fits;
    // A quiz at l reads 1.25 times as large: its questions scroll, Next stays. Cards held tight by their box stay whole.
    await page.getByRole("button", { name: "Full board" }).click();
    await settle(page);
    await page.waitForTimeout(800);
    const big: Record<string, unknown> = {};
    for (const id of ["quiz12", "cards12"]) {
      const m0 = await inside(page, id);
      await tool(page, id, "Bigger text");
      await page.waitForTimeout(900);
      const m1 = await inside(page, id);
      if (id === "quiz12") assert.ok(Math.abs(m1.root / m0.root - TYPE_SCALE.l) < 0.03, `${id} at l: its type is 1.25 times (${m0.root} → ${m1.root})`);
      else assert.ok(m1.root >= m0.root && m1.deck === 0, `${id} at l: no smaller, and the card whole (${m0.root} → ${m1.root})`);
      assert.ok(m1.lowest <= m1.h + 1 && m1.main === 0, `${id} at l: its buttons in its box`);
      big[id] = { m: m0, l: m1 };
    }
    await shot(page, "fit-12x8-l");
    measured.widgetL = big;
    ok(`a quiz and cards fit a 6×6 and a 12×8 box in both layouts: ${Object.entries(fits).map(([k, v]) => `${k} ${(v as { screenPx: number }).screenPx}px`).join(", ")}`);
  }

  assert.deepEqual(problems, [], "no errors on the page");
  writeFileSync(`${out}/measured.json`, JSON.stringify(measured, null, 2));
  console.log(`\n${passed.length} checks passed`);
  await browser.close();
}

main().catch((e) => {
  writeFileSync(`${out}/measured.json`, JSON.stringify(measured, null, 2));
  console.error(e);
  process.exit(1);
});
