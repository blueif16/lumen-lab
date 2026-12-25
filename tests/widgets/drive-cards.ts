// Plays the flashcards in a real browser: each deck of tests/widgets/fixtures alone in a sandboxed frame, as WidgetFrame makes
// it, in the boxes a board gives it. Checks typing, the clue after a miss, the keys, a drag, the round that comes back, the end,
// what he is told, and what he can do. Screenshots go to the folder given.
//
//   pnpm tsx tests/widgets/drive-cards.ts <screenshot folder>
//
// The frame's own files are read from public/, so no server has to run. Nothing here calls a model.
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page } from "playwright";
import type { StateValue } from "../../lib/board/types";
import { checkWidget } from "../../lib/widgets";
import { buildWidgetDoc } from "../../lib/widgets/srcdoc";

const shots = process.argv[2];
if (!shots) throw new Error("Name a folder for the screenshots.");
const base = "http://cards.test";
const TYPES: Record<string, string> = { ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
mkdirSync(shots, { recursive: true });

let failed = 0;
const check = (what: string, ok: boolean, note?: unknown) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || note === undefined ? "" : `: ${JSON.stringify(note)}`}`);
};

interface Heard { state: Record<string, StateValue>; marks: { mark: string; note: string }[]; failed: string | null; ready: boolean }
type Listening = Window & { heard: Heard };
const TOKEN = "drive";
const browser = await chromium.launch();

async function open(name: string, [width, height]: [number, number], touch = false) {
  const spec = checkWidget(JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.json`), "utf8")));
  if (!spec.ok) throw new Error(spec.issues.join("; "));
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch });
  await page.route(`${base}/**`, (route) => {
    const file = path.join(import.meta.dirname, "../../public", new URL(route.request().url()).pathname);
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[path.extname(file)], headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto(`${base}/widget-frame/house.css`); // any page of the same origin
  await page.evaluate((doc) => {
    const heard: Heard = { state: {}, marks: [], failed: null, ready: false };
    (window as unknown as Listening).heard = heard;
    window.addEventListener("message", ({ data }) => {
      if (data.type === "state") heard.state = data.values;
      if (data.type === "mark") heard.marks.push({ mark: data.mark, note: data.note });
      if (data.type === "failed") heard.failed = data.error;
      if (data.type === "ready") heard.ready = true;
    });
    document.documentElement.innerHTML = '<body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100vw;height:100vh;display:block"></iframe></body>';
    document.querySelector("iframe")!.srcdoc = doc;
  }, buildWidgetDoc(spec.spec, { token: TOKEN, origin: base, interactive: true }));
  await page.waitForFunction(() => { const { heard } = window as unknown as Listening; return heard.ready || heard.failed; }, null, { timeout: 60_000 });
  await page.waitForTimeout(300);
  return { page, frame: page.frames()[1], heard: () => page.evaluate(() => (window as unknown as Listening).heard) };
}
const tell = (page: Page, message: object) => page.evaluate((m) => document.querySelector("iframe")!.contentWindow!.postMessage(m, "*"), { ...message, token: TOKEN });
const input = (frame: Frame) => frame.locator(".card.up .front input");
/** Long enough for a card to turn, or to land and the next one to come up. */
const MOVED = 700;
async function type(page: Page, frame: Frame, text: string) {
  await input(frame).fill(text);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(MOVED);
}
/** On a busy machine a card lands later than MOVED: waits up to 10 s for the state that should come. */
async function settled(heard: () => Promise<Heard>, is: (state: Heard["state"]) => boolean) {
  for (let i = 0; i < 50 && !is((await heard()).state); i++) await new Promise((r) => setTimeout(r, 200));
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(shots, `${name}.png`) });

/* Formulas, by keyboard and with a drag, to the end. */
{
  const { page, frame, heard } = await open("flashcards", [700, 450]);
  await shot(page, "1-first-view");
  await type(page, frame, "2 pi r");
  check("a first miss keeps the card and gives a clue", (await frame.locator(".card.flipped").count()) === 0 && /another way/.test((await frame.locator(".card.up .clue").textContent()) ?? ""));
  await type(page, frame, "pi r^2");
  check("a formula written another way is right", (await heard()).state.judged === "right", await heard());
  await shot(page, "2-turned");
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(MOVED);
  await frame.locator(".card.up .turn-over").click();
  await page.waitForTimeout(MOVED);
  const card = (await frame.locator(".card.up").boundingBox())!;
  await page.mouse.move(card.x + card.width / 2, card.y + card.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width / 2 - 170, card.y + card.height * 0.2 + 150, { steps: 10 });
  await page.waitForTimeout(250);
  await shot(page, "3-into-a-box");
  await page.mouse.up();
  await page.waitForTimeout(MOVED);
  check("a drag to the left puts it into forgot", (await heard()).state.grades === "2 1 - - -", (await heard()).state.grades);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(MOVED);
    await page.keyboard.press("3");
    await page.waitForTimeout(MOVED + 300);
  }
  await settled(heard, (state) => state.card === 2);
  check("the forgotten card comes back", (await heard()).state.card === 2 && /Once more/.test((await frame.locator(".how-far").textContent()) ?? ""));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(MOVED);
  await page.keyboard.press("3");
  await page.waitForTimeout(MOVED + 600);
  await settled(heard, (state) => state.done === true);
  const end = await heard();
  check("the end says which to see again", (await frame.locator(".end h2").textContent()) === "2 cards to see again" && end.state.done === true, end.state);
  check("nothing is offered to be read whole that shows whole already", (await frame.getByText("Read it all").count()) === 0);
  check("he is told each grade and what they wrote", end.marks.length === 1 && /2 13 3 3 3/.test(end.marks[0].note) && /2 pi r/.test(end.marks[0].note), end.marks);
  await shot(page, "4-the-end");
  await frame.locator(".end .btn").first().click();
  await page.waitForTimeout(MOVED);
  check("practising again takes only those", (await heard()).state.cards === 2);
  await page.close();
}

/* Words in two languages, in a small box, with him doing part of it. */
{
  const { page, frame, heard } = await open("flashcards-words", [420, 360]);
  await type(page, frame, "der Loffel");
  check("an accent that's missing is fine", (await heard()).state.judged === "right");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(MOVED);
  await type(page, frame, "der Löffel");
  check("another card's answer is named", /the spoon/.test((await frame.locator(".card.up .clue").textContent()) ?? ""));
  await tell(page, { type: "set", values: { card: 5 } });
  await page.waitForTimeout(MOVED);
  check("he brings up a card", (await heard()).state.card === 5);
  await type(page, frame, "die Geschirspülmaschine");
  await tell(page, { type: "call", action: "hook" });
  await page.waitForTimeout(MOVED);
  check("a slip is nearly right, and he opens the hook", (await heard()).state.judged === "nearly" && (await frame.locator(".card.up .more .said").count()) === 1);
  await shot(page, "5-small-box");
  for (let i = 0; i < 2; i++) {
    await tell(page, { type: "set", values: { card: 5 } });
    await tell(page, { type: "call", action: "forgot" });
    await page.waitForTimeout(MOVED);
  }
  check("forgotten twice, he hears of it", (await heard()).marks.some((m) => m.mark === "stuck" && /dishwasher/.test(m.note)), (await heard()).marks);
  await tell(page, { type: "call", action: "other_way" });
  await page.waitForTimeout(MOVED);
  const back = await heard();
  check("the other way round has a record of its own", back.state.way === "back to front" && back.state.grades === "- - - - - -" && back.state.grades_front === "3 - - - 11 -", back.state);
  await page.close();
}

/* Long texts: the end shows their first lines, and all of a card when they ask. */
{
  const { page, frame, heard } = await open("flashcards-long", [700, 450]);
  await tell(page, { type: "call", action: "forgot" });
  await tell(page, { type: "call", action: "stop" });
  await page.waitForTimeout(MOVED + 400);
  const answer = frame.locator(".end li").first().locator(".a");
  const before = (await answer.boundingBox())!.height;
  await frame.locator(".end li").first().getByText("Read it all").click();
  check("a long card opens at the end", (await answer.boundingBox())!.height > before * 2 && (await heard()).failed === null);
  await page.close();
}

/* By touch: a tap turns it, a swipe takes it to a box, and a small move leaves it where it is. */
{
  const { page, heard } = await open("flashcards-words", [420, 360], true);
  const touch = await page.context().newCDPSession(page);
  const swipe = async (dx: number, dy: number) => {
    const at = (k: number) => [{ x: 210 + dx * k, y: 130 + dy * k }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let i = 1; i <= 6; i++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i / 6) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(MOVED);
  };
  for (const [dx, dy] of [[-120, 5], [4, 110], [130, 0]]) {
    await page.touchscreen.tap(210, 90);
    await page.waitForTimeout(MOVED);
    await swipe(18, -4);
    await swipe(dx, dy);
  }
  check("swipes to the left, down and to the right", (await heard()).state.grades === "1 2 3 - - -", (await heard()).state.grades);
  await page.close();
}

/* By keys alone: without anything typed no box is chosen for them, and Enter twice doesn't grade a card. */
{
  const { page, frame, heard } = await open("flashcards-gaps", [700, 450]);
  await input(frame).focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(MOVED);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(MOVED);
  check("Enter turns a card and never says how it went", (await heard()).state.side === "back" && (await heard()).state.grades === "- - - - -", (await heard()).state);
  await page.close();
}

/* Gaps in a large box; pictures and Chinese only have to come up whole. */
{
  const { page, frame, heard } = await open("flashcards-gaps", [1200, 750]);
  await type(page, frame, "atrium");
  check("a gap is filled in the sentence", (await heard()).state.judged === "right");
  await shot(page, "6-gap");
  await page.close();
}
for (const name of ["flashcards", "flashcards-words", "flashcards-gaps", "flashcards-chinese", "flashcards-pictures", "flashcards-long"]) {
  for (const box of [[420, 360], [700, 450], [1200, 750]] as [number, number][]) {
    const { page, frame, heard } = await open(name, box);
    const cards = Number((await heard()).state.cards);
    const cut: string[] = [];
    for (let n = 1; n <= cards; n++) {
      for (const side of ["front", "back"]) {
        if (side === "front") await tell(page, { type: "set", values: { card: n } });
        else await tell(page, { type: "call", action: "turn" });
        await page.waitForTimeout(60);
        const out = await frame.evaluate((side) => {
          const face = document.querySelector(`.card.up .${side}`) as HTMLElement;
          return [...face.children].some((el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight > face.clientHeight) || face.scrollWidth > face.clientWidth + 1;
        }, side);
        if (out) cut.push(`${n} ${side}`);
      }
    }
    check(`${name} at ${box.join("x")}: every side fits its card`, !cut.length && (await heard()).failed === null, cut);
    await page.close();
  }
}

await browser.close();
console.log(failed ? `${failed} failed` : "all well");
process.exitCode = failed ? 1 : 0;
