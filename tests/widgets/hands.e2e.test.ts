// What a student does to a widget with their hands, in a real browser: where the keyboard is after a press, which buttons are
// there, what a mark on a card means, and whether what they read is whole. The frame's own files are read from public/, so no
// server has to run. How each answer is judged is in the tests beside this one.
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Frame, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Try } from "../../lib/board/types";
import { checkWidget } from "../../lib/widgets";
import { parseWidgetMessage } from "../../lib/widgets/messages";
import { buildWidgetDoc } from "../../lib/widgets/srcdoc";

const base = "http://hands.test", TOKEN = "hands";
const TYPES: Record<string, string> = { ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
type Listening = Window & { heard: unknown[] };
let browser: Browser, page: Page;
beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
afterAll(() => browser?.close(), 60_000);
afterEach(() => page?.close(), 60_000);

const fixture = (name: string) => JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.json`), "utf8"));
const quiz = (...questions: object[]) => ({ kind: "quiz", title: "A quiz", marks: [], data: { questions } });

/** The widget in its frame. `hidden`: the frame has no size yet when it's built, as on a board that isn't laid out. */
async function open(widget: object, { width = 900, height = 640, hidden = false } = {}) {
  const checked = checkWidget(widget);
  if (!checked.ok) throw new Error(checked.issues.join("; "));
  page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(8000);
  await page.route(`${base}/**`, (route) => {
    const file = path.join(import.meta.dirname, "../../public", new URL(route.request().url()).pathname);
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[path.extname(file)], headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto(`${base}/widget-frame/house.css`); // any page of the same origin
  await page.evaluate(([doc, hidden]) => {
    const heard: unknown[] = ((window as unknown as Listening).heard = []);
    window.addEventListener("message", ({ data }) => heard.push(data));
    document.documentElement.innerHTML = `<body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100vw;height:${hidden ? 0 : "100vh"};display:block"></iframe></body>`;
    document.querySelector("iframe")!.srcdoc = doc;
  }, [buildWidgetDoc(checked.spec, { token: TOKEN, origin: base, interactive: true }), hidden] as const);
  const heard = async () => (await page.evaluate(() => (window as unknown as Listening).heard)).map((m) => parseWidgetMessage(m, TOKEN));
  await expect.poll(async () => (await heard()).some((m) => m?.type === "ready"), { timeout: 20_000 }).toBe(true);
  const frame = page.frames()[1];
  return {
    frame, data: checked.spec.data,
    tries: async (): Promise<Try[]> => (await heard()).flatMap((m) => (m?.type === "answer" ? [m.answer] : [])),
    state: async () => Object.assign({}, ...(await heard()).map((m) => (m?.type === "state" ? m.values : {}))) as Record<string, unknown>,
    tell: (m: object) => page.evaluate((x) => document.querySelector("iframe")!.contentWindow!.postMessage(x, "*"), { ...m, token: TOKEN }),
    size: async (h: number) => {
      await page.evaluate((x) => { document.querySelector("iframe")!.style.height = `${x}px`; }, h);
      await frame.waitForFunction((x) => innerHeight === x, h);
      await still(frame);
    },
  };
}
/** Once everything that slides in or turns has come to rest, and the page has heard what it was told before. */
async function still(frame: Frame) {
  await frame.evaluate(() => new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go))));
  await frame.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
}
const button = (frame: Frame, name: string) => frame.getByRole("button", { name, exact: true });
/** What has the keyboard, as "what it's in: its class". */
const focused = (frame: Frame) => frame.evaluate(() => { const e = document.activeElement; return `${e?.closest(".zone, .floor") ? e.closest(".zone") ? "zone" : "floor" : "elsewhere"}: ${e?.className}`; });

/** The texts after a gap whose punctuation begins the next line, instead of standing behind the gap. */
const astray = (frame: Frame) => frame.locator(".gap").evaluateAll((gaps) => gaps.flatMap((gap) => {
  const next = document.createTreeWalker(gap.closest(".sentence")!, NodeFilter.SHOW_TEXT);
  let text = next.nextNode();
  while (text && !(gap.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING && !gap.contains(text))) text = next.nextNode();
  if (!text || !/^[.,;:!?…。，]/.test(text.textContent!)) return [];
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, 1);
  return range.getBoundingClientRect().left < gap.getBoundingClientRect().right - 2 ? [text.textContent!.slice(0, 20)] : [];
}));

describe("a quiz", () => {
  /** Puts the cards of an order as `want`, with the keyboard. */
  async function lay(frame: Frame, want: string[]) {
    for (const [i, text] of want.entries()) {
      const card = frame.locator(".deck .card", { hasText: text });
      await card.focus();
      for (let k = 0; k < 9; k++) {
        const at = await card.evaluate((e) => [...e.parentElement!.children].indexOf(e));
        if (at === i) break;
        await page.keyboard.press(at > i ? "ArrowUp" : "ArrowDown");
      }
    }
  }
  const marked = (frame: Frame) => frame.locator(".deck .card").evaluateAll((cards) => cards.map((c) => `${c.querySelector(".words")!.textContent}${c.classList.contains("ok") ? " +" : c.classList.contains("missed") ? " -" : ""}`));
  const order = quiz({ question: "Put them in order.", type: "order", order: [{ text: "One" }, { text: "Two" }, { text: "Three" }, { text: "Four" }, { text: "Five" }], why: "That's how we count." });

  it("marks a card green only at its own number, and says what to do when only one has to move", async () => {
    const { frame, tries } = await open(order);
    await lay(frame, ["Two", "Three", "Four", "Five", "One"]);
    await button(frame, "Check, I'm sure").click();
    expect(await marked(frame)).toEqual(["Two", "Three", "Four", "Five", "One -"]);
    expect(await frame.locator(".note").last().textContent()).toBe("Only “One” has to move. It comes earlier.");
    await lay(frame, ["One", "Four", "Three", "Five", "Two"]);
    await button(frame, "Check").click();
    expect(await marked(frame)).toEqual(["One +", "Four -", "Three +", "Five", "Two -"]);
    expect(await frame.locator(".note").last().textContent()).toBe("“Two” comes earlier than that.");
    // What comes back on another day is the first place they had wrong, the same at every try.
    await lay(frame, ["One", "Two", "Three", "Four", "Five"]);
    await button(frame, "Check").click();
    expect((await tries()).map((t) => [t.q, t.picked, t.right])).toEqual([["q1.1", "Two", false], ["q1.1", "One", true]]);
  }, 60_000);

  it("turns Hint off once there is none left, and leaves the reason where it is", async () => {
    const options = [{ text: "Right", right: true, why: "Yes." }, { text: "Wrong", right: false, why: "No, because." }, { text: "Also wrong", right: false, why: "No, for another reason." }];
    const { frame } = await open(quiz({ question: "Which?", options }, { question: "Which letter stands for speed?", answer: ["v"], why: "From velocity." }));
    await frame.getByRole("radio", { name: "Wrong", exact: true }).click();
    await button(frame, "Check, not sure").click();
    const hint = button(frame, "Hint");
    expect(await hint.getAttribute("aria-disabled")).toBe("true");
    await hint.click({ force: true });
    expect(await frame.locator(".note").last().textContent()).toBe("No, because.");
    await button(frame, "Show the answer").click();
    await button(frame, "Next question").click();
    // One letter to type, and no hint of the writer's: there never is one.
    expect(await hint.isVisible()).toBe(false);
  }, 60_000);

  it("has the keyboard where one answers after every step on, in every kind of question, and at the review", async () => {
    const kinds = new Set<unknown>();
    for (const name of ["quiz-bread", "quiz-trip", "quiz-mountain"]) {
      const { frame, tell, data } = await open(fixture(name));
      const all = data.questions as { type: string }[];
      for (const [i, q] of all.entries()) {
        if (i) {
          expect(await focused(frame), `${name}, question ${i + 1}`).toMatch(/^zone: /);
          kinds.add(q.type);
        }
        await tell({ type: "call", action: "show" });
        await expect.poll(() => button(frame, i + 1 < all.length ? "Next question" : "See how it went").isVisible()).toBe(true);
        await button(frame, i + 1 < all.length ? "Next question" : "See how it went").focus();
        await page.keyboard.press("Enter");
        await still(frame);
      }
      expect(await focused(frame), `${name}, the review`).toBe("elsewhere: question");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter"); // Start again
      await still(frame);
      expect(await focused(frame), `${name}, started again`).toMatch(/^zone: /);
      kinds.add(all[0].type);
      await page.close();
    }
    expect([...kinds].toSorted()).toEqual(["gaps", "many", "match", "mistake", "number", "one", "order", "place", "type"]);
  }, 60_000);

  it("keeps the comma or the full stop after a gap on its line, at any width", async () => {
    const { frame } = await open(quiz({ question: "Fill in what happens.", text: "In the first minutes the gas [[expands]], so the loaf grows. At about 60 °C the yeast [[dies]], and the crust turns [[brown]].", extra: ["freezes"], why: "It does." }));
    for (let width = 300; width <= 420; width += 8) {
      await page.setViewportSize({ width, height: 520 });
      await still(frame);
      expect(await astray(frame), `${width} px`).toEqual([]);
    }
  }, 60_000);

  it("keeps inside its frame on a phone, at every question, after a try and at the review", async () => {
    for (const name of ["quiz-bread", "quiz-mountain", "quiz-german"]) {
      const { frame, tell, data } = await open(fixture(name), { width: 300, height: 480 });
      const outside = () => frame.evaluate(() => [...document.querySelectorAll("main, .question, .btn, .note")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.right > innerWidth + 1 || b.left < -1); }).map((e) => e.textContent!.slice(0, 40)));
      const all = data.questions as object[];
      for (const [i] of all.entries()) {
        expect(await outside(), `${name}, question ${i + 1}`).toEqual([]);
        await tell({ type: "call", action: "show" });
        await tell({ type: "call", action: "next" });
        await still(frame);
      }
      expect(await outside(), `${name}, the review`).toEqual([]);
      await tell({ type: "call", action: "missed" });
      await still(frame);
      expect(await outside(), `${name}, once more`).toEqual([]);
      await page.close();
    }
    // Nearly right at once: "Show the answer" comes beside the two halves of the first check.
    const { frame } = await open(quiz({ question: "How long is the way?", answer: ["12 km"], why: "It says so on the map." }), { width: 300, height: 480 });
    await frame.locator(".typed").fill("12");
    await button(frame, "Check, not sure").click();
    await button(frame, "Show the answer").waitFor();
    expect(await frame.evaluate(() => Math.max(...[...document.querySelectorAll(".btn")].map((b) => b.getBoundingClientRect().right)) <= innerWidth)).toBe(true);
  }, 60_000);
});

describe("a deck of cards", () => {
  /** What fades out at its lower edge although all of it can be seen. */
  const fadedWhole = (frame: Frame) => frame.evaluate(() => [...document.querySelectorAll(".card.up .goes-on, .end .goes-on")].filter((e) => e.scrollHeight <= e.clientHeight + 4).map((e) => e.className));

  it("fades a text out only while there is more of it, also when the frame gets its size after the deck was built", async () => {
    const { frame, size } = await open(fixture("flashcards"), { width: 700, hidden: true });
    await size(450);
    expect(await fadedWhole(frame)).toEqual([]);
    await button(frame, "Turn it over").click();
    await still(frame);
    expect(await fadedWhole(frame)).toEqual([]);
  }, 60_000);

  it("fades the list at the end only while there is more of it, whatever size it gets", async () => {
    const { frame, tell, size } = await open(fixture("flashcards"), { width: 700, height: 700 });
    await tell({ type: "call", action: "stop" });
    const list = frame.locator(".end ul");
    await list.waitFor();
    const fades = () => list.evaluate((e) => e.classList.contains("goes-on"));
    await still(frame);
    expect(await fades()).toBe(false);
    await size(220);
    expect(await fades()).toBe(true);
    await size(700);
    expect(await fades()).toBe(false);
  }, 60_000);

  it("shows the field's own words whole beside the button, or gives it a line of its own", async () => {
    // The frame of a board on phones of 393 and 360 px, and the two sizes around where the button goes beside it.
    for (const [width, height] of [[333, 465], [300, 420], [350, 450], [420, 360]]) {
      const { frame } = await open(fixture("flashcards"), { width, height });
      const { room, words } = await frame.locator(".card.up .front .typed").evaluate((e: HTMLInputElement) => {
        const s = getComputedStyle(e), x = document.createElement("span");
        x.style.cssText = `position:absolute;white-space:nowrap;font:${s.font};letter-spacing:${s.letterSpacing}`;
        x.textContent = e.placeholder;
        document.body.append(x);
        return { room: e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), words: x.getBoundingClientRect().width };
      });
      expect(words, `${width} px`).toBeGreaterThan(20);
      expect(words, `${width} px`).toBeLessThanOrEqual(room);
      await page.close();
    }
  }, 60_000);
});

describe("a lab", () => {
  it("goes on when they press one of its own buttons while it is paused, so they see what it does", async () => {
    const { frame, tell } = await open(fixture("lab-projectile"));
    const pause = button(frame, "Pause");
    const flown = async () => /\d/.test((await frame.locator(".readouts dd").last().textContent()) ?? "");
    await button(frame, "Fire").click();
    await pause.click();
    expect(await pause.getAttribute("aria-pressed")).toBe("true");
    await button(frame, "Fire").click();
    expect(await pause.getAttribute("aria-pressed")).toBe("false");
    await expect.poll(flown, { timeout: 10_000 }).toBe(true);
    // His hands do what theirs do.
    await pause.click();
    await tell({ type: "call", action: "fire" });
    await expect.poll(() => pause.getAttribute("aria-pressed")).toBe("false");
  }, 60_000);
});
