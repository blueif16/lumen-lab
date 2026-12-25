// Drives /dev/widgets in a real browser and checks that every widget there works: each one says ready (the broken lab says
// failed, with its line), labs animate, a slider and a handle change the drawing, a button starts a flight, the quiz judges
// and the cards turn. Screenshots go to the folder given, or the scratchpad.
//
//   pnpm tsx tests/widgets/drive.ts [http://localhost:3121] [screenshot folder]
//
// A dev server has to be running (see docs/design/board.md for the port). Nothing here calls a model.
import { mkdirSync } from "node:fs";
import { chromium, type Browser, type Frame, type Page } from "playwright";
import { letIn } from "../remote";

const base = process.argv[2] ?? "http://localhost:3121";
const shots = process.argv[3] ?? "/tmp/claude-1000/s/701177536258/scratchpad/board-widgets";
mkdirSync(shots, { recursive: true });

const results: { what: string; ok: boolean; note?: string }[] = [];
const check = (what: string, ok: boolean, note?: string) => {
  results.push({ what, ok, note });
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${note ? `: ${note}` : ""}`);
};

async function frameOf(page: Page, name: string): Promise<Frame> {
  const handle = await page.locator(`[data-fixture="${name}"] iframe`).first().elementHandle();
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error(`No frame for ${name}`);
  return frame;
}
const scene = (frame: Frame) => frame.evaluate(() => document.querySelector("svg.drawing")?.innerHTML ?? "");
const statusOf = (page: Page, name: string) =>
  page.locator(`[data-fixture="${name}"] [data-widget-status]`).first().getAttribute("data-widget-status");
const saidOf = (page: Page, name: string) => page.locator(`[data-fixture="${name}"] [data-said]`).first().textContent();

async function main() {
  // Desktop Chrome gives every sandboxed frame its own process; Playwright's headless build only does with this switch.
  const browser = await chromium.launch({ args: ["--site-per-process"] });
  // One context, so that a second page has the same cookie: the same person, who can open what they saved.
  const context = await browser.newContext({ viewport: { width: 1500, height: 1100 } });
  await letIn(context, base);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/dev/widgets`, { waitUntil: "networkidle" });
  const names = await page.locator("[data-fixture]").evaluateAll((els) => els.map((e) => e.getAttribute("data-fixture")!));

  // Everything says what it is within the frame's own time limit.
  const started = Date.now();
  for (const name of names) {
    // A widget starts when it comes into view.
    await page.locator(`[data-fixture="${name}"]`).scrollIntoViewIfNeeded();
    await page.waitForFunction((n) => {
      const s = document.querySelector(`[data-fixture="${n}"] [data-widget-status]`)?.getAttribute("data-widget-status");
      return s && s !== "building";
    }, name, { timeout: 15_000 }).catch(() => {});
  }
  console.log(`all settled in ${Date.now() - started} ms`);
  for (const name of names) {
    const status = await statusOf(page, name);
    const said = await saidOf(page, name).catch(() => null);
    const expected = name === "lab-broken" ? "failed" : "ready";
    if (name.startsWith("model-")) check(`${name} (model)`, status === "ready", `${status}${said ? `, ${said}` : ""}`);
    else check(`${name} is ${expected}`, status === expected, `${status}${said ? `, ${said}` : ""}`);
  }
  const broken = (await saidOf(page, "lab-broken")) ?? "";
  check("the broken lab names the error and its line", /TypeError/.test(broken) && /line 4 of the script/.test(broken), broken);

  await page.screenshot({ path: `${shots}/gallery.png`, fullPage: true });
  // Marks the cards' frame, so that a miss later can tell whether it is still the same frame, and what reached it.
  await (await frameOf(page, "flashcards")).evaluate(`(() => { window.__driveMark = 1; window.__driveLog = [];
    for (const t of ["pointerdown", "click"]) window.addEventListener(t, (e) => window.__driveLog.push(t + ":" + (e.target.className || e.target.tagName)), true); })()`);

  // The wave moves by itself, but only while it can be seen.
  const wave = await frameOf(page, "lab-wave");
  await page.evaluate(() => window.scrollTo(0, 0));
  const top = (await page.locator('[data-fixture="lab-wave"] iframe').boundingBox())!.y;
  if (top > page.viewportSize()!.height) {
    await page.waitForTimeout(300);
    const o1 = await scene(wave);
    await page.waitForTimeout(400);
    check("a lab off the screen stands still", o1 === (await scene(wave)) && o1.length > 0);
  }
  await page.locator('[data-fixture="lab-wave"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const w1 = await scene(wave);
  await page.waitForTimeout(400);
  const w2 = await scene(wave);
  check("the wave animates once it's in view", w1 !== w2 && w1.length > 0);

  // Moving a slider changes the drawing: by key, which is a real input event.
  const decay = await frameOf(page, "lab-decay");
  const d1 = await scene(decay);
  const readout1 = await decay.locator(".readouts .value").first().textContent();
  await decay.locator('input[type="range"]').first().focus();
  for (let i = 0; i < 4; i++) await decay.locator('input[type="range"]').first().press("ArrowRight");
  await page.waitForTimeout(100);
  const d2 = await scene(decay);
  const readout2 = await decay.locator(".readouts .value").first().textContent();
  check("a slider changes the drawing and the readout", d1 !== d2 && readout1 !== readout2, `${readout1} → ${readout2}`);
  await page.locator('[data-fixture="lab-decay"]').screenshot({ path: `${shots}/lab-decay.png` });

  // The wave's sliders too, and the wave keeps moving after.
  await wave.locator('input[type="range"]').first().focus();
  const before = await wave.locator("output").first().textContent();
  for (let i = 0; i < 5; i++) await wave.locator('input[type="range"]').first().press("ArrowLeft");
  check("the wave's wavelength slider moves", (await wave.locator("output").first().textContent()) !== before);
  await page.locator('[data-fixture="lab-wave"]').screenshot({ path: `${shots}/lab-wave.png` });

  // Dragging the handle changes the angle; Fire starts a flight that lands.
  const shot = await frameOf(page, "lab-projectile");
  const angle1 = await shot.locator(".readouts .value").first().textContent();
  const ring = await shot.locator(".handle .ring").first().boundingBox();
  if (ring) {
    // Playwright gives a box inside a frame in the page's own coordinates, which is what the mouse uses.
    const [x, y] = [ring.x + ring.width / 2, ring.y + ring.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 30, y - 60, { steps: 8 });
    await page.mouse.up();
  }
  const angle2 = await shot.locator(".readouts .value").first().textContent();
  check("dragging the handle changes the angle", !!ring && angle1 !== angle2, `${angle1} → ${angle2}`);
  const s1 = await scene(shot);
  await shot.getByRole("button", { name: "Fire" }).click();
  await page.waitForTimeout(500);
  const s2 = await scene(shot);
  check("Fire starts a flight", s1 !== s2 && /<path[^>]*stroke-dasharray/.test(s2));
  await page.waitForTimeout(3500);
  const landed = await shot.locator(".readouts .value").nth(1).textContent();
  check("the shot lands and the range shows", !!landed && landed !== "–", `range ${landed}`);
  await page.locator('[data-fixture="lab-projectile"]').screenshot({ path: `${shots}/lab-projectile.png` });
  check("a press in a widget tells the page (touch)", /touch/.test((await saidOf(page, "lab-projectile")) ?? ""));

  // The quiz: a wrong answer says why and allows another try, the right one offers the next question.
  const quiz = await frameOf(page, "quiz");
  const options = quiz.locator(".picks .pick");
  const texts = await options.allTextContents();
  const wrongAt = texts.findIndex((t) => !/steeply/.test(t));
  const task = await quiz.locator(".floor .lines > .note").textContent();
  await options.nth(wrongAt).click();
  await quiz.getByRole("button", { name: "Check, I'm sure" }).click();
  const why = await quiz.locator(".floor .lines > .note").textContent();
  check("a wrong answer is marked and says why", (await options.nth(wrongAt).getAttribute("class"))!.includes("missed") && !!why && why !== task, why ?? "");
  await page.locator('[data-fixture="quiz"]').screenshot({ path: `${shots}/quiz-wrong.png` });
  await options.nth(texts.findIndex((t) => /steeply/.test(t))).click();
  await quiz.getByRole("button", { name: "Check", exact: true }).click();
  check("the right answer offers the next question", await quiz.getByRole("button", { name: "Next question" }).isVisible());
  await page.locator('[data-fixture="quiz"]').screenshot({ path: `${shots}/quiz-right.png` });

  // The cards: turn over, knew it, again.
  const cards = await frameOf(page, "flashcards");
  await cards.locator(".card").click();
  const turned = await cards.locator(".card.flipped").waitFor({ timeout: 1500 }).then(() => true, () => false);
  const story = turned ? undefined : `card: ${await cards.locator(".card").getAttribute("class")}, ${await cards.locator(".count").textContent()}, ` +
    `same frame as at the start: ${await cards.evaluate("window.__driveMark === 1").catch(() => "gone")}, events: ${await cards.evaluate("JSON.stringify(window.__driveLog)").catch(() => "?")}`;
  check("a card turns over", turned, story);
  if (!turned) return finish(browser, errors);
  await page.waitForTimeout(500);
  await page.locator('[data-fixture="flashcards"]').screenshot({ path: `${shots}/flashcards-back.png` });
  await cards.getByRole("button", { name: "Knew it" }).click();
  const count = await cards.locator(".count").textContent();
  check("knew it counts the card", /^1 of 5/.test(count ?? ""), count ?? "");
  await cards.locator(".card").click();
  await page.waitForTimeout(450);
  await cards.getByRole("button", { name: "Again" }).click();
  check("again keeps the count", /^1 of 5/.test((await cards.locator(".count").textContent()) ?? ""));

  // Half size: the type stays readable on the screen.
  const scaled = await frameOf(page, "scaled").catch(() => null);
  if (scaled) {
    const px = await scaled.evaluate(() => parseFloat(document.documentElement.style.fontSize));
    check("a frame drawn at half size doubles its type", px >= 28, `${px}px in the frame, ${px / 2}px on the screen`);
    await page.locator('[data-fixture="scaled"]').screenshot({ path: `${shots}/scaled.png` });
  }

  // A key the widget doesn't use reaches the page: V while a slider has the focus.
  const keyHeard = page.evaluate(() => new Promise<boolean>((done) => {
    window.addEventListener("keydown", (e) => { if (e.key === "v") done(true); });
    setTimeout(() => done(false), 2000);
  }));
  await decay.locator('input[type="range"]').first().focus();
  await decay.locator('input[type="range"]').first().press("v");
  check("V pressed in a widget reaches the page", await keyHeard);

  // What the model wrote: it shows, a slider changes the drawing, and whether it moves by itself (only noted).
  for (const name of names.filter((n) => n.startsWith("model-"))) {
    const item = page.locator(`[data-fixture="${name}"]`);
    await item.scrollIntoViewIfNeeded();
    if ((await statusOf(page, name)) !== "ready") {
      await item.screenshot({ path: `${shots}/${name}.png` }).catch(() => {});
      continue;
    }
    const frame = await frameOf(page, name);
    await page.waitForTimeout(300);
    const a = await scene(frame);
    await page.waitForTimeout(400);
    const moving = a !== (await scene(frame));
    const sliders = frame.locator('input[type="range"]');
    if (await sliders.count()) {
      const s1 = await scene(frame);
      await sliders.first().focus();
      for (let i = 0; i < 8; i++) await sliders.first().press("ArrowRight");
      await page.waitForTimeout(150);
      const changed = s1 !== (await scene(frame));
      check(`${name}: its first slider changes the drawing`, changed || moving, `${moving ? "it moves by itself" : "it stands still until touched"}`);
    } else console.log(`     ${name}: no slider, ${moving ? "it moves by itself" : "it stands still until touched"}`);
    const button = frame.locator("aside.panel button").first();
    if (await button.count()) {
      const before = await scene(frame);
      await button.click();
      await page.waitForTimeout(700);
      console.log(`     ${name}: after "${await button.textContent()}" the drawing ${before !== (await scene(frame)) ? "changed" : "stayed the same"}`);
    }
    const status = await statusOf(page, name);
    check(`${name}: still working after it was played with`, status === "ready", (await saidOf(page, name)) ?? "");
    await item.screenshot({ path: `${shots}/${name}.png` }).catch(() => {});
  }

  // Every fixture as it looks now, after it was played with.
  for (const name of names.filter((n) => !n.startsWith("model-"))) {
    await page.locator(`[data-fixture="${name}"]`).screenshot({ path: `${shots}/fixture-${name}.png` }).catch(() => {});
  }

  // Saved to the library through the real route, and opened alone in the whole window.
  const projectile = page.locator('[data-fixture="lab-projectile"]');
  await projectile.scrollIntoViewIfNeeded();
  await projectile.getByRole("button", { name: "Save to my library" }).click();
  await page.waitForFunction(() => /saved as w_|not saved/.test(document.querySelector('[data-fixture="lab-projectile"] [data-said]')?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
  const savedAs = (await saidOf(page, "lab-projectile"))?.match(/saved as (w_[0-9a-z]+)/)?.[1];
  check("Save to my library saves it", !!savedAs, (await saidOf(page, "lab-projectile")) ?? "");
  if (savedAs) {
    const alone = await context.newPage();
    alone.on("pageerror", (e) => errors.push(`library page: ${e.message}`));
    await alone.goto(`${base}/library/${savedAs}`);
    const status = await alone.locator("[data-widget-status]").first().getAttribute("data-widget-status");
    await alone.waitForSelector('[data-widget-status="ready"], [data-widget-status="failed"]', { timeout: 6000 }).catch(() => {});
    const settled = await alone.locator("[data-widget-status]").first().getAttribute("data-widget-status");
    const box = await alone.locator("iframe").boundingBox();
    check("the saved one opens alone and is ready", settled === "ready", `${status} → ${settled}`);
    check("alone, it fills the window", !!box && box.width > 1200 && box.height > 900, box ? `${Math.round(box.width)}×${Math.round(box.height)}` : "no frame");
    check("alone, it offers neither save nor open alone", (await alone.getByRole("button", { name: /Save to my library|Open alone/ }).count()) === 0);
    await alone.waitForTimeout(500); // the frame fades in once it is ready
    await alone.screenshot({ path: `${shots}/library-alone.png` });
    const missing = await alone.goto(`${base}/library/w_nothinghere0`);
    check("a saved widget that isn't yours is a 404", missing?.status() === 404, String(missing?.status()));
    await alone.close();
  }

  await finish(browser, errors);
}

async function finish(browser: Browser, errors: string[]) {
  check("no errors on the page", errors.length === 0, errors.join(" | "));
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed. Screenshots in ${shots}`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exit(1); // the browser may still be open
});
