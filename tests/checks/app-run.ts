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
// The dev server compiles a page the first time it is asked for, which can take a while on a busy machine.
const PATIENT = { timeout: 90_000 };
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await letIn(context, base);
  const courseId = pair.split("=")[1] ?? ((await (await context.request.post(`${base}/api/catalog/${pair || "heart"}`, PATIENT)).json()) as { id: string }).id;
  const { id } = (await (await context.request.post(`${base}/api/sessions`, { data: { courseId }, ...PATIENT })).json()) as { id: string };
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  const shot = (name: string) => (out ? page.screenshot({ path: path.join(out, `${name}.png`) }) : null);
  await page.goto(`${base}/learn/${id}`, PATIENT);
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

  const { nodes } = (await (await context.request.get(`${base}/api/sessions/${id}/tree`, PATIENT)).json()) as { nodes: { id: string; label: string; title: string }[] };
  if (answer === words.later) {
    // The model is away, so the news of a correction is played here: once for the slide they're on, once for the one after.
    const list = nodes.slice(0, 2).map((n, i) => ({ id: i + 1, nodeId: n.id, label: n.label, title: n.title, what: i ? "" : "In salt water, the water moves out of the cell.", taken: false }));
    await page.route("**/corrections", (route) => route.fulfill({ json: { list, looking: false } }));
    await page.reload(PATIENT);
  } else {
    await page.keyboard.press("/");
    await page.keyboard.type("Draw it with a mistake");
    await page.keyboard.press("Enter");
  }
  const said = page.getByText(/and I've fixed it/);
  await said.waitFor({ timeout: 60_000 });
  await shot("4-corrected");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(600);
  await shot("5-phone");
  if (answer === words.later) {
    // One after the other, and what they've read doesn't come again.
    await page.getByRole("button", { name: words.close, exact: true }).click();
    await page.getByText(words.corrected(nodes[1].title)).waitFor();
    await page.getByRole("button", { name: words.show }).click();
    const here = page.locator(`nav[aria-label="${copy.tree.path}"] [aria-current="page"]`);
    await page.waitForFunction(({ path, label }) => document.querySelector(`nav[aria-label="${path}"] [aria-current="page"]`)?.textContent?.endsWith(label), { path: copy.tree.path, label: nodes[1].label }, { timeout: 60_000 });
    console.log(`"${words.show}" leads to: ${await here.innerText()}`);
    await page.waitForTimeout(4_000);
    assert.equal(await said.count(), 0, "it isn't told twice");
    // On the phone too. Closed while he's at it, it comes back with what he found, and it's about the slide they sent it from.
    let sent: unknown = null;
    const answered = Promise.withResolvers<void>();
    await page.route("**/reports", async (route) => {
      sent = route.request().postDataJSON();
      await answered.promise;
      await route.fulfill({ json: { verdict: "holds", reply: "Count the beats of one minute, about 70. A day has 1,440 minutes, and 70 times 1,440 is about 100,000.", slide: null } });
    });
    // The same lesson in another tab goes on to the third slide, and this tab still sends the one it's on.
    const other = await context.newPage();
    await other.goto(`${base}/learn/${id}`, PATIENT);
    await other.getByRole("button", { name: copy.deck.next }).click(PATIENT);
    await other.waitForFunction((path) => document.querySelector(`nav[aria-label="${path}"] [aria-current="page"]`)?.textContent?.endsWith("3"), copy.tree.path, PATIENT);
    await other.close();
    await button.click();
    await page.getByRole("dialog").getByRole("textbox").fill("is that number right?");
    await shot("6-phone-open");
    await page.getByRole("button", { name: words.send }).click();
    await page.getByText(words.checking).waitFor();
    await page.getByRole("button", { name: words.close, exact: true }).click();
    assert.equal(await page.getByRole("dialog").count(), 0);
    answered.resolve();
    await page.getByRole("heading", { name: words.verdict.holds }).waitFor();
    assert.deepEqual(sent, { slide: nodes[1].label, said: "is that number right?" });
    await shot("7-phone-holds");
    // A connection that breaks costs them nothing they wrote.
    await page.getByRole("button", { name: words.close, exact: true }).click();
    await page.unroute("**/reports");
    await page.route("**/reports", (route) => route.abort());
    await button.click();
    await page.getByRole("dialog").getByRole("textbox").fill("the arrow");
    await page.getByRole("button", { name: words.send }).click();
    await page.getByText(words.failed).waitFor();
    assert.equal(await page.getByRole("dialog").getByRole("textbox").inputValue(), "the arrow");
    assert(await page.getByRole("dialog").getByRole("textbox").evaluate((el) => el === document.activeElement), "they can go on writing");
    await page.setViewportSize({ width: 1440, height: 900 });
    await shot("8-broken");
  }
  assert.deepEqual(problems, []);
  console.log("the corner opens, sends, answers and brings the news");
} finally {
  await browser.close();
}
