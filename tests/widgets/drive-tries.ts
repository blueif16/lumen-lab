// Answers a question of each kind that asks some, in a real browser, and checks what the frame tells the page about each try
// (host.tried in public/widget-frame/runtime.js) and that a question comes out of it (lib/widgets/asked.ts).
//
//   pnpm tsx tests/widgets/drive-tries.ts
//
// The frame's own files are read from public/, so no server has to run. The practice of a 3D lab is in tests/lab3d/drive.ts.
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Frame, type Page } from "playwright";
import type { Try, WidgetSpec } from "../../lib/board/types";
import { checkWidget } from "../../lib/widgets";
import { questionOf } from "../../lib/widgets/asked";
import { parseWidgetMessage } from "../../lib/widgets/messages";
import { buildWidgetDoc } from "../../lib/widgets/srcdoc";

const base = "http://tries.test";
const TYPES: Record<string, string> = { ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
const TOKEN = "drive";
let failed = 0;
const check = (what: string, ok: boolean, note?: unknown) => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || note === undefined ? "" : `: ${JSON.stringify(note)}`}`);
};
type Listening = Window & { heard: unknown[] };
const browser = await chromium.launch();

async function play(name: string, go: (it: { page: Page; frame: Frame; tries: () => Promise<Try[]>; tell: (m: object) => Promise<void>; spec: WidgetSpec }) => Promise<void>) {
  const checked = checkWidget(JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.json`), "utf8")));
  if (!checked.ok) throw new Error(checked.issues.join("; "));
  const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
  await page.route(`${base}/**`, (route) => {
    const file = path.join(import.meta.dirname, "../../public", new URL(route.request().url()).pathname);
    return route.fulfill({ body: readFileSync(file), contentType: TYPES[path.extname(file)], headers: { "access-control-allow-origin": "*" } });
  });
  await page.goto(`${base}/widget-frame/house.css`); // any page of the same origin
  await page.evaluate((doc) => {
    const heard: unknown[] = [];
    (window as unknown as Listening).heard = heard;
    window.addEventListener("message", ({ data }) => heard.push(data));
    document.documentElement.innerHTML = '<body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:100vw;height:100vh;display:block"></iframe></body>';
    document.querySelector("iframe")!.srcdoc = doc;
  }, buildWidgetDoc(checked.spec, { token: TOKEN, origin: base, interactive: true }));
  const messages = async () => (await page.evaluate(() => (window as unknown as Listening).heard)).map((m) => parseWidgetMessage(m, TOKEN));
  for (let i = 0; i < 100 && !(await messages()).some((m) => m?.type === "ready"); i++) await page.waitForTimeout(100);
  await page.waitForTimeout(300);
  const tries = async () => {
    await page.waitForTimeout(700);
    return (await messages()).flatMap((m) => (m?.type === "answer" ? [m.answer] : []));
  };
  const tell = (m: object) => page.evaluate((x) => document.querySelector("iframe")!.contentWindow!.postMessage(x, "*"), { ...m, token: TOKEN });
  const frame = page.frames()[1];
  page.setDefaultTimeout(8000);
  try {
    await go({ page, frame, tries, tell, spec: checked.spec });
    const all = await tries();
    check(`${name}: every try makes a question`, all.length > 0 && all.every((t) => questionOf(checked.spec, t)), all);
  } catch (e) {
    check(`${name}: plays to the end`, false, (e as Error).message.split("\n")[0]);
  }
  await page.close();
}

await play("quiz", async ({ frame, tries, tell }) => {
  await frame.getByText("The Earth is closer to the Sun", { exact: false }).first().click();
  await frame.getByRole("button", { name: "Check, I'm sure" }).click();
  let all = await tries();
  check("quiz: a wrong answer, with how sure they were", all.length === 1 && all[0].q === "q1" && !all[0].right && all[0].nth === 1 && all[0].sure === true && /closer/.test(all[0].picked ?? ""), all);
  await tell({ type: "call", action: "show" });
  check("quiz: what he shows isn't a try of theirs", (await tries()).length === 1);
  await frame.locator(".btn:visible", { hasText: "Next" }).click();
  await frame.getByText("Winter", { exact: true }).click();
  await frame.getByRole("button", { name: "Check, not sure" }).click();
  all = await tries();
  check("quiz: a right one", all.length === 2 && all[1].q === "q2" && all[1].right && all[1].sure === false, all);
});

await play("quiz-mountain", async ({ frame, page, tries, tell }) => {
  // The second question is typed. He shows the first.
  await tell({ type: "call", action: "show" });
  await frame.locator(".btn:visible", { hasText: "Next" }).click();
  await frame.locator("input:visible").fill("desert");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  await frame.locator("input:visible").fill("rain shadow");
  await page.keyboard.press("Enter");
  const all = (await tries()).filter((t) => t.q === "q2");
  check("quiz: a typed miss, then right, with what they wrote first", all.length === 2 && all[0].picked === "desert" && !all[0].right && all[1].right && all[1].nth === 2 && all[1].missed?.[0] === "desert", all);
});

await play("flashcards", async ({ frame, page, tries }) => {
  await frame.locator(".card.up .front input").fill("2 pi r");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(700);
  check("cards: a clue after a miss is no grade yet", (await tries()).length === 0);
  await frame.locator(".card.up .front input").fill("pi r^2");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(700);
  await page.keyboard.press("2");
  const all = await tries();
  check("cards: one try for the grade, with what they wrote and that a clue helped", all.length === 1 && all[0].q === "card1" && all[0].right && all[0].picked === "2 pi r" && all[0].helped === true, all);
});

await play("steps-equation", async ({ frame, tries }) => {
  const next = async () => { const b = frame.locator(".btn:visible", { hasText: /Next|Go on|Start|Continue/ }); if (await b.count()) await b.first().click(); };
  for (let i = 0; i < 4 && !(await frame.locator(".option:visible").count()); i++) { await next(); await frame.waitForTimeout(700); }
  await frame.locator(".option:visible", { hasText: "Add 6 to both sides" }).click();
  await frame.waitForTimeout(400);
  await frame.locator(".option:visible", { hasText: "Add 6 to both sides" }).click(); // the same again: its reason, no new try
  await frame.locator(".option:visible", { hasText: "Take 6 from both sides" }).click();
  const all = await tries();
  check("steps: a wrong and a right one, each once", all.length === 2 && all.every((t) => t.q === "p1.l3") && !all[0].right && all[1].right && all[1].nth === 2, all);
});

await play("timeline-bicycle", async ({ frame, page, tries }) => {
  // The card goes to the first gap, by keys.
  await frame.locator(".card").first().focus();
  await page.keyboard.press("ArrowRight");
  check("timeline: only looking for a place is no try", (await tries()).length === 0);
  await page.keyboard.press("Enter");
  const one = await tries();
  check("timeline: putting one between two others is a try", one.length === 1 && /^event\./.test(one[0].q) && / → /.test(one[0].picked ?? ""), one);
});

await play("concepts-bread", async ({ frame, tries }) => {
  await frame.locator(".name.here.open").first().click();
  const wrong = frame.locator(".choices .choice", { hasText: /^(needs|is made of|turns into|lets out)$/ }).first();
  await wrong.click();
  await frame.waitForTimeout(400);
  await frame.locator(".choices .choice", { hasText: /^(gives off|traps)$/ }).first().click();
  const all = await tries();
  check("map: a wrong link and then the right one", all.length === 2 && all[0].q === all[1].q && /^link\d$/.test(all[0].q) && !all[0].right && all[1].right, all);
});

await browser.close();
console.log(failed ? `${failed} failed` : "All right.");
process.exit(failed ? 1 : 0);
