// "I think this is wrong", and the news that a slide was corrected, in the real page. Run it by hand:
//   pnpm tsx tests/checks/app-run.ts http://localhost:3111 heart=<course id> [folder for pictures]
// While the model is away he says that he can't check it now. With the model, or a server on the stand-in
// (scripts/stand-in-model.ts), it goes on: asks for a drawing with a mistake in it, and waits until that is put right.
// What the page says when the slide was corrected is also tried with an answer made up here, so it shows without a model.
import { strict as assert } from "node:assert";
import path from "node:path";
import { chromium } from "playwright";
import { checkWords as words } from "../../lib/check-words";
import { copy } from "../../lib/copy";
import { letIn } from "../remote";

const [base = "http://localhost:3111", pair = "", out] = process.argv.slice(2);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await letIn(context, base);
  const courseId = pair.split("=")[1] ?? ((await (await context.request.post(`${base}/api/catalog/${pair || "heart"}`)).json()) as { id: string }).id;
  const { id } = (await (await context.request.post(`${base}/api/sessions`, { data: { courseId } })).json()) as { id: string };
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  const shot = (name: string) => (out ? page.screenshot({ path: path.join(out, `${name}.png`) }) : null);
  await page.goto(`${base}/learn/${id}`);
  const button = page.getByRole("button", { name: words.doubt });
  await button.waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: copy.deck.next }).waitFor();
  await shot("1-closed");

  await button.click();
  const box = page.getByRole("dialog", { name: words.heading });
  // What is typed there is for him, not for the lesson: d opens the pen, t the map.
  await box.getByRole("textbox").pressSequentially("that's wrong, it adds up to 5");
  assert.equal(await box.getByRole("textbox").inputValue(), "that's wrong, it adds up to 5");
  await shot("2-open");
  const t0 = performance.now();
  await page.keyboard.press("Enter");
  const heard = page.getByRole("heading", { name: new RegExp([words.later, ...Object.values(words.verdict)].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")) });
  await heard.waitFor({ timeout: 60_000 });
  const answer = await heard.innerText();
  console.log(`after ${((performance.now() - t0) / 1000).toFixed(1)} s: ${answer}`);
  await shot("3-answered");
  await page.getByRole("button", { name: words.close, exact: true }).click();
  assert(await button.evaluate((el) => el === document.activeElement), "the button has the focus again");

  if (answer === words.later) {
    // The model is away, so the news of a correction is played here.
    await page.route("**/corrections?**", (route) => route.fulfill({ json: { list: [{ id: 1, nodeId: "n_x", label: "3.a", title: "Water leaves the cell", what: "In salt water, the water moves out of the cell.", taken: false }] } }));
    await page.evaluate(() => fetch("/api/nodes/n_x/shown", { method: "POST", body: "{}" }).catch(() => null));
  } else {
    await page.keyboard.press("/");
    await page.keyboard.type("Draw it with a mistake");
    await page.keyboard.press("Enter");
  }
  await page.getByText(/and I've fixed it/).waitFor({ timeout: 60_000 });
  await shot("4-corrected");
  await page.setViewportSize({ width: 390, height: 800 });
  await shot("5-phone");
  assert.deepEqual(problems, []);
  console.log("the corner opens, sends, answers and brings the news");
} finally {
  await browser.close();
}
