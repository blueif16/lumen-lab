// Drives the real page in headless Chromium against the mock API and saves screenshots. Run it by hand:
//   pnpm tsx tests/deck/drive.ts http://localhost:3000 /some/folder [scenario,…] [size,…]
import { strict as assert } from "node:assert";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { letIn } from "../remote";

const [base = "http://localhost:3000", out = "/tmp/deck-shots", only, sizes] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const mock = readFileSync(new URL("./mock-api.js", import.meta.url), "utf8");
const SIZES = { xl: [1920, 1080], lg: [1440, 900], sm: [1280, 720] } as const;
type SizeName = keyof typeof SIZES;

/** For the pretend server, see the top of mock-api.js. `reduced`: the student has asked for less motion. */
interface Options { teaching?: boolean; dense?: boolean; marks?: [number[], "answer" | "slides" | "nothing"][]; pace?: number; fail?: string; update?: boolean; pendingOnLoad?: number; reduced?: boolean }
async function open(browser: Browser, size: SizeName, { reduced, ...options }: Options = {}) {
  const [width, height] = SIZES[size];
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: reduced ? "reduce" : "no-preference" });
  await letIn(context, base);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  await page.addInitScript({ content: `window.__mock = ${JSON.stringify(options)};\n${mock}` });
  await page.goto(`${base}/learn/demo`);
  await page.getByRole("button", { name: "Next slide" }).waitFor();
  await page.waitForTimeout(700);
  const shot = async (name: string) => {
    // After he has moved: halfway there, a picture shows nothing.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect!.getComputedTiming().iterations === Infinity), null, { timeout: 3000 }).catch(() => {});
    await page.screenshot({ path: `${out}/${size}-${name}.png` });
  };
  return { page, shot, problems, close: () => context.close() };
}

/** Where some words are on the visible slide, as a selection of them would be saved. */
async function wordsAt(page: Page, words: string): Promise<number[]> {
  return page.frameLocator("div:not([inert]) > div iframe:not([inert])").locator("body").evaluate((body, text) => {
    const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const i = n.textContent!.indexOf(text);
      if (i < 0) continue;
      const range = document.createRange();
      range.setStart(n, i);
      range.setEnd(n, i + text.length);
      const r = range.getBoundingClientRect();
      const s = body.querySelector("[data-slide]")!.getBoundingClientRect();
      return [(r.left - s.left) / s.width, (r.top - s.top) / s.height, (r.right - s.left) / s.width, (r.bottom - s.top) / s.height];
    }
    throw new Error(`no "${text}" on this slide`);
  }, words);
}

/** The visible slide's box on the page, from the iframe itself. */
async function slideBox(page: Page) {
  const box = await page.locator("div:not([inert]) > div iframe:not([inert])").first().boundingBox();
  assert(box);
  return box;
}
const point = async (page: Page, x: number, y: number) => {
  const b = await slideBox(page);
  return [b.x + x * b.width, b.y + y * b.height] as const;
};
async function drag(page: Page, [x0, y0, x1, y1]: number[]) {
  await page.mouse.move(...(await point(page, x0, y0)));
  await page.mouse.down();
  await page.mouse.move(...(await point(page, (x0 + x1) / 2, (y0 + y1) / 2)));
  await page.mouse.move(...(await point(page, x1, y1)));
  await page.mouse.up();
}
const title = (page: Page) => page.locator("div:not([inert]) > div iframe:not([inert])").first().getAttribute("title");
const dialog = (page: Page) => page.getByRole("dialog");
const bubble = (page: Page) => page.locator("[data-bubble]");
const him = (page: Page) => page.locator("[data-guide]");
/** What was sent to the server with each question, oldest first. */
const asked = (page: Page) => page.evaluate(() => (window as unknown as { __calls: { url: string; body: Record<string, unknown> }[] }).__calls.filter((c) => c.url.endsWith("/ask")).map((c) => c.body));
const says = (page: Page, words: string, timeout = 9000) => bubble(page).getByText(words).first().waitFor({ timeout });
const ask = async (page: Page, question: string) => {
  await page.keyboard.press("/");
  await page.keyboard.type(question);
  await page.keyboard.press("Enter");
};
type Box = { x: number; y: number; width: number; height: number };
const apart = (a: Box, b: Box) => a.x >= b.x + b.width - 0.5 || b.x >= a.x + a.width - 0.5 || a.y >= b.y + b.height - 0.5 || b.y >= a.y + a.height - 0.5;
const onPage = (slide: Box, [x0, y0, x1, y1]: number[]): Box =>
  ({ x: slide.x + x0 * slide.width, y: slide.y + y0 * slide.height, width: (x1 - x0) * slide.width, height: (y1 - y0) * slide.height });

const scenarios: Record<string, (browser: Browser, size: SizeName) => Promise<void>> = {
  /** Arrow keys, up, and that nothing is asked of the server on the way. */
  async moving(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    await shot("deck");
    assert.equal(await title(page), "What a network learns");
    await page.keyboard.press("ArrowRight");
    assert.equal(await title(page), "Why gradients vanish");
    await page.mouse.click(...(await point(page, 0.6, 0.97)));
    await page.waitForTimeout(150);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(80);
    assert.equal(await title(page), "Three ways out");
    await page.keyboard.press("ArrowRight");
    assert.equal(await title(page), "Three ways out");
    await shot("last");
    const calls = await page.evaluate(() => (window as unknown as { __calls: { url: string }[] }).__calls.map((c) => c.url));
    assert(calls.every((c) => c.endsWith("/tree")), `unexpected calls: ${calls}`);
    assert.deepEqual(problems, []);
    await close();
  },

  /** Teaching: steps and back, an answer beside the lesson and the way back to it, a short answer on its own, offers, and a drop. */
  async teaching(browser, size) {
    const { page, shot, problems, close } = await open(browser, size, { teaching: true, pace: 0.3 });
    const [w, h] = SIZES[size];
    const inView = async (what: string) => {
      const b = (await bubble(page).boundingBox())!;
      assert(b.x >= 0 && b.y >= 0 && b.x + b.width <= w && b.y + b.height <= h - 48, `${what}: the bubble is cut off`);
    };
    const back = () => bubble(page).getByRole("button", { name: "Back" });
    await says(page, "Every weight in this network is a random number");
    assert(!(await back().count()) || await back().isDisabled(), "back from the very first step");
    await shot("teach-1");
    await page.keyboard.press("ArrowRight");
    await says(page, "Training changes each one");
    assert(await back().isEnabled());

    // An answer beside the lesson, and Resume beside him back to it.
    await ask(page, "why is that?");
    await page.locator("[data-you=asked]").waitFor();
    await says(page, "Good question.");
    await page.locator("[data-resume]").waitFor();
    await inView("answer");
    await shot("teach-2-answer");
    await page.locator("[data-resume]").click();
    await says(page, "Training changes each one");
    assert.equal(await page.locator("[data-resume]").count(), 0);

    // A short answer stands alone: a way back, none forward.
    await ask(page, "ok, and the slope?");
    await says(page, "It's how steep the curve is at that point.");
    assert.equal(await bubble(page).getByRole("button", { name: "Next" }).count(), 0);
    assert(await back().isEnabled());
    await shot("teach-3-short");

    // What he offers are buttons, and picking one asks it.
    await ask(page, "I'm stuck");
    await says(page, "Then take one idea at a time.");
    await page.keyboard.press("ArrowRight");
    await says(page, "What would help you most now?");
    await inView("offers");
    await shot("teach-4-offers");
    await bubble(page).getByRole("button", { name: "Test me" }).click();
    await says(page, "Suppose every slope were exactly one");
    assert.equal((await asked(page)).at(-1)!.source, "option");
    await bubble(page).getByRole("button", { name: "It would stay the same" }).click();
    await page.locator("[data-reply=right]").waitFor();
    await shot("teach-5-chosen");

    // Carried onto something on the slide, he asks what about it.
    const [x0, y0, x1, y1] = await wordsAt(page, "The nudge is the gradient");
    const g = (await him(page).boundingBox())!;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2 + 20, g.y + g.height / 2 - 10, { steps: 3 });
    await page.mouse.move(...(await point(page, (x0 + x1) / 2, (y0 + y1) / 2)), { steps: 8 });
    await page.mouse.up();
    await says(page, "What would you like to know about this?");
    const dropped = (await asked(page)).at(-1)!;
    assert.equal(dropped.source, "drop");
    assert.match((dropped.selection as { text: string }).text, /The nudge is the gradient/);
    await inView("drop");
    await shot("teach-6-drop");
    assert.deepEqual(problems, []);
    await close();
  },

  /** The question box near every edge: on screen, beside the selection, focused, and gone on Escape. */
  async edges(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    await page.keyboard.press("ArrowRight");
    const boxes: Record<string, number[]> = {
      left: [0.04, 0.25, 0.3, 0.36], right: [0.72, 0.4, 0.97, 0.6], top: [0.03, 0.03, 0.97, 0.15],
      bottom: [0.03, 0.85, 0.97, 0.97], corner: [0.8, 0.8, 0.98, 0.97],
    };
    for (const [name, box] of Object.entries(boxes)) {
      await drag(page, box);
      await dialog(page).waitFor();
      await page.waitForTimeout(200);
      const card = (await dialog(page).boundingBox())!;
      const slide = await slideBox(page);
      const mark = { x0: slide.x + box[0] * slide.width, x1: slide.x + box[2] * slide.width, y0: slide.y + box[1] * slide.height, y1: slide.y + box[3] * slide.height };
      assert(card.x >= 0 && card.y >= 0 && card.x + card.width <= SIZES[size][0] && card.y + card.height <= SIZES[size][1] - 48, `${name}: off screen`);
      assert(card.x >= mark.x1 || card.x + card.width <= mark.x0 || card.y >= mark.y1 || card.y + card.height <= mark.y0, `${name}: covers the selection`);
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), "TEXTAREA");
      await shot(`edge-${name}`);
      await page.keyboard.press("Escape");
      assert.equal(await dialog(page).count(), 0);
    }
    await page.keyboard.press("/");
    await page.waitForTimeout(200);
    assert.equal(await page.locator("textarea").inputValue(), "");
    await shot("edge-whole-slide");
    assert.deepEqual(problems, []);
    await close();
  },

  /** A typed question with a chip: he thinks, answers in his own bubble step by step, and the answer stays with the slide. */
  async asking(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    await page.keyboard.press("ArrowRight");
    await drag(page, [0.04, 0.3, 0.45, 0.4]);
    await dialog(page).waitFor();
    await page.keyboard.type("where does 0.25 come from?");
    await page.getByRole("button", { name: "Why does this matter?" }).click();
    await page.locator("[data-you=asked]").waitFor({ timeout: 500 });
    await shot("ask-1-thinking");
    const [sent] = await asked(page);
    assert.equal(sent.question, "where does 0.25 come from?");
    assert.equal(sent.preset, "why");
    await says(page, "Good question.");
    await shot("ask-2-first");
    // The first step goes on by itself. Then the arrows lead through the rest, and back.
    await says(page, "a quarter at best");
    await page.keyboard.press("ArrowRight");
    await says(page, "a sixteenth is left");
    await page.keyboard.press("ArrowRight");
    await says(page, "you have a millionth");
    assert.equal(await bubble(page).getByRole("button", { name: "Next" }).count(), 0, "the answer is over, so there's no way forward");
    await shot("ask-3-last");
    await page.keyboard.press("ArrowLeft");
    await says(page, "a sixteenth is left");
    assert.equal(await title(page), "Why gradients vanish");
    await page.getByRole("button", { name: "2 answers" }).click();
    await page.waitForTimeout(150);
    await shot("answers-list");
    await page.getByRole("region", { name: "2 answers" }).getByRole("button", { name: /where does 0\.25 come from\?/ }).click();
    await page.getByText("you have a millionth").first().waitFor();
    await page.waitForTimeout(250);
    await shot("answer-reopened");
    assert.deepEqual(problems, []);
    await close();
  },

  /** What finishes out of sight: he says so once, in his bubble, without moving the student or taking the keyboard. */
  async news(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    await ask(page, "draw it for me");
    await says(page, "I'm making you a slide");
    await page.getByRole("button", { name: "Next slide" }).click();
    await page.evaluate(() => (document.querySelector("div:not([inert]) > div iframe:not([inert])") as HTMLIFrameElement).focus());
    await says(page, "I made slide 1.d for you");
    assert.equal(await title(page), "Why gradients vanish");
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "IFRAME");
    assert.equal(await page.getByRole("status").filter({ hasText: "I made slide 1.d" }).count(), 1);
    const said = (await bubble(page).boundingBox())!;
    const [w, h] = SIZES[size];
    assert(said.x >= 0 && said.x + said.width <= w && said.y + said.height <= h - 48, "the bubble is cut off");
    await page.waitForTimeout(250);
    await shot("news");
    await bubble(page).getByRole("button", { name: "Open it" }).click();
    assert.equal(await title(page), "The gradient, layer by layer");
    // Told once: back where it was asked, he doesn't bring it up again.
    await page.keyboard.press("ArrowUp");
    await page.waitForTimeout(400);
    assert.equal(await title(page), "What a network learns");
    assert.equal(await bubble(page).getByText("I made slide 1.d").count(), 0);
    assert.deepEqual(problems, []);
    await close();
  },

  /** A marker at each edge, three close together, and that none of them is in the way. */
  async markers(browser, size) {
    const measure = await open(browser, size);
    await measure.page.keyboard.press("ArrowRight");
    await measure.page.keyboard.press("ArrowRight");
    await measure.page.waitForTimeout(300);
    const relu = await wordsAt(measure.page, "ReLU");
    const residual = await wordsAt(measure.page, "Residual connections");
    await measure.close();
    const spots: [number[], "answer" | "slides" | "nothing"][] = [
      [[0.3, 0, 0.6, 0.06], "answer"], [[0.94, 0.4, 1, 0.5], "slides"], [[0.4, 0.94, 0.62, 1], "answer"], [[0, 0.5, 0.05, 0.6], "nothing"],
      [relu, "answer"], [relu, "slides"], [residual, "nothing"],
    ];
    const { page, shot, problems, close } = await open(browser, size, { marks: spots });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(300);
    const markers = page.locator("[data-marker]");
    const check = async (width: number, height: number) => {
      const slide = await slideBox(page);
      const boxes = await Promise.all(spots.map((_, i) => markers.nth(i).boundingBox()));
      for (const [i, box] of boxes.entries()) {
        assert(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height - 48, `marker ${i + 1} is off the stage`);
        assert(apart(box, onPage(slide, spots[i][0])), `marker ${i + 1} covers its own words`);
        boxes.forEach((other, j) => assert(i === j || apart(box, other!), `markers ${i + 1} and ${j + 1} overlap`));
      }
    };
    assert.deepEqual(await markers.evaluateAll((all) => all.map((m) => (m as HTMLElement).dataset.marker)),
      ["answerReady", "slidesReady", "answerReady", "failed", "answerReady", "slidesReady", "failed"]);
    await check(SIZES[size][0], SIZES[size][1]);
    await shot("markers");

    // The marked words can be selected again, and so can a stretch that runs across two marked lines.
    for (const [from, to] of [[relu, relu], [relu, residual]]) {
      await drag(page, [from[0] + 0.002, (from[1] + from[3]) / 2, to[2] - 0.002, (to[1] + to[3]) / 2]);
      await dialog(page).waitFor();
      await page.keyboard.press("Escape");
    }
    // The line under the words opens the same thing as the tab.
    await page.mouse.click(...(await point(page, (residual[0] + residual[2]) / 2, residual[3] + 0.001)));
    await page.getByText("question 7").waitFor();
    await page.keyboard.press("Escape");

    // By mouse, then by keyboard.
    await markers.nth(1).click();
    await page.getByRole("button", { name: "Open slide 3.b" }).waitFor();
    await page.waitForTimeout(200);
    await shot("marker-open");
    await page.getByRole("button", { name: "Ask something else here" }).click();
    await dialog(page).waitFor();
    await page.keyboard.press("Escape");
    await markers.nth(3).focus();
    await page.keyboard.press("Tab");
    assert.match((await page.evaluate(() => document.activeElement?.getAttribute("aria-label")))!, /question 5$/);
    await shot("marker-focus");
    await page.keyboard.press("Enter");
    await page.getByText("The answer to question 5.").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByText("The answer to question 5.").count(), 0);
    assert.match((await page.evaluate(() => document.activeElement?.getAttribute("aria-label")))!, /question 5$/);

    await page.setViewportSize({ width: 1100, height: 900 });
    await page.waitForTimeout(250);
    await check(1100, 900);
    await page.keyboard.press("c");
    await page.waitForTimeout(250);
    await check(1100 - 380, 900);
    await shot("markers-chat");
    assert.deepEqual(problems, []);
    await close();
  },

  /** Phrases in the middle of close-set text, the hardest place for a marker: no tab may lie on any of the words. */
  async dense(browser, size) {
    const { page, shot, close } = await open(browser, size, { dense: true });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(300);
    for (const words of ["a slope of one", "Residual", "the range"]) {
      const [x0, y0, x1, y1] = await wordsAt(page, words);
      await drag(page, [x0 + 0.001, (y0 + y1) / 2, x1 - 0.001, (y0 + y1) / 2]);
      await dialog(page).waitFor();
      await dialog(page).getByRole("button", { name: "Why does this matter?" }).click();
      await page.keyboard.press("Escape");
    }
    await page.waitForTimeout(6000);
    const sent = await page.evaluate(() => (window as unknown as { __calls: { url: string; body: { selection: unknown } }[] }).__calls.filter((c) => c.url.endsWith("/ask")).map((c) => c.body.selection));
    console.log("      saved:", JSON.stringify(sent[0]));
    await shot("dense");
    const slide = await slideBox(page);
    const words = onPage(slide, await wordsAt(page, "A sigmoid squeezes every input into a narrow range, so its slope is small almost everywhere. ReLU keeps"));
    for (const tab of await page.locator("[data-marker]").all()) assert(apart((await tab.boundingBox())!, words), "a tab covers the text");
    await close();
  },

  /** A marker from the moment of asking to the result. */
  async markerLife(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    await page.keyboard.press("ArrowRight");
    await drag(page, [0.04, 0.42, 0.45, 0.5]);
    await dialog(page).waitFor();
    await page.keyboard.type("really?");
    await page.keyboard.press("Enter");
    const marker = page.getByRole("button", { name: /: really\?$/ });
    await marker.waitFor();
    const seen: string[] = [];
    for (let i = 0; i < 160 && !seen.at(-1)?.startsWith("Your answer is here"); i++) {
      const words = (await marker.getAttribute("title"))!;
      if (words !== seen.at(-1)) { seen.push(words); await shot(`marker-life-${seen.length}`); }
      await page.waitForTimeout(50);
    }
    console.log("      marker:", seen.join(" > "));
    assert.equal(seen[0], "Working on it");
    assert(seen.at(-1)!.startsWith("Your answer is here"));
    assert.equal(await title(page), "Why gradients vanish");
    assert.deepEqual(problems, []);
    await close();
  },

  /** With reduced motion nothing moves by itself: not while he thinks, nor while he makes a slide. */
  async still(browser, size) {
    if (size !== "lg") return;
    const { page, shot, close } = await open(browser, size, { reduced: true });
    const moving = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect!.getComputedTiming().iterations === Infinity).map((a) => `${(a as CSSAnimation).animationName} on ${((a.effect as KeyframeEffect).target as Element)?.outerHTML.slice(0, 200)}`));
    await ask(page, "draw it for me");
    await page.locator("[data-you=asked]").waitFor();
    assert.deepEqual(await moving(), [], "something moves while he thinks");
    await says(page, "I'm making you a slide");
    await page.waitForTimeout(300);
    assert.deepEqual(await moving(), [], "something moves while he makes a slide");
    await shot("still");
    await close();
  },

  /** The chat: pushes the deck, shows history, and takes questions about the whole slide. */
  async chat(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    const before = await slideBox(page);
    await page.keyboard.press("c");
    await page.waitForTimeout(300);
    const after = await slideBox(page);
    assert(Math.abs(after.width / after.height - 16 / 9) < 0.01 && after.width < before.width, "the slide lost its shape");
    // Questions from before this visit, one that only built slides included.
    for (const q of ["what does random look like?", "what is a loss?", "Explain simpler"]) assert.equal(await page.getByRole("log").getByText(q).count(), 1, q);
    await shot("chat-history");
    await page.keyboard.type("what is a gradient?");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1900);
    await shot("chat-streaming");
    await page.waitForTimeout(3500);
    await shot("chat-done");
    // A slide that's ready after two more questions: he tells it further down, where the student is reading.
    await page.keyboard.type("can you draw that?");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1600);
    await page.keyboard.type("and a loss?");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(700);
    await page.keyboard.type("and a weight?");
    await page.keyboard.press("Enter");
    await page.locator("[data-news=slides]").waitFor();
    await page.waitForTimeout(300);
    await shot("chat-news");
    const log = (await page.getByRole("log").boundingBox())!;
    const told = (await page.locator("[data-news]").last().boundingBox())!;
    assert(told.y >= log.y && told.y + told.height <= log.y + log.height + 1, "the companion's message is out of sight");
    // Scrolled up to read, the log stays where it is while more comes in.
    await page.keyboard.type("one more");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(700);
    await page.mouse.move(log.x + 100, log.y + 200);
    await page.mouse.wheel(0, -500);
    await page.waitForTimeout(200);
    const top = () => page.getByRole("log").evaluate((el) => el.scrollTop);
    const before2 = await top();
    await page.waitForTimeout(1200);
    assert(Math.abs(await top() - before2) < 2, "the chat pulled the student back down");
    const body = await page.evaluate(() => (window as unknown as { __calls: { url: string; body: { source: string; selection: unknown } }[] }).__calls.find((c) => c.url.endsWith("/ask"))!.body);
    assert.equal(body.source, "chat");
    assert.deepEqual(body.selection, { kind: "slide", bbox: null, text: "" });
    // One layer at a time: what he's telling, the answer he shows, then the chat.
    for (let i = 0; i < 3 && await page.getByRole("log").count(); i++) await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("log").count(), 0);
    assert.deepEqual(problems, []);
    await close();
  },

  /** Pending after a reload, failed with a retry, and the plain version. */
  async states(browser, size) {
    const { page, shot, close } = await open(browser, size, { pendingOnLoad: 3500 });
    await page.evaluate(() => localStorage.setItem("learnease:position:demo", "b4"));
    await page.reload();
    await page.getByText("Building this slide").waitFor();
    await page.waitForTimeout(900);
    await shot("pending");
    await page.waitForFunction(() => document.querySelector("div:not([inert]) > div iframe:not([inert])")?.getAttribute("title")?.startsWith("Still being"), null, { timeout: 9000 });
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(400);
    await shot("plain-version");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(200);
    await shot("failed");
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("Building this slide").waitFor();
    await page.waitForFunction(() => document.querySelector("div:not([inert]) > div iframe:not([inert])")?.getAttribute("title") === "A slide that didn't work");
    await close();
  },

  /** Too many questions, a refusal, an error, a broken connection, and a slide that fails its render check. */
  async trouble(browser, size) {
    for (const [fail, text] of [["tooMany", "That's a lot of questions"], ["refused", "didn't work out"], ["error", "didn't work out"]]) {
      const { page, shot, close } = await open(browser, size, { fail });
      await ask(page, "why?");
      await says(page, text);
      await shot(`trouble-${fail}`);
      await bubble(page).getByRole("button", { name: "Try again" }).click();
      await page.waitForFunction(() => (window as unknown as { __calls: { url: string }[] }).__calls.filter((c) => c.url.endsWith("/ask")).length === 2);
      await close();
    }
    // The rest of the answer is picked up from the session.
    const lost = await open(browser, size, { fail: "lost" });
    await ask(lost.page, "explain why");
    await says(lost.page, "Good question.");
    await lost.page.getByRole("img", { name: "Step 1 of 4" }).waitFor({ timeout: 12_000 });
    await lost.shot("trouble-lost");
    await lost.close();

    const broken = await open(browser, size, { fail: "render" });
    await ask(broken.page, "draw it for me");
    await broken.page.waitForFunction(() => (window as unknown as { __calls: { url: string }[] }).__calls.some((c) => c.url.endsWith("/repair")), null, { timeout: 12_000 });
    const repairs = await broken.page.evaluate(() => (window as unknown as { __calls: { url: string; body: { reason: string; issues: unknown[] } }[] }).__calls.filter((c) => c.url.endsWith("/repair")));
    assert.equal(repairs.length, 1);
    assert.equal(repairs[0].body.reason, "check");
    assert(repairs[0].body.issues.length > 0);
    await broken.close();
  },

  /** Selected text, keys pressed while the slide has the focus, and typed words that survive a stray click. */
  async inside(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    await page.keyboard.press("ArrowRight");
    // Two full sentences of text, from the first letter of the first bullet into the second.
    await drag(page, [0.0735, 0.232, 0.3, 0.285]);
    await dialog(page).waitFor();
    await page.waitForTimeout(150);
    await shot("text-selected");
    await page.keyboard.type("half a thought");
    await page.mouse.click(...(await point(page, 0.35, 0.75)));
    await page.waitForTimeout(150);
    assert.equal(await dialog(page).locator("textarea").inputValue(), "half a thought");
    await drag(page, [0.0735, 0.232, 0.3, 0.285]);
    await page.waitForTimeout(150);
    await dialog(page).getByRole("button", { name: "Explain simpler" }).click();
    const body = await page.evaluate(() => (window as unknown as { __calls: { url: string; body: { question: string; selection: { kind: string; text: string; bbox: number[] } } }[] }).__calls.find((c) => c.url.endsWith("/ask"))!.body);
    console.log("      sent", JSON.stringify(body.selection));
    assert.equal(body.question, "half a thought");
    assert.equal(body.selection.kind, "text");
    assert.match(body.selection.text, /multiplies the gradient/);
    await page.keyboard.press("Escape");
    // A click on an empty spot gives the slide the keyboard; every shortcut still works from there.
    await page.mouse.click(...(await point(page, 0.35, 0.75)));
    await page.waitForTimeout(150);
    if (await dialog(page).count()) await page.keyboard.press("Escape");
    await page.mouse.click(...(await point(page, 0.35, 0.75)));
    await page.waitForTimeout(150);
    console.log("      focus after a click on nothing:", await page.evaluate(() => document.activeElement?.tagName), "boxes open:", await dialog(page).count());
    await page.evaluate(() => (document.querySelector("div:not([inert]) > div iframe:not([inert])") as HTMLIFrameElement).focus());
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(120);
    assert.equal(await title(page), "What a network learns");
    await page.keyboard.press("ArrowRight");
    assert.equal(await title(page), "Why gradients vanish");
    await page.waitForTimeout(150);
    await page.evaluate(() => (document.querySelector("div:not([inert]) > div iframe:not([inert])") as HTMLIFrameElement).focus());
    await page.keyboard.press("/");
    await dialog(page).waitFor();
    await page.waitForTimeout(100);
    assert.equal(await page.locator("textarea").inputValue(), "");
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "TEXTAREA");
    // Through the chips with the arrows, without leaving the slide.
    await dialog(page).getByRole("button", { name: "Explain simpler" }).focus();
    await page.keyboard.press("ArrowRight");
    assert.match((await page.evaluate(() => document.activeElement?.textContent))!, /Why does this matter\?$/);
    assert.equal(await title(page), "Why gradients vanish");
    await page.keyboard.press("Escape");
    assert.deepEqual(problems, []);
    await close();
  },

  /** On a narrow window the chat lies over the deck instead of squeezing it. */
  async narrow(browser, size) {
    if (size !== "sm") return;
    const { page, shot, close } = await open(browser, size);
    await page.setViewportSize({ width: 820, height: 700 });
    await page.waitForTimeout(200);
    const before = await slideBox(page);
    await page.keyboard.press("c");
    await page.waitForTimeout(200);
    assert.deepEqual(await slideBox(page), before);
    await shot("narrow-chat");
    await page.keyboard.press("Escape");
    await page.keyboard.press("/");
    await page.waitForTimeout(200);
    await shot("narrow-ask");
    await close();
  },

  /** The tree, the path and the way out of a branch, with the real components. */
  async tree(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    await page.keyboard.press("t");
    await page.waitForTimeout(350);
    await shot("tree");
    await page.getByText("What a loss is").click();
    await page.waitForTimeout(250);
    assert.equal(await title(page), "What a loss is");
    await shot("tree-jumped");
    assert.equal(await page.locator("aside[inert]").filter({ hasText: "Course map" }).count(), 1);
    await page.keyboard.press("ArrowUp");
    assert.equal(await title(page), "What a network learns");
    await page.keyboard.press("t");
    await page.getByText("What a loss is").click();
    await shot("branch-end");
    await page.getByRole("button", { name: "Continue to slide 2" }).click();
    assert.equal(await title(page), "Why gradients vanish");
    assert.deepEqual(problems, []);
    await close();
  },

  /** "Try again" on a plain version: a full slide comes back, or the plain one when the server can't be reached. */
  async plain(browser, size) {
    const strip = "This is a plain version";
    const words = (page: Page) => page.frameLocator("div:not([inert]) > div iframe:not([inert])").locator("body");
    for (const fail of [null, "repair"]) {
      const { page, shot, close } = await open(browser, size, fail ? { fail } : {});
      await page.keyboard.press("t");
      await page.getByText("What a loss is").click();
      await page.getByText(strip).waitFor();
      await page.waitForTimeout(400);
      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByText("Building this slide").waitFor();
      assert.equal(await page.getByText(strip).count(), 0);
      await page.waitForFunction(() => document.querySelector("div:not([inert]) > div iframe:not([inert])")?.getAttribute("title") === "What a loss is", null, { timeout: 6000 });
      await page.waitForTimeout(200);
      assert.equal(await page.getByText(strip).count(), fail ? 1 : 0);
      assert.match(await words(page).innerText(), fail ? /how wrong the network was/ : /Made again/);
      await shot(`plain-retried${fail ? "-failed" : ""}`);
      const posts = await page.evaluate(() => (window as unknown as { __calls: { url: string; body: unknown }[] }).__calls.filter((c) => c.url.endsWith("/repair")));
      assert.deepEqual(posts, [{ url: "/api/nodes/b3/repair", body: { reason: "retry", issues: [] } }]);
      await close();
    }
  },

  /** Full screen by button and by F, from the page and from inside a slide. Esc is the browser's own key there, so a script can't press it. */
  async fullscreen(browser, size) {
    const { page, shot, problems, close } = await open(browser, size);
    const on = () => page.evaluate(() => document.fullscreenElement !== null);
    await page.getByRole("button", { name: "Full screen", exact: true }).click();
    await page.getByRole("button", { name: "Leave full screen" }).waitFor();
    assert.equal(await on(), true);
    await shot("fullscreen");
    await page.getByRole("button", { name: "Leave full screen" }).click();
    await page.getByRole("button", { name: "Full screen", exact: true }).waitFor();
    assert.equal(await on(), false);
    await page.keyboard.press("f");
    await page.getByRole("button", { name: "Leave full screen" }).waitFor();
    await page.keyboard.press("f");
    await page.getByRole("button", { name: "Full screen", exact: true }).waitFor();
    await page.evaluate(() => (document.querySelector("div:not([inert]) > div iframe:not([inert])") as HTMLIFrameElement).focus());
    await page.keyboard.press("f");
    await page.getByRole("button", { name: "Leave full screen" }).waitFor();
    assert.equal(await on(), true);
    assert.deepEqual(problems, []);
    await close();
  },

  /** Turning an answer into a slide, and the banner for new course slides. */
  async extras(browser, size) {
    const { page, shot, close } = await open(browser, size, { update: true });
    await shot("banner");
    await page.getByRole("button", { name: "Refresh course" }).click();
    await page.waitForTimeout(600);
    assert.equal(await page.getByText("Your course has new slides.").count(), 0);
    await page.keyboard.press("ArrowRight");
    await page.getByRole("button", { name: "1 answer" }).click();
    await page.getByRole("region", { name: "1 answer" }).getByRole("button", { name: /Explain simpler/ }).click();
    await page.getByRole("button", { name: "Make this a slide" }).click();
    await page.getByText("Making the slide").waitFor();
    await page.getByRole("button", { name: "Open slide 2.a" }).click();
    assert.equal(await title(page), "The whisper, slide by slide");
    await close();
  },
};

const browser = await chromium.launch();
let failed = 0;
for (const size of Object.keys(SIZES) as SizeName[]) {
  if (sizes && !sizes.split(",").includes(size)) continue;
  for (const [name, scenario] of Object.entries(scenarios)) {
    if (only && only !== "all" && !only.split(",").includes(name)) continue;
    try {
      await scenario(browser, size);
      console.log(`ok    ${size} ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${size} ${name}: ${(e as Error).message.split("\n").slice(0, 6).join(" | ")}`);
    }
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
